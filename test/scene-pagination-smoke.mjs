// mcp_load pagination edge cases: exact 9000/9001 boundaries, lossless chains,
// cursor validation, footer reserve for a 32-character server name, UTF-16
// surrogate-pair safety on a pathological single line, and small rendering
// branches. Uses the isolated mock host and either seeded snapshots or the
// local fake-playwright stdio fixture.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const tmp = join(root, "..", "mcp-scenes-lab", "tmp", `scene-pagination-smoke-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
const dshHome = join(tmp, "dsh-home");
mkdirSync(dshHome, { recursive: true });
process.env.DSH_HOME = dshHome;

const {
  createSceneHost,
  makeSnapshotEntry,
} = await import("./helpers/scene-harness.mjs");

const PAGE_CHARS = 9000;
const PLAYWRIGHT_NAMES = [
  "browser_close", "browser_resize", "browser_click", "browser_console_messages",
  "browser_drag", "browser_drop", "browser_emulate_media", "browser_evaluate",
  "browser_file_upload", "browser_find", "browser_fill_form", "browser_handle_dialog",
  "browser_hover", "browser_navigate", "browser_navigate_back", "browser_network_request",
  "browser_network_requests", "browser_press_key", "browser_run_code_unsafe",
  "browser_select_option", "browser_snapshot", "browser_take_screenshot", "browser_tabs",
  "browser_type", "browser_wait_for",
];
const FOOTER_MARKER = "\n\n[mcp_load pagination: ";
const FOOTER_RE = /^\[mcp_load pagination: characters (\d+)–(\d+) of (\d+)\. Next page: call mcp_load with (\{.*\}); continuing does not reload the MCP server\.\]$/;
const simpleFull = (name, description) => [
  `MCP "${name}" (on-demand)`,
  "description: (no description)",
  "Tools:",
  `- t: ${description}`,
].join("\n");
const simpleHeader = (name) => `MCP "${name}" (on-demand)\ndescription: (no description)\nTools:\n- t: `;

function splitPage(page) {
  const at = page.lastIndexOf(FOOTER_MARKER);
  if (at === -1) return { body: page, footer: null };
  const footer = page.slice(at + 2);
  const match = FOOTER_RE.exec(footer);
  assert.ok(match, `complete pagination footer: ${footer.slice(-200)}`);
  return {
    body: page.slice(0, at),
    footer,
    from: Number(match[1]),
    to: Number(match[2]),
    total: Number(match[3]),
    next: JSON.parse(match[4]),
  };
}

async function followPages(host, name, firstPage, agent, initialCursor = 0) {
  const chunks = [];
  const pages = [];
  const lengths = [];
  const seen = new Set([initialCursor]);
  let page = firstPage;
  let cursor = initialCursor;
  let expectedTotal;
  for (let pageNumber = 1; ; pageNumber++) {
    assert.ok(pageNumber <= 30, "pagination chain converges");
    assert.ok(page.length > 0 && page.length <= PAGE_CHARS, `page ${pageNumber} length ${page.length}`);
    const parsed = splitPage(page);
    pages.push(parsed);
    lengths.push(page.length);
    chunks.push(parsed.body);
    if (parsed.footer === null) {
      assert.equal(chunks.join("").length, expectedTotal, "last page reaches the declared total");
      break;
    }
    assert.equal(parsed.from, cursor + 1, `page ${pageNumber} starts at the cursor`);
    assert.equal(parsed.to - parsed.from + 1, parsed.body.length, "declared range matches body length");
    assert.ok(parsed.to < parsed.total, "non-final page ends before total");
    assert.equal(parsed.next.name, name);
    assert.equal(parsed.next.peek, true);
    assert.equal(parsed.next.cursor, parsed.to, "next cursor is the next zero-based code-unit offset");
    assert.ok(!seen.has(parsed.next.cursor), "cursor advances");
    seen.add(parsed.next.cursor);
    if (expectedTotal === undefined) expectedTotal = parsed.total;
    assert.equal(parsed.total, expectedTotal, "total stays stable across pages");
    cursor = parsed.next.cursor;
    page = (await host.call("mcp_load", parsed.next, agent)).text;
  }
  assert.equal(chunks.join("").length, expectedTotal);
  return { text: chunks.join(""), pages, lengths };
}

async function collectPages(host, name, agent, firstArgs = { peek: true }) {
  const first = (await host.call("mcp_load", { name, ...firstArgs }, agent)).text;
  return await followPages(host, name, first, agent, firstArgs.cursor ?? 0);
}

const hasLoneSurrogate = (text) => {
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xD800 && unit <= 0xDBFF) {
      const low = text.charCodeAt(index + 1);
      if (!(low >= 0xDC00 && low <= 0xDFFF)) return true;
      index++;
    } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
      return true;
    }
  }
  return false;
};
const startCount = (logPath) => (existsSync(logPath) ? readFileSync(logPath, "utf8").trim().split(/\r?\n/).filter(Boolean).length : 0);
const rejects = async (promise, pattern) => {
  let error;
  try { await promise; } catch (caught) { error = caught; }
  assert.ok(error, "expected the call to reject");
  const message = String(error?.message ?? error);
  assert.match(message, pattern);
  return message;
};
let dirCounter = 0;
const nextDir = (label) => join(tmp, `${++dirCounter}-${label}`);

const passed = [];
const failed = [];
async function test(name, fn) {
  try {
    await fn();
    passed.push(name);
    console.log(`PASS ${name}`);
  } catch (error) {
    failed.push({ name, error });
    console.log(`FAIL ${name} — ${String(error?.message ?? error).split("\n")[0]}`);
  }
}
async function withHost(options, fn) {
  const host = await createSceneHost(options);
  try {
    return await fn(host);
  } finally {
    await host.dispose();
  }
}
const entryWithRawDescription = (name, description, overrides = {}) => makeSnapshotEntry(name, [{ name: "t", description }], overrides);

try {
  await test("total length 9000 returns one page with no footer; 9001 paginates losslessly", async () => {
    const desc9000 = "x".repeat(PAGE_CHARS - simpleHeader("b9000").length);
    const desc9001 = "y".repeat(PAGE_CHARS + 1 - simpleHeader("b9001").length);
    const full9000 = simpleFull("b9000", desc9000);
    const full9001 = simpleFull("b9001", desc9001);
    assert.equal(full9000.length, 9000);
    assert.equal(full9001.length, 9001);
    const entries = [
      entryWithRawDescription("b9000", desc9000),
      entryWithRawDescription("b9001", desc9001),
    ];
    await withHost({ dataDir: nextDir("boundary"), entries }, async (host) => {
      const atBoundary = (await host.call("mcp_load", { name: "b9000", peek: true })).text;
      assert.equal(atBoundary, full9000);
      assert.equal(atBoundary.length, 9000);
      assert.ok(!atBoundary.includes("[mcp_load pagination:"));
      const firstOver = (await host.call("mcp_load", { name: "b9001", peek: true })).text;
      assert.ok(firstOver.length <= 9000);
      assert.ok(firstOver.includes(FOOTER_MARKER));
      const parsed = splitPage(firstOver);
      assert.equal(parsed.from, 1);
      assert.equal(parsed.total, 9001);
      assert.equal(parsed.to, parsed.body.length);
      assert.equal(parsed.next.cursor, parsed.to);
      const result = await collectPages(host, "b9001");
      assert.equal(result.pages.length, 2);
      assert.equal(result.pages.at(-1).footer, null);
      assert.equal(result.text, full9001);
    });
  });

  await test("multi-page chain is lossless, bounded, and never restarts the loaded stdio server", async () => {
    const logPath = join(tmp, "chain-starts.log");
    const entries = [makeSnapshotEntry("chain", PLAYWRIGHT_NAMES, {
      args: [join(here, "fake-playwright.mjs")],
      env: { FAKE_PLAYWRIGHT_PAD: "900", FAKE_PLAYWRIGHT_START_LOG: logPath },
    })];
    await withHost({ dataDir: nextDir("chain"), entries }, async (host) => {
      const agent = host.makeAgent("chain");
      const firstPage = (await host.call("mcp_load", { name: "chain" }, agent)).text;
      assert.equal(startCount(logPath), 1, "initial mcp_load starts exactly one server process");
      assert.ok(firstPage.includes(FOOTER_MARKER) || firstPage.length > 9000, "fixture spans pages");
      const result = await followPages(host, "chain", firstPage, agent);
      assert.ok(result.pages.length >= 2, `pages=${result.lengths.join(",")}`);
      assert.equal(result.pages.at(-1).footer, null);
      assert.equal(startCount(logPath), 1, "peek continuations never reconnect or reload");
      assert.ok(result.text.includes("scene: test-all"));
      assert.ok(result.text.includes("P".repeat(900)), "padded content survives");
      for (const name of PLAYWRIGHT_NAMES) assert.ok(result.text.includes(`- ${name}:`), name);
      for (const length of result.lengths) assert.ok(length <= 9000);
    });
  });

  await test("cursor validation pins integer, bounds, final-character, zero and peek semantics", async () => {
    const entries = [makeSnapshotEntry("small", [{ name: "t", description: "short" }])];
    await withHost({ dataDir: nextDir("cursor"), entries }, async (host) => {
      const full = (await host.call("mcp_load", { name: "small", peek: true })).text;
      assert.equal(full, simpleFull("small", "short"));
      assert.ok(full.length < PAGE_CHARS);
      for (const cursor of [-1, 1.5, "1", Number.NaN]) {
        await rejects(host.call("mcp_load", { name: "small", peek: true, cursor }), /cursor must be a non-negative integer/);
      }
      for (const cursor of [full.length, full.length + 10]) {
        await rejects(host.call("mcp_load", { name: "small", peek: true, cursor }), new RegExp(`cursor ${cursor} is outside the ${full.length}-character result`));
      }
      assert.equal((await host.call("mcp_load", { name: "small", peek: true, cursor: 0 })).text, full);
      assert.equal((await host.call("mcp_load", { name: "small", peek: true, cursor: full.length - 1 })).text, full.slice(-1));
    });
  });

  await test("mcp_load cursor=0 without peek reloads, while any nonzero cursor or peek never reloads", async () => {
    const logPath = join(tmp, "reload-starts.log");
    const entries = [makeSnapshotEntry("reload-probe", PLAYWRIGHT_NAMES, {
      args: [join(here, "fake-playwright.mjs")],
      env: { FAKE_PLAYWRIGHT_PAD: "500", FAKE_PLAYWRIGHT_START_LOG: logPath },
    })];
    await withHost({ dataDir: nextDir("reload"), entries }, async (host) => {
      const agent = host.makeAgent("reload");
      const first = (await host.call("mcp_load", { name: "reload-probe" }, agent)).text;
      assert.equal(startCount(logPath), 1);
      const footer = splitPage(first);
      assert.ok(footer.footer, "fixture is large enough to paginate");
      const nextCursor = footer.next.cursor;

      const peekNext = (await host.call("mcp_load", { name: "reload-probe", peek: true, cursor: nextCursor }, agent)).text;
      assert.equal(startCount(logPath), 1);
      assert.notEqual(peekNext, first, "cursor selects the next page, not the first page again");
      assert.ok(peekNext.includes("[mcp_load pagination:") || peekNext.length <= PAGE_CHARS);
      const continued = (await host.call("mcp_load", { name: "reload-probe", cursor: nextCursor }, agent)).text;
      assert.equal(startCount(logPath), 1, "nonzero cursor without peek still continues without reloading");
      assert.equal(continued, peekNext, "peek and non-peek continuations read the same live snapshot");
      const peekZero = (await host.call("mcp_load", { name: "reload-probe", peek: true, cursor: 0 }, agent)).text;
      assert.equal(startCount(logPath), 1, "peek with cursor 0 never reloads");
      assert.equal(peekZero, first);

      const reloaded = (await host.call("mcp_load", { name: "reload-probe", cursor: 0 }, agent)).text;
      assert.equal(startCount(logPath), 2, "cursor 0 without peek is the first-page load path and reloads");
      assert.equal(reloaded, first);
      const peekAfter = (await host.call("mcp_load", { name: "reload-probe", peek: true }, agent)).text;
      assert.equal(startCount(logPath), 2);
      assert.equal(peekAfter, first);
    });
  });

  await test("32-character server name still reserves enough room for every footer", async () => {
    const name = "s".repeat(32);
    const description = "x".repeat(30000);
    const full = simpleFull(name, description);
    const entries = [entryWithRawDescription(name, description)];
    await withHost({ dataDir: nextDir("long-name"), entries }, async (host) => {
      const result = await collectPages(host, name);
      assert.ok(result.pages.length >= 4, `pages=${result.lengths.join(",")}`);
      for (const length of result.lengths) assert.ok(length <= PAGE_CHARS, `page length ${length}`);
      for (const parsed of result.pages.slice(0, -1)) {
        assert.ok(parsed.footer.includes(`"name":"${name}"`));
      }
      assert.equal(result.pages.at(-1).footer, null);
      assert.equal(result.text, full);
    });
  });

  await test("pagination never splits a UTF-16 surrogate pair in a huge single-line description", async () => {
    const prefix = "a".repeat(8674);
    const suffix = "b".repeat(1000);
    const description = `${prefix}😀${suffix}`;
    const full = simpleFull("split", description);
    assert.ok(full.length > 8680);
    const entries = [entryWithRawDescription("split", description)];
    await withHost({ dataDir: nextDir("surrogate"), entries }, async (host) => {
      const result = await collectPages(host, "split");
      for (const [index, parsed] of result.pages.entries()) {
        assert.ok(!hasLoneSurrogate(parsed.body), `page ${index + 1} body contains a lone surrogate at the cut`);
      }
      assert.equal(result.text, full);
      assert.ok(result.text.includes("😀"));
    });
  });

  await test("small rendering branches: one tool with full metadata and an empty scene-filtered tool list", async () => {
    const schema = { type: "object", properties: { x: { type: "string" } }, required: ["x"] };
    const solo = makeSnapshotEntry("solo", [{ name: "only_tool", description: "One tool", inputSchema: schema }], {
      serverDescription: "Solo server desc",
      serverName: "solo-server",
      serverVersion: "9.9.9",
      serverTitle: "Solo Title",
      websiteUrl: "https://example.invalid/solo",
      instructions: "Use solo carefully.",
      notes: "note line",
    });
    const plain = makeSnapshotEntry("plain", [{ name: "hidden", description: "Hidden tool" }]);
    const scenes = {
      defaultScene: "empty_scene",
      scenes: { empty_scene: { label: "Nothing allowed", description: "No tools for this test", allow: [], confirm: [] } },
    };
    const expected = [
      "MCP \"solo\" (on-demand)",
      "description: Solo server desc",
      "serverName: solo-server",
      "version: 9.9.9",
      "title: Solo Title",
      "website: https://example.invalid/solo",
      "instructions: Use solo carefully.",
      "notes: note line",
      "Tools:",
      "- only_tool: One tool",
      `    inputSchema: ${JSON.stringify(schema)}`,
    ].join("\n");
    await withHost({ dataDir: nextDir("branches"), scenes, entries: [solo, plain] }, async (host) => {
      const one = (await host.call("mcp_load", { name: "solo", peek: true })).text;
      assert.equal(one, expected);
      assert.ok(!one.includes("[mcp_load pagination:"));
      const agent = host.makeAgent("branches");
      const empty = (await host.call("mcp_load", { name: "plain", peek: true }, agent)).text;
      assert.ok(empty.length <= PAGE_CHARS);
      assert.ok(!empty.includes("[mcp_load pagination:"));
      assert.ok(empty.includes("scene: empty_scene (Nothing allowed)"));
      assert.ok(empty.includes("description: (no description)"));
      assert.ok(!empty.includes("- hidden:"));
      assert.ok(empty.includes("- (no tools allowed in scene \"empty_scene\"; ask the user to switch scenes with /mcp-scene <name>)"));
    });
  });

  assert.equal(failed.length, 0, `${failed.length} scene pagination checks failed`);
  console.log(`SCENE_PAGINATION_SMOKE_OK ${passed.length} checks`);
} catch (error) {
  for (const failure of failed) console.error(`\n[${failure.name}]\n${failure.error?.stack ?? failure.error}`);
  throw error;
} finally {
  if (failed.length === 0) rmSync(tmp, { recursive: true, force: true });
}
