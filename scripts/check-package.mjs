#!/usr/bin/env node
// Static release/package sanity checks. Runs without npm and without network.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

assert.equal(pkg.name, "dsh-mcp-scenes");
assert.equal(pkg.type, "module");
assert.equal(pkg.license, "MIT");
assert.ok(pkg.version && pkg.description && pkg.repository?.url && pkg.homepage && pkg.bugs?.url);
assert.ok(!/experimental/i.test(pkg.description), "package description must not call the plugin Experimental");
assert.ok(pkg.engines?.node, "package.json must declare engines.node");
assert.ok(pkg.scripts?.test && pkg.scripts?.["test:package"], "package.json must expose test scripts");
assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0, "package.json files whitelist is required");

function listFiles(dir, prefix = "") {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(join(dir, entry.name), relativePath));
    else out.push(relativePath);
  }
  return out;
}

const listed = new Set();
for (const file of pkg.files) {
  assert.ok(!file.includes("\\") && !file.startsWith("/") && !file.split("/").includes(".."), `files entry must be a clean relative path: ${file}`);
  const full = join(root, ...file.split("/"));
  assert.ok(existsSync(full), `files entry is missing: ${file}`);
  if (statSync(full).isDirectory()) {
    for (const nested of listFiles(full, file)) listed.add(nested);
  } else {
    listed.add(file);
  }
}
// npm always includes the manifest itself, so exports["./package.json"] is valid
// even though "package.json" must not appear in its own files whitelist.
listed.add("package.json");

for (const forbidden of ["test/", "tools/", "scripts/", ".github/", "node_modules/"]) {
  for (const file of listed) {
    assert.ok(!file.startsWith(forbidden), `development path must not be published: ${file}`);
  }
}
assert.ok(readFileSync(join(root, ".npmignore"), "utf8").includes("tools/"), ".npmignore must keep the one-off repair tool out of the npm package");

// Every shipped runtime module must be in files. This catches the class of
// release bug where a new lib/*.js is imported but omitted from npm.
const runtimeModules = [
  ...readdirSync(join(root, "lib")).filter((name) => name.endsWith(".js")).map((name) => `lib/${name}`),
  "client/client.js",
];
for (const file of runtimeModules) {
  assert.ok(listed.has(file), `runtime module missing from package.json files: ${file}`);
}

for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
  assert.ok(typeof target === "string" && target.startsWith("./"), `exports[${subpath}] must point inside the package`);
  assert.ok(existsSync(join(root, ...target.slice(2).split("/"))), `exports[${subpath}] target is missing: ${target}`);
  if (target.endsWith(".js") || target.endsWith(".json")) {
    assert.ok(listed.has(target.slice(2)), `exports[${subpath}] target is not covered by files: ${target}`);
  }
}

assert.ok(listed.has("cordis.patch.yml"), "bundle patch must be published");
assert.ok(listed.has("LICENSE"), "LICENSE must be published");
assert.ok(listed.has("README.scenes.md"), "scene user guide must be published");
assert.ok(listed.has("SECURITY.md") || listed.has("docs/SECURITY.md"), "security policy must be published");

const normalized = [...listed].map((file) => file.split(sep).join("/")).sort();
console.log(`PACKAGE_CHECK_OK ${normalized.length} files whitelisted (${relative(root, join(root, "package.json"))})`);
