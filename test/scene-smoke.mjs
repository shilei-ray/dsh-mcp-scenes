// Isolated behavioral smoke test for local per-conversation MCP scenes.
// DSH_HOME, registry, logs and subprocess state all live under the workspace.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const tmp = join(root, "..", "mcp-scenes-lab", "tmp", `scene-smoke-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
const dshHome = join(tmp, "dsh-home");
const dataDir = join(tmp, "data");
mkdirSync(dshHome, { recursive: true });
mkdirSync(dataDir, { recursive: true });
process.env.DSH_HOME = dshHome;

// This end-to-end fixture registers and upgrades servers through the model
// tool, so opt in explicitly. The built-in default (registration disabled)
// is covered by scene-policy-smoke; the scene allow/confirm lists here stay
// identical to the built-ins so the counts below still exercise that policy.
const PLAYWRIGHT_NAMES = [
  "browser_close", "browser_resize", "browser_click", "browser_console_messages",
  "browser_drag", "browser_drop", "browser_emulate_media", "browser_evaluate",
  "browser_file_upload", "browser_find", "browser_fill_form", "browser_handle_dialog",
  "browser_hover", "browser_navigate", "browser_navigate_back", "browser_network_request",
  "browser_network_requests", "browser_press_key", "browser_run_code_unsafe",
  "browser_select_option", "browser_snapshot", "browser_take_screenshot", "browser_tabs",
  "browser_type", "browser_wait_for",
];
const BROWSE_NAMES = [
  "browser_navigate", "browser_navigate_back", "browser_snapshot", "browser_find",
  "browser_click", "browser_type", "browser_fill_form", "browser_press_key",
  "browser_hover", "browser_select_option", "browser_wait_for", "browser_tabs",
  "browser_take_screenshot", "browser_resize",
];
const DEBUG_TOOLS = [
  ...BROWSE_NAMES,
  "browser_console_messages", "browser_network_requests",
  "browser_network_request", "browser_emulate_media",
];
const RISKY_TOOLS = [
  "browser_evaluate", "browser_run_code_unsafe", "browser_file_upload",
  "browser_drop", "browser_drag", "browser_handle_dialog",
];
const testScenes = {
  defaultScene: "browse",
  scenes: {
    browse: { label: "基础浏览", description: "测试夹具显式允许模型注册", allow: BROWSE_NAMES.map((name) => `playwright/${name}`), confirm: [], allowModelRegistration: true },
    debug: { label: "网页调试", description: "测试夹具显式允许模型注册", allow: DEBUG_TOOLS.map((name) => `playwright/${name}`), confirm: [], allowModelRegistration: true },
    advanced: { label: "高级操作", description: "测试夹具显式允许模型注册", allow: [...PLAYWRIGHT_NAMES.map((name) => `playwright/${name}`), "large-catalog/*"], confirm: RISKY_TOOLS.map((name) => `playwright/${name}`), allowModelRegistration: true },
  },
};
writeFileSync(join(dataDir, "scenes.json"), JSON.stringify(testScenes), "utf8");

const mod = await import(pathToFileURL(join(root, "lib", "index.js")).href);
const apply = mod.default ?? mod.apply;
assert.equal(typeof apply, "function", "default export must be apply(ctx, config)");

let approvalMode = "allowed-once";
const approvals = [];
const effects = [];
const hostTools = new Map();
const commands = new Map();
const hooks = new Map();
const logger = { info() {}, debug() {}, warn() {}, error() {} };
const approval = {
  async request(request) {
    approvals.push(request);
    return approvalMode;
  },
};
const commandsApi = {
  register(def) {
    assert.ok(!commands.has(def.name), `duplicate command ${def.name}`);
    commands.set(def.name, def);
    return () => commands.delete(def.name);
  },
};
const ctx = {
  logger,
  get(name) {
    if (name === "approval") return approval;
    if (name === "commands") return commandsApi;
    return undefined;
  },
  tools: {
    register(def) {
      assert.ok(!hostTools.has(def.name), `duplicate host tool ${def.name}`);
      hostTools.set(def.name, def);
      return () => hostTools.delete(def.name);
    },
  },
  skills: {
    registerProvider(factory) {
      void factory({ invalidate() {}, signal: new AbortController().signal });
      return () => {};
    },
  },
  effect(fn) {
    effects.push(fn());
    return () => {};
  },
  on(event, fn) {
    const list = hooks.get(event) ?? [];
    list.push(fn);
    hooks.set(event, list);
    return () => {};
  },
};

await apply(ctx, {
  dataDir,
  profile: "__scene_smoke__",
  importNativeMcp: false,
  trialTimeoutMs: 10000,
  toolCallTimeoutMs: 10000,
});

const tool = (name) => {
  const def = hostTools.get(name);
  assert.ok(def, `host tool ${name} is registered`);
  return def;
};
const textOf = (value) => JSON.stringify(value);
const signal = new AbortController().signal;
const makeAgent = (id) => {
  const registered = new Map();
  const disposers = [];
  const agent = {
    id,
    session: {
      id,
      surface: { nodes: [] },
      seq: 0,
      eventAt() { return undefined; },
    },
    ctx: {
      tools: {
        register(def) {
          assert.ok(!registered.has(def.name), `duplicate agent tool ${def.name}`);
          registered.set(def.name, def);
          return () => registered.delete(def.name);
        },
      },
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === "function") disposers.push(dispose);
        return () => {};
      },
    },
    registered,
  };
  return agent;
};
const execFor = (agent, callId = "smoke") => ({ agent, callId, signal });
const a = makeAgent("scene-smoke-a");
const call = async (name, args, agent = a) => await tool(name).execute(args, execFor(agent));
const preStep = async (agent) => {
  const list = hooks.get("agent/pre-step") ?? [];
  assert.ok(list.length > 0, "pre-step hook is present");
  let result;
  for (const handler of list) {
    result = await handler({ agent, signal }, async () => ({ kind: "enter", messages: [] }));
  }
  return result;
};
const catalogText = async (agent) => {
  const result = await preStep(agent);
  return textOf(result);
};
const switchScene = async (name, agent) => await commands.get("mcp-scene").handler({ agent, rawInput: name });
const passed = [];
const pass = (name, detail = "") => {
  passed.push(name);
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
};
const toolNames = (registered) => [...registered.keys()].filter((name) => name.startsWith("mcp__"));
const countOf = (registered) => toolNames(registered).length;

try {
  // Registering the fixture goes through the real manager, not a seeded registry.
  const registered = await call("mcp_register", {
    name: "playwright",
    tier: "on-demand",
    transport: "stdio",
    command: process.execPath,
    args: [join(here, "fake-playwright.mjs")],
  });
  assert.ok(textOf(registered).includes("playwright"), textOf(registered));
  assert.ok(approvals.some((item) => item.toolName === "mcp_register"), "local command approval was requested");
  pass("register real fake MCP server in isolated DSH_HOME");

  const loaded = await call("mcp_load", { name: "playwright" });
  const loadedText = textOf(loaded);
  assert.ok(loadedText.includes("scene: browse"), loadedText.slice(0, 500));
  assert.ok(loadedText.includes("browser_snapshot"), "allowed browser tool is listed");
  assert.ok(!loadedText.includes("browser_evaluate"), "advanced tool is hidden");
  assert.ok(!loadedText.includes("browser_console_messages"), "debug tool is hidden");
  pass("on-demand mcp_load lists only browse tools");

  const beforeCatalog = approvals.length;
  const firstCatalog = await catalogText(a);
  assert.ok(firstCatalog.includes("browser_snapshot"));
  assert.ok(!firstCatalog.includes("browser_evaluate"));
  assert.equal(approvals.length, beforeCatalog, "catalog injection does not request approval");
  pass("model catalog is scene-filtered and side-effect free");

  const snap = await call("mcp_call", { name: "playwright", tool: "browser_snapshot", args: {} });
  assert.ok(textOf(snap).includes("called:browser_snapshot"), textOf(snap));
  assert.equal(approvals.length, beforeCatalog, "non-confirm browse tool needs no approval");

  const beforeDeny = approvals.length;
  let denied = "";
  try {
    await call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: { code: "1+1" } });
  } catch (error) {
    denied = String(error?.message ?? error);
  }
  assert.match(denied, /browser_evaluate/);
  assert.match(denied, /browse/);
  assert.equal(approvals.length, beforeDeny, "scene denial precedes approval and server call");
  pass("on-demand unsafe tool is denied before approval", denied.replace(/\s+/g, " ").slice(0, 120));

  const switchedDebug = await switchScene("debug", a);
  assert.equal(switchedDebug.kind, "success", textOf(switchedDebug));
  const debugText = textOf(await call("mcp_load", { name: "playwright" }));
  assert.ok(debugText.includes("scene: debug"));
  assert.ok(debugText.includes("browser_console_messages"));
  assert.ok(debugText.includes("browser_network_requests"));
  assert.ok(debugText.includes("browser_emulate_media"));
  assert.ok(!debugText.includes("browser_evaluate"));
  assert.ok(!debugText.includes("browser_run_code_unsafe"));
  const debugSnap = await call("mcp_call", { name: "playwright", tool: "browser_network_requests", args: {} });
  assert.ok(textOf(debugSnap).includes("called:browser_network_requests"));
  pass("debug scene opens read-only tools and blocks advanced ones");

  const status = await switchScene("", a);
  assert.equal(status.kind, "success", textOf(status));
  assert.ok(textOf(status).includes("debug"));
  assert.ok(textOf(status).includes("已发现工具 14 项"), textOf(status));
  assert.ok(textOf(status).includes("已发现工具 25 项"), textOf(status));
  pass("/mcp-scene reports current scene and discovered tool counts");

  const bad = await switchScene("no-such-scene", a);
  assert.equal(bad.kind, "error", textOf(bad));
  assert.ok(textOf(bad).includes("debug"), "invalid input does not change the active scene");
  pass("invalid scene name is rejected without changing state");

  const advanced = await switchScene("advanced", a);
  assert.equal(advanced.kind, "success", textOf(advanced));
  const advancedText = textOf(await call("mcp_load", { name: "playwright", peek: true }));
  assert.ok(advancedText.includes("scene: advanced"));
  assert.ok(advancedText.includes("browser_evaluate"));
  assert.ok(advancedText.includes("browser_console_messages"));
  pass("advanced scene exposes all 25 tools after a peek");

  const approvalsBeforeRisk = approvals.length;
  approvalMode = "denied";
  let riskDenied = "";
  try {
    await call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: { code: "1+1" } });
  } catch (error) {
    riskDenied = String(error?.message ?? error);
  }
  assert.match(riskDenied, /not approved|was not approved/i);
  assert.equal(approvals.length, approvalsBeforeRisk + 1, "confirm tool asks once");
  assert.ok(String(approvals.at(-1)?.reason).includes("browser_evaluate"));
  approvalMode = "allowed-once";
  const evaluated = await call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: { code: "1+1" } });
  assert.ok(textOf(evaluated).includes("called:browser_evaluate"), textOf(evaluated));
  assert.equal(approvals.length, approvalsBeforeRisk + 2, "explicit allowed-once was requested again");
  pass("advanced confirm tool requires approval for each call");

  const approvalsBeforeSafe = approvals.length;
  const safeAgain = await call("mcp_call", { name: "playwright", tool: "browser_snapshot", args: {} });
  assert.ok(textOf(safeAgain).includes("called:browser_snapshot"));
  assert.equal(approvals.length, approvalsBeforeSafe, "confirm-free tools never prompt");
  pass("allowed read tool bypasses confirm gate");

  const b = makeAgent("scene-smoke-b");
  const bPeek = textOf(await call("mcp_load", { name: "playwright", peek: true }, b));
  assert.ok(bPeek.includes("scene: browse"));
  assert.ok(!bPeek.includes("browser_evaluate"), "new session starts in browse even after A is advanced");
  const aPeek = textOf(await call("mcp_load", { name: "playwright", peek: true }, a));
  assert.ok(aPeek.includes("scene: advanced"));
  const changedB = await switchScene("debug", b);
  assert.equal(changedB.kind, "success", textOf(changedB));
  assert.ok(textOf(await call("mcp_load", { name: "playwright", peek: true }, a)).includes("browser_evaluate"));
  assert.ok(textOf(await call("mcp_load", { name: "playwright", peek: true }, b)).includes("browser_console_messages"));
  assert.ok(!textOf(await call("mcp_load", { name: "playwright", peek: true }, b)).includes("browser_evaluate"));
  pass("scene changes are isolated per conversation");

  // Upgrade the same entry to eager. It must register independently per agent.
  await call("mcp_register", {
    name: "playwright",
    tier: "eager",
    transport: "stdio",
    command: process.execPath,
    args: [join(here, "fake-playwright.mjs")],
  });
  assert.equal(countOf(a.registered), 25, "eager A advanced registers all 25");
  assert.equal(countOf(b.registered), 18, "eager B debug registers only 18");
  assert.ok(!b.registered.has("mcp__playwright__browser_evaluate"));
  pass("eager tools register per session using each scene", `A=${countOf(a.registered)}, B=${countOf(b.registered)}`);

  // Downgrading A to browse must remove registrations that are outside the new scene.
  const aBrowse = await switchScene("browse", a);
  assert.equal(aBrowse.kind, "success", textOf(aBrowse));
  assert.equal(countOf(a.registered), 14, "eager A browse drops down to 14");
  assert.ok(a.registered.has("mcp__playwright__browser_snapshot"));
  assert.ok(!a.registered.has("mcp__playwright__browser_evaluate"));
  assert.ok(a.registered.has("mcp__playwright__browser_emulate_media") === false);
  pass("downgrading reruns eager registration and removes extra native tools");

  const bDebug = await switchScene("debug", b);
  assert.equal(bDebug.kind, "success", textOf(bDebug));
  assert.equal(countOf(b.registered), 18);
  pass("switching up refreshes only that agent's eager registration");

  const aAdvancedAgain = await switchScene("advanced", a);
  assert.equal(aAdvancedAgain.kind, "success", textOf(aAdvancedAgain));
  assert.equal(countOf(a.registered), 25);
  const nativeEvaluate = a.registered.get("mcp__playwright__browser_evaluate");
  assert.ok(nativeEvaluate, "advanced eager registration includes browser_evaluate");
  const beforeNative = approvals.length;
  approvalMode = "denied";
  let nativeDenied = "";
  try {
    await nativeEvaluate.execute({ code: "1+1" }, execFor(a));
  } catch (error) {
    nativeDenied = String(error?.message ?? error);
  }
  assert.match(nativeDenied, /not approved|was not approved/i);
  assert.equal(approvals.length, beforeNative + 1);
  pass("eager confirm tool uses the same approval gate");
  approvalMode = "allowed-once";
  const nativeResult = await nativeEvaluate.execute({ code: "1+1" }, execFor(a));
  assert.ok(textOf(nativeResult).includes("called:browser_evaluate"), textOf(nativeResult));
  pass("approved eager tool reaches the local fixture");

  // A per-agent eager closure must not reuse A's guard for B.
  const bNativeDebugOnly = b.registered.get("mcp__playwright__browser_evaluate");
  assert.equal(bNativeDebugOnly, undefined, "B debug has no eager browser_evaluate");
  const beforeCross = approvals.length;
  const bConsole = b.registered.get("mcp__playwright__browser_console_messages");
  const consoleResult = await bConsole.execute({}, execFor(b));
  assert.ok(textOf(consoleResult).includes("called:browser_console_messages"));
  assert.equal(approvals.length, beforeCross, "debug console tool is allowed for B without prompt");
  pass("per-agent eager guards retain their own scene");

  // A real Playwright catalog is larger than the host's 12,000-character
  // result ceiling. Force a large scene-filtered catalog and follow the
  // advertised continuation cursor as a model would.
  await call("mcp_register", {
    name: "large-catalog",
    tier: "on-demand",
    transport: "stdio",
    command: process.execPath,
    args: [join(here, "fake-playwright.mjs")],
    env: { FAKE_PLAYWRIGHT_PAD: "800" },
  });
  const pageOne = (await call("mcp_load", { name: "large-catalog" })).text;
  assert.ok(pageOne.length > 0 && pageOne.length <= 9000, `first page length ${pageOne.length}`);
  assert.ok(pageOne.includes("scene: advanced"));
  const chunks = [];
  const pageLengths = [];
  const seenCursors = new Set();
  let page = pageOne;
  let expectedTotal;
  let cursor = 0;
  for (let pageNumber = 1; ; pageNumber++) {
    assert.ok(pageNumber <= 10, "pagination must converge");
    assert.ok(page.length <= 9000, `page ${pageNumber} is bounded: ${page.length}`);
    pageLengths.push(page.length);
    const footerAt = page.lastIndexOf("\n\n[mcp_load pagination: ");
    if (footerAt === -1) {
      chunks.push(page);
      assert.equal(chunks.join("").length, expectedTotal, "last page reaches declared total");
      break;
    }
    const body = page.slice(0, footerAt);
    const footer = page.slice(footerAt + 2);
    const match = /^\[mcp_load pagination: characters (\d+)–(\d+) of (\d+)\. Next page: call mcp_load with (\{.*\}); continuing does not reload the MCP server\.\]$/.exec(footer);
    assert.ok(match, `complete footer on page ${pageNumber}: ${footer.slice(-180)}`);
    const from = Number(match[1]);
    const to = Number(match[2]);
    const total = Number(match[3]);
    const next = JSON.parse(match[4]);
    assert.equal(from, cursor + 1, "cursor picks up exactly where the prior page ended");
    assert.equal(to - from + 1, body.length, "declared character range matches page body");
    assert.ok(to < total && next.cursor === to, "footer cursor is the next zero-based offset");
    assert.ok(!seenCursors.has(next.cursor), "continuation cursor advances");
    seenCursors.add(next.cursor);
    assert.equal(next.name, "large-catalog");
    assert.equal(next.peek, true);
    if (expectedTotal === undefined) expectedTotal = total;
    assert.equal(total, expectedTotal, "total stays stable across pages");
    chunks.push(body);
    cursor = next.cursor;
    // Exactly the call printed in the footer: read-only continuation must work
    // without reconnecting or changing the current scene.
    page = (await call("mcp_load", next)).text;
  }
  const reassembled = chunks.join("");
  assert.ok(pageLengths.length >= 2, `large catalog spans pages: ${pageLengths.join(",")}`);
  assert.ok(reassembled.includes("scene: advanced"));
  assert.ok(reassembled.includes("browser_evaluate"));
  assert.ok(reassembled.includes("browser_run_code_unsafe"));
  assert.ok(reassembled.includes("P".repeat(800)), "oversized description content is lossless");
  assert.equal(reassembled.split("\n- browser_").length - 1, 25, "all 25 allowed tools survive pagination");
  let badCursor = "";
  try {
    await call("mcp_load", { name: "large-catalog", peek: true, cursor: reassembled.length + 100 });
  } catch (error) {
    badCursor = String(error?.message ?? error);
  }
  assert.match(badCursor, /cursor.*outside/i);
  pass("mcp_load paginates a large scene catalog losslessly", `pages=${pageLengths.join(",")} total=${expectedTotal}`);

  assert.ok(commands.has("mcp-scene"));
  pass("slash command /mcp-scene is registered");
  console.log(`SCENE_SMOKE_OK ${passed.length} checks`);
} finally {
  for (const effect of effects.reverse()) {
    try {
      if (typeof effect === "function") await effect();
      else if (effect && typeof effect.dispose === "function") await effect.dispose();
    } catch {}
  }
  // Keep logs on failure; clean on success after subprocess disposal settles.
  if (passed.length >= 16) rmSync(tmp, { recursive: true, force: true });
}
