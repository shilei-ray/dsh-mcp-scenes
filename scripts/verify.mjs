#!/usr/bin/env node
// Explicit, cross-platform verification entry point shared by local runs and CI.
// Usage: node scripts/verify.mjs [--suite all|syntax|baseline|scenes|compat]
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const BASELINE = [
  "test/smoke.mjs",
  "test/schema-check.mjs",
  "test/skill-smoke.mjs",
  "test/watcher-smoke.mjs",
  "test/import-smoke.mjs",
  "test/ui-smoke.mjs",
  "test/frontmatter-smoke.mjs",
  "test/catalog-smoke.mjs",
  "test/tool-disable-smoke.mjs",
  "test/session-isolate-smoke.mjs",
  "test/mcp-call-guard-smoke.mjs",
  "test/mcp-result-smoke.mjs",
  "test/mcp-load-schema-smoke.mjs",
  "test/session-audit-smoke.mjs",
  "test/security-smoke.mjs",
  "test/stdio-transport-smoke.mjs",
];

const SCENES = [
  "test/scene-smoke.mjs",
  "test/scene-policy-smoke.mjs",
  "test/scene-pagination-smoke.mjs",
  "test/scene-profile-smoke.mjs",
];

const COMPAT = [
  "test/client-identity-smoke.mjs",
];

function walk(dir, extensions) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(path, extensions));
    else if (extensions.has(extname(entry.name))) found.push(relative(root, path).replaceAll("\\", "/"));
  }
  return found;
}

const SYNTAX = [
  ...walk(join(root, "lib"), new Set([".js"])),
  "client/client.js",
  ...walk(join(root, "test"), new Set([".mjs"])),
  ...walk(join(root, "scripts"), new Set([".mjs"])),
].sort();

const SUITES = { baseline: BASELINE, scenes: SCENES, compat: COMPAT };

function parseSuite(argv) {
  if (argv.length === 0) return "all";
  if (argv.length === 1 && argv[0].startsWith("--suite=")) return argv[0].slice("--suite=".length);
  if (argv.length === 2 && argv[0] === "--suite") return argv[1];
  if (argv.length === 1 && ["all", "syntax", "baseline", "scenes", "compat"].includes(argv[0])) return argv[0];
  throw new Error("Usage: node scripts/verify.mjs [--suite all|syntax|baseline|scenes|compat]");
}

function run(label, args) {
  const started = Date.now();
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, NO_COLOR: "1" },
  });
  const ms = Date.now() - started;
  const ok = result.status === 0 && !result.error;
  return { label, ok, ms, error: result.error };
}

let suite;
try {
  suite = parseSuite(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
if (!["all", "syntax", "baseline", "scenes", "compat"].includes(suite)) {
  console.error(`Unknown suite "${suite}". Use all, syntax, baseline, scenes, or compat.`);
  process.exit(2);
}

const results = [];
if (suite === "all" || suite === "syntax") {
  console.log("== syntax ==");
  for (const file of SYNTAX) results.push(run(`syntax ${file}`, ["--check", file]));
}
for (const name of ["baseline", "scenes", "compat"]) {
  if (suite !== "all" && suite !== name) continue;
  console.log(`== ${name} ==`);
  for (const file of SUITES[name]) results.push(run(`${name} ${file}`, [file]));
}

const failed = results.filter((result) => !result.ok);
for (const result of failed) console.error(`FAIL ${result.label}${result.error ? ` — ${result.error.message}` : ""}`);
console.log(`VERIFY_${failed.length === 0 ? "OK" : "FAILED"} ${results.length - failed.length}/${results.length} checks passed`);
process.exitCode = failed.length === 0 ? 0 : 1;
