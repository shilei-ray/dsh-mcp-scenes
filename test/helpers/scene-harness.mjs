// Small in-process host harness for the scene policy and pagination smoke
// tests. It drives the real plugin through apply() with a mock DSH host, an
// isolated dataDir, and (optionally) a seeded registry snapshot. Tests that
// expect the plugin to actually start a server use the local fixtures in
// test/. Nothing here touches a real DSH profile.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { apply } from "../../lib/index.js";

export const TEST_SCENES = {
  defaultScene: "test-all",
  scenes: {
    "test-all": {
      label: "Tests: all tools",
      description: "Explicit permissive test scene",
      allow: ["*"],
      confirm: [],
      allowModelRegistration: true,
    },
  },
};

export function makeFixtureTools(names, extra = {}) {
  return names.map((name) => ({
    name,
    description: `Local fixture for ${name}`,
    inputSchema: { type: "object", properties: {}, additionalProperties: true },
    ...extra,
  }));
}

export function makeSnapshotEntry(name, tools, overrides = {}) {
  const normalized = tools.map((tool) => (typeof tool === "string"
    ? { name: tool, description: `Local fixture for ${tool}`, inputSchema: { type: "object", properties: {}, additionalProperties: true } }
    : tool));
  return {
    id: name,
    name,
    tier: "on-demand",
    transport: "stdio",
    command: process.execPath,
    args: ["-e", "process.exit(1)"],
    env: {},
    cwd: process.cwd(),
    notes: "",
    tools: normalized,
    disabledTools: [],
    serverDescription: "",
    metaFetchedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export async function createSceneHost({
  dataDir,
  rawScenes,
  scenes = TEST_SCENES,
  entries = [],
  approvalEnabled = true,
  failRegister = undefined,
} = {}) {
  await mkdir(dataDir, { recursive: true });
  if (rawScenes !== undefined) {
    await writeFile(join(dataDir, "scenes.json"), rawScenes, "utf8");
  } else if (scenes !== undefined && scenes !== null) {
    await writeFile(join(dataDir, "scenes.json"), JSON.stringify(scenes), "utf8");
  }
  if (entries.length > 0) {
    await writeFile(join(dataDir, "registry.json"), JSON.stringify({ version: 1, entries }), "utf8");
  }

  const state = {
    approvalEnabled,
    approvalMode: "allowed-once",
    approvals: [],
    warnings: [],
    errors: [],
    effects: [],
    tools: new Map(),
    commands: new Map(),
    hook: undefined,
  };
  const approval = {
    async request(request) {
      state.approvals.push(request);
      return typeof state.approvalMode === "function" ? await state.approvalMode(request) : state.approvalMode;
    },
  };
  const logger = {
    info() {},
    debug() {},
    warn(...args) { state.warnings.push(args.map(String).join(" ")); },
    error(...args) { state.errors.push(args.map(String).join(" ")); },
  };
  const ctx = {
    logger,
    get(name) {
      if (name === "approval") return state.approvalEnabled ? approval : undefined;
      if (name === "commands") {
        return {
          register(def) {
            state.commands.set(def.name, def);
            return () => state.commands.delete(def.name);
          },
        };
      }
      return undefined;
    },
    tools: {
      register(def) {
        if (state.tools.has(def.name)) throw new Error(`duplicate host tool ${def.name}`);
        state.tools.set(def.name, def);
        return () => state.tools.delete(def.name);
      },
    },
    skills: {
      registerProvider() { return () => {}; },
    },
    effect(fn) {
      const disposer = fn();
      if (typeof disposer === "function") state.effects.push(disposer);
      return () => {};
    },
    on(event, fn) {
      if (event === "agent/pre-step") state.hook = fn;
      return () => {};
    },
  };

  await apply(ctx, {
    dataDir,
    profile: "__scene_test__",
    importNativeMcp: false,
    trialTimeoutMs: 5000,
    toolCallTimeoutMs: 5000,
  });

  const signal = new AbortController().signal;
  const agents = new Set();
  function makeAgent(id, options = {}) {
    const registered = new Map();
    const disposers = [];
    const events = [];
    const surfaceNodes = [];
    const agent = {
      id,
      registered,
      fail: options.failRegister ?? failRegister,
      session: {
        id,
        surface: { nodes: surfaceNodes },
        events,
        get seq() { return events.length; },
        eventAt(index) { return events[index]?.event; },
      },
      ctx: {
        tools: {
          register(def) {
            if (agent.fail !== undefined && agent.fail.match(def.name) && (agent.fail.remaining ?? Infinity) > 0) {
              agent.fail.remaining = (agent.fail.remaining ?? Infinity) - 1;
              throw new Error(`synthetic register failure for ${def.name}`);
            }
            if (registered.has(def.name)) throw new Error(`duplicate agent tool ${def.name}`);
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
    };
    agents.add(agent);
    return agent;
  }

  const execFor = (agent, callId = "scene-test") => ({ agent, callId, signal });
  async function call(name, args, agent, exec = undefined) {
    const tool = state.tools.get(name);
    if (tool === undefined) throw new Error(`host tool ${name} is not registered`);
    return await tool.execute(args, exec ?? (agent === undefined ? { signal } : execFor(agent)));
  }
  async function command(rawInput, agent) {
    const def = state.commands.get("mcp-scene");
    if (def === undefined) throw new Error("mcp-scene command is not registered");
    return await def.handler({ agent, rawInput });
  }
  async function preStep(agent) {
    if (state.hook === undefined) throw new Error("agent/pre-step hook is not registered");
    const decision = await state.hook({ agent, signal }, async () => ({ kind: "enter", messages: [] }));
    if (decision.kind === "enter") {
      for (const message of decision.messages) {
        const seq = agent.session.events.length + 1;
        agent.session.events.push({ event: { type: "user/message", seq, data: message } });
        agent.session.surface.nodes.push(seq);
      }
    }
    return decision;
  }
  async function dispose() {
    for (const effect of [...state.effects].reverse()) {
      try { await effect(); } catch {}
    }
    state.effects.length = 0;
    agents.clear();
  }
  return { state, ctx, makeAgent, execFor, call, command, preStep, dispose };
}
