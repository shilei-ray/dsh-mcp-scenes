// Recursive skill discovery (M1).
//
// Scans `customRecursiveDirs` (from settings.json) for `<dir>/SKILL.md` bundles
// at ANY depth and registers them as a skill provider. Flat `<name>.md` files
// are never treated as skills. Frontmatter parsing mirrors
// dsh-skill-filesystem; a missing frontmatter `name` falls back to the
// kebab-cased path relative to the configured root.

import { join, relative, resolve, sep, basename, isAbsolute } from "node:path";
import { readdir, readFile, writeFile, rename } from "node:fs/promises";
import { watch } from "node:fs";
import { parse } from "yaml";

const PROVIDER_NAME = "skill-mcp-manager-recursive";
// Below every official filesystem rank (100..500): on a name conflict the
// official provider wins.
const PROVIDER_RANK = 0;
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_DERIVED_DESCRIPTION = 200;

// Register the recursive provider synchronously (during apply); settings.json
// is read lazily inside list() so registration stays in the apply fiber.
export function registerRecursiveSkillProvider(ctx, dataDir) {
  let control;
  ctx.skills.registerProvider((ctrl) => {
    control = ctrl;
    return {
      name: PROVIDER_NAME,
      async list(options) {
        const settings = await loadSettings(dataDir);
        const roots = settings.customRecursiveDirs;
        if (!Array.isArray(roots) || roots.length === 0) return { candidates: [], complete: true };
        const excluded = normalizeExcludeDirs(settings.customExcludeDirs);
        const candidates = [];
        for (const root of roots) {
          if (typeof root !== "string" || root.length === 0) continue;
          if (isExcluded(root, excluded)) continue;
          const found = await scanRoot(root, control.signal, ctx, excluded);
          candidates.push(...found);
        }
        return { candidates, complete: true };
      },
      async get(candidate, options) {
        const locator = candidate.locator;
        const parsed = await readSkillFile(locator.path, control.signal, ctx, locator.fallbackName);
        if (parsed === undefined) return undefined;
        return {
          name: parsed.name,
          description: parsed.description,
          ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
          invocation: parsed.invocation,
          source: "custom",
          provider: PROVIDER_NAME,
          resourceBase: { kind: "directory", path: locator.directory },
          path: locator.path,
          ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
          content: parsed.content,
        };
      },
    };
  });

  // Watch the configured roots and invalidate the provider on any change, so
  // added/edited/deleted skills are re-discovered without a restart.
  ctx.effect(() => {
    let disposed = false;
    let timer;
    const watchers = [];

    function scheduleInvalidate() {
      if (disposed) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (disposed) return;
        try {
          control.invalidate();
        } catch {
          /* provider already released; ignore */
        }
      }, 200);
    }

    (async () => {
      let settings;
      try {
        settings = await loadSettings(dataDir);
      } catch {
        return;
      }
      const roots = Array.isArray(settings.customRecursiveDirs)
        ? settings.customRecursiveDirs.filter((root) => typeof root === "string" && root.length > 0)
        : [];
      if (disposed) return;
      for (const root of roots) {
        try {
          watchers.push(watch(root, { recursive: true }, () => scheduleInvalidate()));
        } catch {
          /* missing dir or unwatchable path — skip */
        }
      }
    })();

    return () => {
      disposed = true;
      clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
      watchers.length = 0;
    };
  });
}

// Stats for the SKILL page's collapsible card. Counts follow the exact same
// discovery rules as the provider: only `<dir>/SKILL.md` bundles at any depth,
// with `readSkillFile` deciding what is a valid skill. For each mount root we
// report total bundles and how many are actually included (not excluded). For
// each excluded dir we count the bundles that would live under it if it were
// not excluded. Unknown/missing paths report 0 rather than throwing.
export async function skillLibraryStats(dataDir) {
  const settings = await loadSettings(dataDir);
  const roots = Array.isArray(settings.customRecursiveDirs)
    ? settings.customRecursiveDirs.filter((r) => typeof r === "string" && r.length > 0)
    : [];
  const excludedRaw = Array.isArray(settings.customExcludeDirs)
    ? settings.customExcludeDirs.filter((r) => typeof r === "string" && r.length > 0)
    : [];
  const excluded = normalizeExcludeDirs(excludedRaw);

  const mounted = [];
  for (const root of roots) {
    const [all, included] = await Promise.all([
      scanRoot(root, undefined, undefined, []),
      isExcluded(root, excluded) ? Promise.resolve([]) : scanRoot(root, undefined, undefined, excluded),
    ]);
    mounted.push({ path: root, total: all.length, included: included.length, excluded: isExcluded(root, excluded) });
  }

  const excludedLibs = [];
  for (const dir of excludedRaw) {
    const found = await scanRoot(dir, undefined, undefined, []);
    excludedLibs.push({ path: dir, total: found.length });
  }
  return { mounted, excluded: excludedLibs };
}

// Paths listed in `settings.json.customExcludeDirs` are skipped entirely —
// the directory itself and its whole subtree. Inclusion roots and exclusions
// are independent: a root may list a broad folder while excluding a nested one.
function normalizeExcludeDirs(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string" && item.length > 0)
    .map((item) => resolve(item).toLowerCase());
}

// True when `dir` is one of the excluded paths or lives under one. Comparison
// is on resolved, lower-cased paths so Windows drive-letter case and `..`
// segments do not matter.
function isExcluded(dir, excluded) {
  if (excluded.length === 0) return false;
  const full = resolve(dir).toLowerCase();
  return excluded.some((base) => {
    if (full === base) return true;
    const rel = relative(base, full);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel) && rel.split(sep)[0] !== "..";
  });
}

async function scanRoot(root, signal, ctx, excluded = []) {
  const candidates = [];
  // The configured root itself may be a skill (e.g. global-skills/SKILL.md).
  const rootFallbackName = toKebabCase(basename(root));
  const rootLocator = { path: join(root, "SKILL.md"), directory: root, fallbackName: rootFallbackName };
  const rootParsed = await readSkillFile(rootLocator.path, signal, ctx, rootFallbackName);
  if (rootParsed !== undefined) candidates.push(buildCandidate(rootParsed, rootLocator));

  async function walk(dir) {
    signal?.throwIfAborted();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const childDir = join(dir, entry.name);
      if (isExcluded(childDir, excluded)) continue;
      const fallbackName = toKebabCase(relative(root, childDir));
      const locator = { path: join(childDir, "SKILL.md"), directory: childDir, fallbackName };
      const parsed = await readSkillFile(locator.path, signal, ctx, fallbackName);
      if (parsed !== undefined) candidates.push(buildCandidate(parsed, locator));
      await walk(childDir);
    }
  }
  await walk(root);
  return candidates;
}

function buildCandidate(parsed, locator) {
  return {
    name: parsed.name,
    description: parsed.description,
    ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
    invocation: parsed.invocation,
    provider: PROVIDER_NAME,
    source: "custom",
    rank: PROVIDER_RANK,
    locator,
    resourceBase: { kind: "directory", path: locator.directory },
    path: locator.path,
    ...(parsed.metadata !== undefined ? { metadata: parsed.metadata } : {}),
  };
}

async function readSkillFile(path, signal, ctx, fallbackName) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return undefined;
  }
  signal?.throwIfAborted();
  const frontmatter = parseFrontmatter(raw);
  if (frontmatter === undefined) return undefined;
  const name = stringField(frontmatter.data, "name") ?? fallbackName;
  const description = stringField(frontmatter.data, "description") ?? deriveDescription(frontmatter.body);
  if (!isSkillName(name) || description === undefined || description.length === 0) return undefined;
  let invocation;
  try {
    invocation = parseInvocationPolicy(frontmatter.data);
  } catch {
    return undefined;
  }
  return {
    name,
    description,
    ...optionalString(frontmatter.data, "whenToUse"),
    invocation,
    ...optionalMetadata(frontmatter.data),
    content: frontmatter.body.trim(),
  };
}

// ── frontmatter (mirrors dsh-skill-filesystem) ─────────────────────────────

function parseFrontmatter(raw) {
  const firstLineEnd = raw.indexOf("\n");
  if (firstLineEnd < 0) return undefined;
  if (raw.slice(0, firstLineEnd).replace(/\r$/, "") !== "---") return undefined;
  const start = firstLineEnd + 1;
  const closing = findClosingFrontmatter(raw, start);
  if (closing === undefined) return undefined;
  let parsed;
  try {
    parsed = parse(raw.slice(start, closing.start));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  return { data: parsed, body: raw.slice(closing.bodyStart) };
}

function findClosingFrontmatter(raw, start) {
  let lineStart = start;
  while (lineStart <= raw.length) {
    const nextNewline = raw.indexOf("\n", lineStart);
    const lineEnd = nextNewline < 0 ? raw.length : nextNewline;
    if (raw.slice(lineStart, lineEnd).replace(/\r$/, "") === "---") {
      return { start: lineStart, bodyStart: nextNewline < 0 ? raw.length : nextNewline + 1 };
    }
    if (nextNewline < 0) return undefined;
    lineStart = nextNewline + 1;
  }
}

function stringField(data, key) {
  const value = data[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function optionalString(data, key) {
  const value = stringField(data, key);
  return value !== undefined ? { [key]: value } : {};
}

function optionalMetadata(data) {
  const value = data.metadata;
  return typeof value === "object" && value !== null && !Array.isArray(value) ? { metadata: value } : {};
}

function parseInvocationPolicy(data) {
  const disableModelInvocation = frontmatterBoolean(data, "disable-model-invocation");
  const userInvocable = frontmatterBoolean(data, "user-invocable");
  return {
    modelInvocable: disableModelInvocation !== true,
    userInvocable: userInvocable !== false,
  };
}

function frontmatterBoolean(data, key) {
  if (!Object.hasOwn(data, key)) return undefined;
  const value = data[key];
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1") return true;
  if (value === 0 || value === "0") return false;
  if (typeof value === "string") {
    switch (value.toLowerCase()) {
      case "true":
      case "yes":
      case "on":
        return true;
      case "false":
      case "no":
      case "off":
        return false;
    }
  }
  throw new TypeError(`frontmatter field "${key}" must be a boolean`);
}

function isSkillName(name) {
  return typeof name === "string" && SKILL_NAME_PATTERN.test(name);
}

function toKebabCase(relPath) {
  return relPath
    .split(sep)
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter((segment) => segment.length > 0)
    .join("-");
}

function deriveDescription(body) {
  const firstParagraph = body.split(/\n\s*\n/, 1)[0] ?? "";
  const normalized = firstParagraph.replace(/\s+/g, " ").trim();
  if (normalized.length === 0) return undefined;
  return normalized.length <= MAX_DERIVED_DESCRIPTION ? normalized : `${normalized.slice(0, MAX_DERIVED_DESCRIPTION - 3)}...`;
}

// ── frontmatter editing (model-invocation toggle) ─────────────────────────

// Enable/disable model invocation by writing or removing the
// `disable-model-invocation` frontmatter key. The edit is line-level so the
// body and every other frontmatter line (order, comments) are preserved
// byte-for-byte; only the one key changes. Writes are atomic (tmp + rename).
//
// Semantics (aligned with dsh-skill-filesystem): `disable-model-invocation`
// only affects whether the MODEL can invoke the skill — the user's slash
// `/name` invocation is controlled separately by `user-invocable` and is
// never touched here.
export async function setDisableModelInvocation(path, disabled) {
  const raw = await readFile(path, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const openIndex = lines.findIndex((line) => line.trim() === "---");
  if (openIndex < 0) throw new Error(`skill file has no frontmatter: ${path}`);
  const closeIndex = lines.findIndex((line, i) => i > openIndex && line.trim() === "---");
  if (closeIndex < 0) throw new Error(`skill frontmatter is not closed: ${path}`);
  const keyIndex = lines.findIndex(
    (line, i) => i > openIndex && i < closeIndex && /^\s*disable-model-invocation\s*:/.test(line),
  );
  if (disabled) {
    const replacement = "disable-model-invocation: true";
    if (keyIndex >= 0) lines[keyIndex] = replacement;
    else lines.splice(openIndex + 1, 0, replacement);
  } else if (keyIndex >= 0) {
    lines.splice(keyIndex, 1);
  }
  const next = lines.join(eol);
  if (next === raw) return { changed: false, path, modelInvocable: !disabled };
  const tmp = `${path}.tmp-${process.pid}`;
  await writeFile(tmp, next, "utf8");
  await rename(tmp, path);
  return { changed: true, path, modelInvocable: !disabled };
}

// ── settings ───────────────────────────────────────────────────────────────

async function loadSettings(dataDir) {
  try {
    const text = await readFile(join(dataDir, "settings.json"), "utf8");
    const data = JSON.parse(text);
    if (data === null || typeof data !== "object") return {};
    return data;
  } catch (error) {
    if (error && error.code === "ENOENT") return {};
    throw error;
  }
}
