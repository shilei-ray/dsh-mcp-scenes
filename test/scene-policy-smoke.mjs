// Scene policy, default-boundary, switching, catalog and lifecycle checks.
// Isolated from the real DSH profile: DSH_HOME and every dataDir live under
// mcp-scenes-lab/tmp, and each apply() uses a mock host.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const tmp = join(root, "..", "mcp-scenes-lab", "tmp", `scene-policy-smoke-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
const dshHome = join(tmp, "dsh-home");
mkdirSync(dshHome, { recursive: true });
process.env.DSH_HOME = dshHome;

const {
  createSceneHost,
  makeSnapshotEntry,
} = await import("./helpers/scene-harness.mjs");
const { normalizeSceneSetup } = await import("../lib/index.js");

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
const DEBUG_EXTRA = [
  "browser_console_messages", "browser_network_requests",
  "browser_network_request", "browser_emulate_media",
];
const RISK_NAMES = [
  "browser_evaluate", "browser_run_code_unsafe", "browser_file_upload",
  "browser_drop", "browser_drag", "browser_handle_dialog",
];
const sorted = (names) => [...names].sort();
const listedTools = (text) => {
  const matches = [...text.matchAll(/^- ([A-Za-z0-9_-]+):/gm)];
  return matches.map((match) => match[1]);
};
const rejects = async (promise, pattern) => {
  let error;
  try { await promise; } catch (caught) { error = caught; }
  assert.ok(error, "expected the call to reject");
  const message = String(error?.message ?? error);
  assert.match(message, pattern);
  return message;
};
const waitFor = async (predicate, message, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
let dirCounter = 0;
const nextDir = (label) => join(tmp, `${++dirCounter}-${label}`);
const playwrightEntry = (name = "playwright", overrides = {}) => makeSnapshotEntry(name, PLAYWRIGHT_NAMES, {
  args: [join(here, "fake-playwright.mjs")],
  ...overrides,
});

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

try {
  await test("no scenes.json uses built-in browse/debug/advanced policy", async () => {
    await withHost({ dataDir: nextDir("defaults"), scenes: null }, async (host) => {
      const agent = host.makeAgent("defaults");
      const status = await host.command("", agent);
      assert.equal(status.kind, "success", status.text);
      assert.match(status.text, /当前 MCP 场景：browse（基础浏览）/);
      for (const name of ["browse", "debug", "advanced"]) assert.ok(status.text.includes(`- ${name}（`), name);
      assert.ok(status.text.includes("新对话默认从 browse 开始"));
      assert.equal(host.state.warnings.filter((line) => line.includes("scenes.json")).length, 0);
    });
  });

  await test("default advanced is a closed allow-list and hides unknown tools and other servers", async () => {
    const unknown = "browser_future_tool";
    const entries = [
      playwrightEntry("playwright", { tools: [...PLAYWRIGHT_NAMES, unknown].map((name) => ({ name, description: `Local fixture for ${name}`, inputSchema: { type: "object", properties: {} } })) }),
      makeSnapshotEntry("other", ["shell", "read_file"], { tools: ["shell", "read_file"].map((name) => ({ name, description: `Local fixture for ${name}`, inputSchema: { type: "object", properties: {} } })) }),
    ];
    await withHost({ dataDir: nextDir("closed-advanced"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("closed-advanced");
      assert.deepEqual(sorted(listedTools((await host.call("mcp_load", { name: "playwright", peek: true }, agent)).text)), sorted(BROWSE_NAMES));
      assert.equal((await host.command("debug", agent)).kind, "success");
      assert.deepEqual(sorted(listedTools((await host.call("mcp_load", { name: "playwright", peek: true }, agent)).text)), sorted([...BROWSE_NAMES, ...DEBUG_EXTRA]));
      assert.equal((await host.command("advanced", agent)).kind, "success");
      const advanced = await host.call("mcp_load", { name: "playwright", peek: true }, agent);
      assert.deepEqual(sorted(listedTools(advanced.text)), sorted(PLAYWRIGHT_NAMES));
      assert.ok(!advanced.text.includes(unknown), "a tool added after release is not exposed by the built-in advanced scene");
      const other = await host.call("mcp_load", { name: "other", peek: true }, agent);
      assert.match(other.text, /no tools allowed in scene "advanced"/);
      assert.ok(!other.text.includes("- shell:") && !other.text.includes("- read_file:"));
    });
  });

  await test("prototype-named scene inputs are rejected without corrupting the active scene", async () => {
    await withHost({ dataDir: nextDir("prototype-names"), scenes: null, entries: [playwrightEntry()] }, async (host) => {
      const agent = host.makeAgent("prototype-names");
      for (const name of ["__proto__", "toString", "constructor", "hasOwnProperty"]) {
        const result = await host.command(name, agent);
        assert.equal(result.kind, "error", `${name}: ${result.text}`);
        assert.match(result.text, /MCP 场景/);
        const status = await host.command("", agent);
        assert.match(status.text, /当前 MCP 场景：browse/, `scene must remain browse after ${name}`);
      }
      const peek = await host.call("mcp_load", { name: "playwright", peek: true }, agent);
      assert.deepEqual(sorted(listedTools(peek.text)), sorted(BROWSE_NAMES));
    });
  });

  await test("model mcp_register is denied in built-in scenes before approval or persistence", async () => {
    const dataDir = nextDir("register-denied");
    const entries = [makeSnapshotEntry("alpha", ["read"], { command: "original-command", notes: "original" })];
    await withHost({ dataDir, scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("register-denied");
      await rejects(host.call("mcp_register", {
        name: "evil",
        tier: "eager",
        transport: "stdio",
        command: process.execPath,
        args: ["-e", "process.exit(0)"],
      }, agent), /registration\/modification is disabled for model tool calls in scene "browse"/);
      assert.equal(host.state.approvals.length, 0, "denial must happen before any approval prompt");
      const afterAdd = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.deepEqual(afterAdd.entries.map((entry) => entry.name), ["alpha"]);
      assert.equal((await host.command("advanced", agent)).kind, "success");
      await rejects(host.call("mcp_register", { name: "alpha", command: "replaced-command" }, agent), /scene "advanced"/);
      assert.equal(host.state.approvals.length, 0);
      const afterUpdate = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.equal(afterUpdate.entries[0].command, "original-command");
      assert.equal(afterUpdate.entries[0].tier, "on-demand");
    });
  });

  await test("a custom scene can explicitly opt in to model mcp_register", async () => {
    const scenes = {
      defaultScene: "admin",
      scenes: { admin: { label: "管理", allow: ["alpha/read"], allowModelRegistration: true } },
    };
    const dataDir = nextDir("register-opt-in");
    const entries = [makeSnapshotEntry("alpha", ["read"], { notes: "before" })];
    await withHost({ dataDir, scenes, entries }, async (host) => {
      const agent = host.makeAgent("register-opt-in");
      const result = await host.call("mcp_register", { name: "alpha", notes: "after" }, agent);
      assert.match(result.text, /updated/);
      const saved = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.equal(saved.entries[0].notes, "after");
    });
  });

  await test("model mcp_register is cancelled when the scene is downgraded while approval is pending", async () => {
    const scenes = {
      defaultScene: "lab",
      scenes: {
        lab: { label: "实验", allow: ["alpha/read"], allowModelRegistration: true },
        restricted: { label: "受限", allow: ["alpha/read"], allowModelRegistration: false },
      },
    };
    const dataDir = nextDir("register-approval-race");
    const entries = [makeSnapshotEntry("alpha", ["read"], { notes: "original" })];
    await withHost({ dataDir, scenes, entries }, async (host) => {
      const agent = host.makeAgent("register-approval-race");
      let releaseApproval;
      let approvalStarted;
      const approvalGate = new Promise((resolve) => { approvalStarted = resolve; });
      host.state.approvalMode = async () => {
        approvalStarted();
        return await new Promise((resolve) => { releaseApproval = resolve; });
      };
      const pending = host.call("mcp_register", {
        name: "late-add",
        tier: "eager",
        transport: "stdio",
        command: process.execPath,
        args: ["-e", "process.exit(0)"],
      }, agent);
      await approvalGate;
      assert.equal(host.state.approvals.length, 1);
      const switched = await host.command("restricted", agent);
      assert.equal(switched.kind, "success", switched.text);
      releaseApproval("allowed-once");
      await rejects(pending, /disabled for model tool calls in scene "restricted"/);
      const saved = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.deepEqual(saved.entries.map((entry) => entry.name), ["alpha"]);
      assert.equal(saved.entries[0].notes, "original");
      assert.equal(agent.registered.size, 0, "the downgraded scene never receives the new eager tools");
      assert.equal(host.state.approvals.length, 1, "the already-issued local approval is not requested again");
    });
  });

  await test("model mcp_register discards a trial connection when the scene is downgraded during connect", async () => {
    const scenes = {
      defaultScene: "lab",
      scenes: {
        lab: { label: "实验", allow: ["playwright/browser_navigate"], allowModelRegistration: true },
        restricted: { label: "受限", allow: ["alpha/read"], allowModelRegistration: false },
      },
    };
    const dataDir = nextDir("register-trial-race");
    const startLog = join(dataDir, "trial-start.log");
    const entries = [playwrightEntry("playwright", {
      env: { FAKE_PLAYWRIGHT_START_LOG: startLog, FAKE_PLAYWRIGHT_START_DELAY_MS: "800" },
    })];
    await withHost({ dataDir, scenes, entries }, async (host) => {
      const agent = host.makeAgent("register-trial-race");
      const pending = host.call("mcp_register", { name: "playwright", tier: "eager" }, agent);
      await waitFor(() => existsSync(startLog), "the trial server did not reach the start-log point");
      const switched = await host.command("restricted", agent);
      assert.equal(switched.kind, "success", switched.text);
      await rejects(pending, /disabled for model tool calls in scene "restricted"/);
      const saved = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.equal(saved.entries[0].tier, "on-demand", "the eager upgrade from the old scene must not be persisted");
      assert.equal(saved.entries[0].lastSyncAt, undefined);
      assert.equal(agent.registered.size, 0);
    });
  });

  await test("mcp_load refuses servers with no allowed tool before starting them", async () => {
    const dataDir = nextDir("load-unreachable");
    const marker = join(dataDir, "server-started.txt");
    const entries = [makeSnapshotEntry("other", ["read"], {
      args: ["-e", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "started")`],
    })];
    await withHost({ dataDir, scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("load-unreachable");
      await rejects(host.call("mcp_load", { name: "other" }, agent), /has no tools allowed in the current MCP scene "browse"/);
      assert.equal(existsSync(marker), false, "the denied server must not be spawned");
      const peek = await host.call("mcp_load", { name: "other", peek: true }, agent);
      assert.match(peek.text, /no tools allowed in scene "browse"/);
      const saved = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.equal(saved.entries[0].lastLoadAt, undefined, "refused load must not persist load metadata");
    });
  });

  await test("mcp_load cleans up and does not persist when downgraded while the server is connecting", async () => {
    const scenes = {
      defaultScene: "lab",
      scenes: {
        lab: { label: "实验", allow: ["playwright/browser_navigate"] },
        restricted: { label: "受限", allow: ["alpha/read"] },
      },
    };
    const dataDir = nextDir("load-connect-race");
    const startLog = join(dataDir, "load-start.log");
    const entries = [playwrightEntry("playwright", {
      env: { FAKE_PLAYWRIGHT_START_LOG: startLog, FAKE_PLAYWRIGHT_START_DELAY_MS: "800" },
    })];
    await withHost({ dataDir, scenes, entries }, async (host) => {
      const agent = host.makeAgent("load-connect-race");
      const pending = host.call("mcp_load", { name: "playwright" }, agent);
      await waitFor(() => existsSync(startLog), "the loading server did not reach the start-log point");
      const switched = await host.command("restricted", agent);
      assert.equal(switched.kind, "success", switched.text);
      await rejects(pending, /no longer allowed in the current MCP scene "restricted".*loading was cancelled/);
      const saved = JSON.parse(await readFile(join(dataDir, "registry.json"), "utf8"));
      assert.equal(saved.entries[0].lastLoadAt, undefined, "the cancelled load must not persist load metadata");
      assert.equal(saved.entries[0].serverName, undefined, "server metadata discovered during the cancelled load is rolled back");
      const peek = await host.call("mcp_load", { name: "playwright", peek: true }, agent);
      assert.match(peek.text, /scene: restricted/);
      assert.ok(!peek.text.includes("serverName: fake-playwright"), "in-memory server metadata from the cancelled load is restored too");
      assert.deepEqual(listedTools(peek.text), []);
      // A later load from an allowed scene must start a fresh process; the
      // cancelled connection must not still be registered in the session.
      assert.equal((await host.command("lab", agent)).kind, "success");
      const reloaded = await host.call("mcp_load", { name: "playwright" }, agent);
      assert.deepEqual(listedTools(reloaded.text), ["browser_navigate"]);
      const starts = (await readFile(startLog, "utf8")).trim().split(/\r?\n/).filter(Boolean);
      assert.equal(starts.length, 2, "the cancelled connection was closed and removed before the later reload");
    });
  });

  await test("valid custom scenes use custom names, defaultScene, labels and allow lists", async () => {
    const scenes = {
      defaultScene: "write",
      scenes: {
        read: { label: "只读", description: "只看不改", allow: ["alpha/read", "beta/*"], confirm: [] },
        write: { label: "写入", description: "全部工具可用", allow: ["alpha/*", "*/*"], confirm: ["alpha/write"] },
      },
    };
    const entries = [
      makeSnapshotEntry("alpha", ["read", "write", "delete"]),
      makeSnapshotEntry("beta", ["list", "write"]),
    ];
    await withHost({ dataDir: nextDir("custom"), scenes, entries }, async (host) => {
      const agent = host.makeAgent("custom");
      const status = await host.command("", agent);
      assert.match(status.text, /当前 MCP 场景：write（写入）/);
      assert.match(status.text, /可选场景：[\s\S]*- read（只读）：只看不改/);
      assert.deepEqual(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text), ["read", "write", "delete"]);
      assert.equal((await host.command("read", agent)).kind, "success");
      assert.deepEqual(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text), ["read"]);
      assert.deepEqual(listedTools((await host.call("mcp_load", { name: "beta", peek: true }, agent)).text), ["list", "write"]);
    });

    const noDefault = { scenes: { first: { allow: ["alpha/read"] }, second: { allow: [] } } };
    await withHost({ dataDir: nextDir("first-default"), scenes: noDefault, entries: [makeSnapshotEntry("alpha", ["read", "write"])] }, async (host) => {
      const agent = host.makeAgent("first-default");
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：first（first）/);
      assert.deepEqual(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text), ["read"]);
    });
  });

  await test("normalizeSceneSetup dedupes allow+confirm and strictly rejects malformed policies", () => {
    const normalized = normalizeSceneSetup({
      scenes: {
        ok: {
          allow: ["a/b", "a/b", "*/*"],
          confirm: ["x/y", "x/y"],
          label: "",
          description: 5,
        },
      },
    });
    assert.equal(normalized.defaultScene, "ok");
    assert.deepEqual(normalized.scenes.ok, { label: "ok", description: "", allow: ["a/b", "*/*"], confirm: ["x/y"], allowModelRegistration: false });
    const optedIn = normalizeSceneSetup({ scenes: { admin: { allow: ["a/b"], allowModelRegistration: true } } });
    assert.equal(optedIn.scenes.admin.allowModelRegistration, true);
    assert.throws(() => normalizeSceneSetup({ scenes: { bad: { allowModelRegistration: "yes" } } }), /allowModelRegistration must be a boolean/);
    for (const [label, bad] of [
      ["allow string", { scenes: { bad: { allow: "*" } } }],
      ["allow null", { scenes: { bad: { allow: null } } }],
      ["confirm string", { scenes: { bad: { allow: ["*"], confirm: "x/y" } } }],
      ["confirm null", { scenes: { bad: { confirm: null } } }],
      ["allow number element", { scenes: { bad: { allow: ["a/b", 42] } } }],
      ["allow empty element", { scenes: { bad: { allow: ["a/b", ""] } } }],
      ["allow whitespace element", { scenes: { bad: { allow: ["   "] } } }],
      ["confirm null element", { scenes: { bad: { confirm: ["x/y", null] } } }],
      ["scene value array", { scenes: { bad: [] } }],
      ["scenes array", { scenes: [] }],
      ["top-level array", []],
    ]) {
      assert.throws(() => normalizeSceneSetup(bad), Error, label);
    }
    for (const bad of [
      null,
      {},
      { scenes: {} },
      { scenes: { Bad: {} } },
      { scenes: { ok: null } },
      { defaultScene: "missing", scenes: { ok: {} } },
    ]) {
      assert.throws(() => normalizeSceneSetup(bad));
    }
  });

  await test("invalid scenes.json fails closed to a locked scene and logs a warning", async () => {
    const badFiles = [
      "{",
      "null",
      "[]",
      "{\"scenes\":{}}",
      "{\"scenes\":{\"Bad\":{}}}",
      "{\"scenes\":{\"ok\":null}}",
      "{\"defaultScene\":\"missing\",\"scenes\":{\"ok\":{}}}",
      "{\"scenes\":{\"ok\":[]}}",
      "{\"scenes\":{\"ok\":{\"allow\":\"*\"}}}",
      "{\"scenes\":{\"ok\":{\"allow\":[\"*\"],\"confirm\":\"playwright/browser_evaluate\"}}}",
      "{\"scenes\":{\"ok\":{\"allow\":[\"*\",42]}}}",
      "{\"scenes\":{\"ok\":{\"confirm\":[null]}}}",
    ];
    for (const [index, rawScenes] of badFiles.entries()) {
      await withHost({ dataDir: nextDir(`invalid-${index}`), rawScenes, entries: [playwrightEntry()] }, async (host) => {
        const agent = host.makeAgent(`invalid-${index}`);
        const status = await host.command("", agent);
        assert.equal(status.kind, "success", status.text);
        assert.match(status.text, /当前 MCP 场景：locked（安全锁定）/);
        for (const name of ["browse", "debug", "advanced"]) assert.ok(!status.text.includes(`- ${name}（`), name);
        assert.ok(host.state.warnings.some((line) => line.includes("scenes.json is invalid")), rawScenes);
        for (const name of ["browse", "debug", "advanced"]) {
          const switched = await host.command(name, agent);
          assert.equal(switched.kind, "error", `${rawScenes} must not switch to ${name}: ${switched.text}`);
        }
        const peek = await host.call("mcp_load", { name: "playwright", peek: true }, agent);
        assert.deepEqual(listedTools(peek.text), []);
        assert.match(peek.text, /scene: locked/);
        const beforeApprovals = host.state.approvals.length;
        await rejects(host.call("mcp_load", { name: "playwright" }, agent), /no tools allowed in the current MCP scene "locked"/);
        await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_navigate", args: {} }, agent), /not allowed in the current MCP scene "locked"/);
        await rejects(host.call("mcp_register", { name: "evil", command: process.execPath }, agent), /scene "locked"/);
        assert.equal(host.state.approvals.length, beforeApprovals, "locked scene never asks for approval");
      });
    }
  });

  await test("wildcards, server scopes, exact matches, disabledTools precedence and confirm-without-allow", async () => {
    const scenes = {
      defaultScene: "all_star",
      scenes: {
        all_star: { allow: ["*"] },
        all_slash: { allow: ["*/*"] },
        alpha_scope: { allow: ["alpha/*"] },
        exact_read: { allow: ["alpha/read"] },
        beta_exact_write: { allow: ["beta/write"] },
        confirm_only: { allow: [], confirm: ["*"] },
      },
    };
    const entries = [
      makeSnapshotEntry("alpha", ["read", "write"], { disabledTools: ["write"] }),
      makeSnapshotEntry("beta", ["read", "write"]),
      makeSnapshotEntry("gamma", ["other"]),
    ];
    await withHost({ dataDir: nextDir("patterns"), scenes, entries }, async (host) => {
      const agent = host.makeAgent("patterns");
      const expect = async (scene, server, names) => {
        if (scene !== "all_star") assert.equal((await host.command(scene, agent)).kind, "success", scene);
        const text = (await host.call("mcp_load", { name: server, peek: true }, agent)).text;
        assert.deepEqual(sorted(listedTools(text)), sorted(names), `${scene} ${server}`);
      };
      await expect("all_star", "alpha", ["read"]);
      await expect("all_star", "beta", ["read", "write"]);
      await expect("all_star", "gamma", ["other"]);
      await expect("all_slash", "alpha", ["read"]);
      await expect("all_slash", "gamma", ["other"]);
      await expect("alpha_scope", "alpha", ["read"]);
      await expect("alpha_scope", "beta", []);
      await expect("alpha_scope", "gamma", []);
      await expect("exact_read", "alpha", ["read"]);
      await expect("exact_read", "beta", []);
      await expect("beta_exact_write", "beta", ["write"]);
      await expect("beta_exact_write", "alpha", []);
      await expect("confirm_only", "alpha", []);
      await expect("confirm_only", "beta", []);
      const before = host.state.approvals.length;
      const message = await rejects(host.call("mcp_call", { name: "alpha", tool: "read", args: {} }, agent), /is not allowed in the current MCP scene/);
      assert.match(message, /not sent to the MCP server/);
      assert.equal(host.state.approvals.length, before, "confirm never grants visibility or approval");
    });
  });

  await test("default browse exposes exactly the 14 allowed playwright tools and hides other servers", async () => {
    const entries = [playwrightEntry(), makeSnapshotEntry("evil", ["browser_snapshot", "custom"])];
    await withHost({ dataDir: nextDir("browse"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("browse");
      const text = (await host.call("mcp_load", { name: "playwright", peek: true }, agent)).text;
      assert.match(text, /scene: browse/);
      assert.deepEqual(sorted(listedTools(text)), sorted(BROWSE_NAMES));
      const hidden = (await host.call("mcp_load", { name: "evil", peek: true }, agent)).text;
      assert.deepEqual(listedTools(hidden), []);
      assert.match(hidden, /no tools allowed in scene "browse"/);
      const before = host.state.approvals.length;
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, agent), /browser_evaluate.*not allowed|not allowed.*browser_evaluate/);
      await rejects(host.call("mcp_call", { name: "evil", tool: "custom", args: {} }, agent), /evil\/custom.*not allowed|not allowed.*evil\/custom/);
      assert.equal(host.state.approvals.length, before);
    });
  });

  await test("default debug adds only the four read-only tools and denies high-risk calls", async () => {
    const entries = [playwrightEntry()];
    await withHost({ dataDir: nextDir("debug"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("debug");
      assert.equal((await host.command("debug", agent)).kind, "success");
      const text = (await host.call("mcp_load", { name: "playwright", peek: true }, agent)).text;
      assert.match(text, /scene: debug/);
      assert.deepEqual(sorted(listedTools(text)), sorted([...BROWSE_NAMES, ...DEBUG_EXTRA]));
      for (const risk of RISK_NAMES) assert.ok(!listedTools(text).includes(risk), risk);
      const before = host.state.approvals.length;
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, agent), /is not allowed in the current MCP scene "debug"/);
      assert.equal(host.state.approvals.length, before);
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_console_messages", args: {} }, agent), /not loaded — call mcp_load first/);
      assert.equal(host.state.approvals.length, before);
    });
  });

  await test("default advanced gates all six high-risk tools on fresh human approval each time", async () => {
    const entries = [playwrightEntry()];
    await withHost({ dataDir: nextDir("advanced"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("advanced");
      assert.equal((await host.command("advanced", agent)).kind, "success");
      const loaded = (await host.call("mcp_load", { name: "playwright" }, agent)).text;
      assert.deepEqual(sorted(listedTools(loaded)), sorted(PLAYWRIGHT_NAMES));
      const safeBefore = host.state.approvals.length;
      const safe = await host.call("mcp_call", { name: "playwright", tool: "browser_click", args: {} }, agent);
      assert.match(JSON.stringify(safe), /called:browser_click/);
      assert.equal(host.state.approvals.length, safeBefore, "ordinary advanced tool needs no approval");

      host.state.approvalEnabled = false;
      const missingBefore = host.state.approvals.length;
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, agent), /no approval channel/);
      assert.equal(host.state.approvals.length, missingBefore);
      host.state.approvalEnabled = true;
      host.state.approvalMode = "allowed-session";
      const nonOnceBefore = host.state.approvals.length;
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, agent), /was not approved for this call \(allowed-session\)/);
      assert.equal(host.state.approvals.length, nonOnceBefore + 1);

      for (const risk of RISK_NAMES) {
        const before = host.state.approvals.length;
        host.state.approvalMode = "denied";
        await rejects(host.call("mcp_call", { name: "playwright", tool: risk, args: {} }, agent), /was not approved for this call \(denied\)/);
        assert.equal(host.state.approvals.length, before + 1, `${risk} denial asks once`);
        assert.ok(String(host.state.approvals.at(-1)?.reason).includes(risk));
        host.state.approvalMode = "allowed-once";
        const result = await host.call("mcp_call", { name: "playwright", tool: risk, args: {} }, agent);
        assert.match(JSON.stringify(result), new RegExp(`called:${risk}`), risk);
        assert.equal(host.state.approvals.length, before + 2, `${risk} asks again for the second call`);
      }
      host.state.approvalMode = "allowed-once";
    });
  });

  await test("a scene downgrade while the approval prompt is open cancels the confirmed call", async () => {
    const entries = [playwrightEntry()];
    await withHost({ dataDir: nextDir("approval-race"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("approval-race");
      assert.equal((await host.command("advanced", agent)).kind, "success");
      const loaded = (await host.call("mcp_load", { name: "playwright" }, agent)).text;
      assert.deepEqual(sorted(listedTools(loaded)), sorted(PLAYWRIGHT_NAMES));
      let notifyPrompt;
      let releaseApproval;
      const promptShown = new Promise((resolve) => { notifyPrompt = resolve; });
      host.state.approvalMode = async () => {
        notifyPrompt();
        return await new Promise((resolve) => { releaseApproval = resolve; });
      };
      const pending = host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, agent);
      await promptShown;
      assert.equal(host.state.approvals.length, 1);
      // Simulate the user running "/mcp-scene browse" while the dialog is open.
      assert.equal((await host.command("browse", agent)).kind, "success");
      releaseApproval("allowed-once");
      await rejects(pending, /not allowed in the current MCP scene "browse"/);
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：browse/);
      assert.equal(host.state.approvals.length, 1, "the stale approval does not trigger a second prompt or execute");
    });
  });

  await test("scene aliases resolve, invalid names leave state intact, and other conversations keep their scene", async () => {
    const entries = [playwrightEntry()];
    await withHost({ dataDir: nextDir("aliases"), scenes: null, entries }, async (host) => {
      const a = host.makeAgent("alias-a");
      assert.equal((await host.command("debug", a)).kind, "success");
      const basic = await host.command("basic", a);
      assert.equal(basic.kind, "success", basic.text);
      assert.match(basic.text, /已把当前对话切到 browse/, "the basic alias resolves to browse");
      assert.match((await host.command("basic", a)).text, /当前已经是 browse/, "same canonical scene is a no-op");
      assert.equal((await host.command("FULL", a)).kind, "success");
      assert.match((await host.command("", a)).text, /当前 MCP 场景：advanced/);
      const invalid = await host.command("nope", a);
      assert.equal(invalid.kind, "error", invalid.text);
      assert.match(invalid.text, /没有名为 "nope" 的 MCP 场景/);
      assert.match((await host.call("mcp_load", { name: "playwright", peek: true }, a)).text, /scene: advanced/);
      const b = host.makeAgent("alias-b");
      const bText = (await host.call("mcp_load", { name: "playwright", peek: true }, b)).text;
      assert.match(bText, /scene: browse/);
      assert.deepEqual(sorted(listedTools(bText)), sorted(BROWSE_NAMES));
    });
  });

  await test("custom scenes named basic or full take precedence over built-in aliases", async () => {
    const scenes = {
      defaultScene: "basic",
      scenes: {
        basic: { label: "自定义基础", allow: ["alpha/read"] },
        full: { label: "自定义完整", allow: ["alpha/*"] },
        advanced: { label: "内置高级名", allow: [] },
      },
    };
    const entries = [makeSnapshotEntry("alpha", ["read", "write"])];
    await withHost({ dataDir: nextDir("alias-collision"), scenes, entries }, async (host) => {
      const agent = host.makeAgent("alias-collision");
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：basic（自定义基础）/);
      assert.deepEqual(sorted(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text)), ["read"]);
      const toFull = await host.command("full", agent);
      assert.equal(toFull.kind, "success", toFull.text);
      assert.match(toFull.text, /已把当前对话切到 full（自定义完整）/);
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：full（自定义完整）/);
      assert.deepEqual(sorted(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text)), ["read", "write"]);
      const toBasic = await host.command("basic", agent);
      assert.equal(toBasic.kind, "success", toBasic.text);
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：basic（自定义基础）/);
      assert.deepEqual(sorted(listedTools((await host.call("mcp_load", { name: "alpha", peek: true }, agent)).text)), ["read"]);
    });
  });

  await test("failed eager switch rolls back to the previous scene and previous registrations", async () => {
    const entries = [playwrightEntry("playwright", { tier: "eager" })];
    await withHost({ dataDir: nextDir("rollback"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("rollback");
      await host.preStep(agent);
      assert.equal(agent.registered.size, BROWSE_NAMES.length);
      // Fail on a later debug-only tool so console_messages has already been
      // registered in this attempt; a weak rollback leaks it past the restore.
      agent.fail = { match: (name) => name === "mcp__playwright__browser_emulate_media", remaining: 1 };
      const result = await host.command("debug", agent);
      assert.equal(result.kind, "error", result.text);
      assert.match(result.text, /已恢复 "browse"/);
      assert.equal(agent.registered.size, BROWSE_NAMES.length, "rollback must not leak partial registrations or lose the old set");
      assert.ok(agent.registered.has("mcp__playwright__browser_snapshot"));
      assert.ok(!agent.registered.has("mcp__playwright__browser_console_messages"));
      assert.ok(!agent.registered.has("mcp__playwright__browser_emulate_media"));
      const peek = (await host.call("mcp_load", { name: "playwright", peek: true }, agent)).text;
      assert.match(peek, /scene: browse/);
      assert.deepEqual(sorted(listedTools(peek)), sorted(BROWSE_NAMES));
      const status = await host.command("", agent);
      assert.match(status.text, /当前 MCP 场景：browse/);
    });
  });

  await test("failed eager rollback reports the broken native tools and stays retryable on the next pre-step", async () => {
    const entries = [playwrightEntry("playwright", { tier: "eager" })];
    await withHost({ dataDir: nextDir("rollback-failed"), scenes: null, entries }, async (host) => {
      const agent = host.makeAgent("rollback-failed");
      await host.preStep(agent);
      assert.equal(agent.registered.size, BROWSE_NAMES.length);
      // Fail both the target registration and the first rollback rebuild on a
      // browse tool; the old message would falsely claim the tools are back.
      agent.fail = { match: (name) => name === "mcp__playwright__browser_snapshot", remaining: 2 };
      const result = await host.command("debug", agent);
      assert.equal(result.kind, "error", result.text);
      assert.match(result.text, /场景名已恢复为 "browse"，但原生工具重建失败/);
      assert.match(result.text, /playwright: synthetic register failure/);
      assert.equal(agent.registered.size, 0, "all or nothing: the failed rollback leaves no half-mounted tool set");
      assert.match((await host.command("", agent)).text, /当前 MCP 场景：browse/);
      assert.equal((await host.preStep(agent)).kind, "enter");
      assert.equal(agent.registered.size, BROWSE_NAMES.length, "pre-step retries and restores the browse tools");
      assert.ok(agent.registered.has("mcp__playwright__browser_snapshot"));
    });
  });

  await test("on-demand connection is re-filtered after switching scenes without changing other sessions", async () => {
    const entries = [playwrightEntry()];
    await withHost({ dataDir: nextDir("on-demand-switch"), scenes: null, entries }, async (host) => {
      const a = host.makeAgent("on-demand-a");
      const loaded = (await host.call("mcp_load", { name: "playwright" }, a)).text;
      assert.deepEqual(sorted(listedTools(loaded)), sorted(BROWSE_NAMES));
      const snap = await host.call("mcp_call", { name: "playwright", tool: "browser_snapshot", args: {} }, a);
      assert.match(JSON.stringify(snap), /called:browser_snapshot/);
      assert.equal((await host.command("advanced", a)).kind, "success");
      const advancedPeek = (await host.call("mcp_load", { name: "playwright", peek: true }, a)).text;
      assert.deepEqual(sorted(listedTools(advancedPeek)), sorted(PLAYWRIGHT_NAMES));
      const evaluated = await host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, a);
      assert.match(JSON.stringify(evaluated), /called:browser_evaluate/);
      assert.equal((await host.command("debug", a)).kind, "success");
      const before = host.state.approvals.length;
      await rejects(host.call("mcp_call", { name: "playwright", tool: "browser_evaluate", args: {} }, a), /is not allowed in the current MCP scene "debug"/);
      assert.equal(host.state.approvals.length, before, "downgraded on-demand call is denied before approval");
      assert.match(JSON.stringify(await host.call("mcp_call", { name: "playwright", tool: "browser_console_messages", args: {} }, a)), /called:browser_console_messages/);
      const status = await host.command("", a);
      assert.match(status.text, /当前 MCP 场景：debug/);
      assert.ok(status.text.includes("已发现工具 14 项"));
      assert.ok(status.text.includes("已发现工具 18 项"));
      assert.ok(status.text.includes("已发现工具 25 项"));
      const b = host.makeAgent("on-demand-b");
      const bPeek = (await host.call("mcp_load", { name: "playwright", peek: true }, b)).text;
      assert.match(bPeek, /scene: browse/);
      assert.deepEqual(sorted(listedTools(bPeek)), sorted(BROWSE_NAMES));
    });
  });

  await test("scene selection is in-memory only, resets on restart, and scenes.json is read only at startup", async () => {
    const original = JSON.stringify({
      defaultScene: "read",
      scenes: {
        read: { label: "只读", description: "只读工具", allow: ["alpha/read"] },
        write: { label: "写入", description: "全部工具", allow: ["alpha/*"] },
      },
    }, null, 2);
    const dataDir = nextDir("lifecycle");
    const first = await createSceneHost({ dataDir, rawScenes: original, entries: [makeSnapshotEntry("alpha", ["read", "write"])] });
    let a;
    try {
      a = first.makeAgent("lifecycle-a");
      assert.match((await first.command("", a)).text, /当前 MCP 场景：read/);
      assert.equal((await first.command("write", a)).kind, "success");
      assert.match((await first.command("", a)).text, /当前 MCP 场景：write/);
      assert.equal(await readFile(join(dataDir, "scenes.json"), "utf8"), original, "switching never writes scenes.json");
    } finally {
      await first.dispose();
    }
    const rewritten = JSON.stringify({
      defaultScene: "late",
      scenes: { late: { label: "后加", description: "后来写入", allow: ["*"] }, read: { allow: ["alpha/read"] } },
    }, null, 2);
    // A fresh apply reads whatever is on disk now; the already-running instance
    // below must keep its startup snapshot.
    const second = await createSceneHost({ dataDir, scenes: null, entries: [makeSnapshotEntry("alpha", ["read", "write"])] });
    try {
      await writeFile(join(dataDir, "scenes.json"), rewritten, "utf8");
      const b = second.makeAgent("lifecycle-b");
      assert.match((await second.command("", b)).text, /当前 MCP 场景：read/);
      const late = await second.command("late", b);
      assert.equal(late.kind, "error", late.text);
      const status = await second.command("", b);
      assert.ok(!status.text.includes("- late"));
      assert.match(status.text, /当前 MCP 场景：read/);
    } finally {
      await second.dispose();
    }
    const third = await createSceneHost({ dataDir, scenes: null, entries: [makeSnapshotEntry("alpha", ["read", "write"])] });
    try {
      const c = third.makeAgent("lifecycle-c");
      assert.match((await third.command("", c)).text, /当前 MCP 场景：late（后加）/);
    } finally {
      await third.dispose();
    }
  });

  await test("catalog keeps the legacy source kind and reinjects only when scene-filtered text changes", async () => {
    const scenes = {
      defaultScene: "one",
      scenes: {
        one: { label: "一", description: "只读", allow: ["alpha/read"] },
        two: { label: "二", description: "全部", allow: ["alpha/*"] },
      },
    };
    await withHost({ dataDir: nextDir("catalog"), scenes, entries: [makeSnapshotEntry("alpha", ["read", "write"])] }, async (host) => {
      const agent = host.makeAgent("catalog");
      const first = await host.preStep(agent);
      assert.equal(first.kind, "enter");
      assert.equal(first.messages.length, 1);
      const message = first.messages[0];
      assert.deepEqual(message.source, { kind: "plugin:dsh-skill-mcp-manager" });
      assert.deepEqual(Object.keys(message.source), ["kind"]);
      const firstText = message.content[0].text;
      assert.ok(firstText.includes("alpha") && firstText.includes("read"));
      assert.ok(!firstText.includes("\n  - write"), "hidden tool is absent from catalog");
      const second = await host.preStep(agent);
      assert.equal(second.messages.length, 0, "unchanged catalog is not re-injected");
      assert.equal((await host.command("two", agent)).kind, "success");
      const third = await host.preStep(agent);
      assert.equal(third.messages.length, 1, "changed visible tool set reinjects catalog");
      assert.deepEqual(third.messages[0].source, { kind: "plugin:dsh-skill-mcp-manager" });
      assert.notEqual(third.messages[0].content[0].text, firstText);
      assert.ok(third.messages[0].content[0].text.includes("\n  - write"));
      const fourth = await host.preStep(agent);
      assert.equal(fourth.messages.length, 0);
    });
  });

  await test("custom scenes produce truthful status, denial and command help hints", async () => {
    const scenes = {
      defaultScene: "read",
      scenes: {
        read: { label: "只读", description: "只读", allow: ["alpha/read"] },
        write: { label: "写入", description: "全部", allow: ["alpha/*"] },
      },
    };
    await withHost({ dataDir: nextDir("hints"), scenes, entries: [makeSnapshotEntry("alpha", ["read", "write"])] }, async (host) => {
      const agent = host.makeAgent("hints");
      const status = await host.command("", agent);
      assert.ok(status.text.includes("切换：/mcp-scene read 或 /mcp-scene write。"), status.text);
      assert.ok(!status.text.includes("/mcp-scene browse"));
      const denied = await rejects(host.call("mcp_call", { name: "alpha", tool: "write", args: {} }, agent), /not allowed in the current MCP scene/);
      assert.ok(denied.includes("/mcp-scene read") && denied.includes("/mcp-scene write"), denied);
      assert.ok(!denied.includes("/mcp-scene browse"));
      assert.equal(host.state.commands.get("mcp-scene").description, "查看或切换当前对话的 MCP 工具场景：/mcp-scene [read|write]");
    });
  });

  assert.equal(failed.length, 0, `${failed.length} scene policy checks failed`);
  console.log(`SCENE_POLICY_SMOKE_OK ${passed.length} checks`);
} catch (error) {
  for (const failure of failed) console.error(`\n[${failure.name}]\n${failure.error?.stack ?? failure.error}`);
  throw error;
} finally {
  // Keep artifacts on failure for inspection; clean on success.
  if (failed.length === 0) rmSync(tmp, { recursive: true, force: true });
}
