// Explicit permissive scene fixture for upstream tests that predate MCP scene
// policies. Those tests register servers with names like demo/bridge and expect
// every discovered tool to be visible. Writing this file before apply() keeps
// them on the upstream all-tools semantics without changing any assertion or
// touching the built-in browse/debug/advanced defaults.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const ALL_TOOLS_SCENE = {
  defaultScene: "test-all",
  scenes: {
    "test-all": {
      label: "Tests: all tools",
      description: "Upstream baseline fixture",
      allow: ["*"],
      confirm: [],
      allowModelRegistration: true,
    },
  },
};

export async function writeScenes(dataDir, setup) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "scenes.json"), JSON.stringify(setup), "utf8");
}

export async function writePermissiveScenes(dataDir) {
  await writeScenes(dataDir, ALL_TOOLS_SCENE);
}
