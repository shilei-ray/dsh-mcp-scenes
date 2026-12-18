// Profile auto-detection regression for bundle-installed hosts.
//
// DSH Desktop launches its host with the profile directory as a positional
// argument, not with `--profile <name>`. The plugin must reconcile that
// profile, not the schema fallback (`web`). This test drives the real apply()
// through a mock host and two isolated profile patches; it never touches the
// operator's real DSH_HOME.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = join(root, "..", "mcp-scenes-lab", "tmp", `scene-profile-smoke-${process.pid}`);
const dshHome = join(tmp, "dsh-home");
const profilesRoot = join(dshHome, "profiles");
const desktopDir = join(profilesRoot, "desktop");
const webDir = join(profilesRoot, "web");
const dataDir = join(tmp, "data");
const outsideDir = join(tmp, "outside", "desktop");

const desktopPatch = [
  "# desktop-native-sentinel — must be moved into the managed block",
  "- insert:",
  "    - id: mcp-desktop-native",
  "      name: '@deepseek-ai/dsh-mcp-client'",
  "      config:",
  "        serverName: desktop-native",
  "        transport: stdio",
  "        command: node",
  "        args: ['-e', '']",
  "      disabled: true",
  "",
].join("\n");
const webPatch = [
  "# web-sentinel — another profile must stay byte-for-byte untouched",
  "- insert:",
  "    - id: mcp-web-native",
  "      name: '@deepseek-ai/dsh-mcp-client'",
  "      config:",
  "        serverName: web-native",
  "        transport: stdio",
  "        command: node",
  "        args: ['-e', '']",
  "      disabled: true",
  "",
].join("\n");

rmSync(tmp, { recursive: true, force: true });
for (const dir of [dataDir, desktopDir, webDir, outsideDir]) mkdirSync(dir, { recursive: true });
writeFileSync(join(desktopDir, "cordis.patch.yml"), desktopPatch, "utf8");
writeFileSync(join(webDir, "cordis.patch.yml"), webPatch, "utf8");

// Shape of the running DSH Desktop host: the profile directory is argv[4],
// there is no --profile flag, and unrelated directory arguments surround it.
const electronArgv = [
  join(root, "DeepSeek Harness.exe"),
  "--expose-internals",
  join(root, "host", "index.js"),
  join(root, "app.asar", "dsh"),
  outsideDir,
  desktopDir + sep,
  join(root, "runtime"),
  join(root, "pnpm.mjs"),
  "--frame-receiver-path",
  join(root, "frame.node"),
];
const originalArgv = [...process.argv];
process.env.DSH_HOME = dshHome;
process.argv = [...electronArgv];

const { Config, apply, argvProfile, resolveProfile } = await import("../lib/index.js");
const failed = [];
let checks = 0;
function check(label, condition) {
  checks += 1;
  if (condition) {
    console.log(`ok - ${label}`);
  } else {
    failed.push(label);
    console.log(`FAIL - ${label}`);
  }
}

try {
  // 1. Schema default must be empty so a validated config does not pin "web".
  const parsed = Config({ dataDir, importNativeMcp: false });
  check("validated Config({}) leaves profile empty (auto)", parsed.profile === "");

  // 2. Explicit profile always wins: upstream tests and manual overrides rely
  //    on this even while the test runner's own argv is unrelated.
  check("explicit config wins over argv", resolveProfile({ profile: "__test__" }, electronArgv, dshHome) === "__test__");

  // 3. CLI --profile spellings.
  check("--profile <name> is detected", argvProfile(["node", "dsh", "--profile", "alpha"], dshHome) === "alpha");
  check("--profile=<name> is detected", argvProfile(["node", "dsh", "--profile=beta"], dshHome) === "beta");
  check("--profile flag wins over a profile-directory positional", argvProfile(["node", "dsh", "--profile=gamma", desktopDir], dshHome) === "gamma");
  check("missing --profile value does not swallow the next flag", argvProfile(["node", "dsh", "--profile", "--verbose"], dshHome) === undefined);

  // 4. DSH Desktop positional profile directory.
  check("Electron positional profile directory is detected", argvProfile(electronArgv, dshHome) === "desktop");
  check("resolveProfile auto-detects desktop with empty config", resolveProfile({ profile: "" }, electronArgv, dshHome) === "desktop");

  // 5. Only a direct child of <DSH_HOME>/profiles is a positional profile.
  const nested = join(desktopDir, "nested");
  check("nested directory is rejected", argvProfile(["exe", nested], dshHome) === undefined);
  const escaped = join(profilesRoot, "..", "outside", "desktop");
  check("traversal outside profiles root is rejected", argvProfile(["exe", escaped], dshHome) === undefined);
  check("plain positional name is not treated as a desktop path", argvProfile(["exe", "desktop"], dshHome) === undefined);
  check("no recognizable arguments falls back to web", resolveProfile({ profile: "" }, ["node", "script.mjs"], dshHome) === "web");
  check("undefined config profile falls back to web", resolveProfile({}, ["node", "script.mjs"], dshHome) === "web");

  // 6. End-to-end apply() with the schema-validated config the loader passes.
  const errors = [];
  const ctx = {
    tools: { register() { return () => {}; } },
    skills: { registerProvider() { return () => {}; } },
    on() { return () => {}; },
    effect(fn) { fn(); return () => {}; },
    get() { return undefined; },
    logger: { warn() {}, error(...args) { errors.push(args.map(String).join(" ")); }, info() {} },
  };
  const runtimeConfig = Config({ dataDir, importNativeMcp: true, trialTimeoutMs: 2000, toolCallTimeoutMs: 2000 });
  check("loader-style validated config keeps auto profile", runtimeConfig.profile === "");
  await apply(ctx, runtimeConfig);

  const actualDesktop = readFileSync(join(desktopDir, "cordis.patch.yml"), "utf8");
  const actualWeb = readFileSync(join(webDir, "cordis.patch.yml"), "utf8");
  check("desktop patch is reconciled (managed block added)", actualDesktop.includes("Managed MCP servers"));
  check("desktop native row was adopted", actualDesktop.includes("mcp-desktop-native") || readFileSync(join(dataDir, "registry.json"), "utf8").includes("mcp-desktop-native"));
  check("web patch stays byte-for-byte untouched", actualWeb === webPatch);
  check("desktop patch no longer equals its pre-boot fixture", actualDesktop !== desktopPatch);

  const registryText = readFileSync(join(dataDir, "registry.json"), "utf8");
  const registry = JSON.parse(registryText);
  check("registry adopted desktop-native, not web-native", registry.entries.some((entry) => entry.name === "desktop-native") && !registry.entries.some((entry) => entry.name === "web-native"));
  check("apply completed without errors", errors.length === 0);
} catch (error) {
  failed.push(`unexpected exception: ${error?.stack ?? error}`);
  console.log(`FAIL - unexpected exception: ${error?.stack ?? error}`);
} finally {
  // Restore the test runner's own argv and only remove our isolated tree.
  process.argv = originalArgv;
}

if (failed.length > 0) {
  console.error(`SCENE_PROFILE_SMOKE_FAILED ${failed.length} problem(s) out of ${checks} checks`);
  for (const item of failed) console.error(`- ${item}`);
  process.exitCode = 1;
} else {
  rmSync(tmp, { recursive: true, force: true });
  console.log(`SCENE_PROFILE_SMOKE_OK ${checks} checks`);
}
