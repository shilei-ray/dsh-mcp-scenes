// DSH 0.4 boot manifests identify a client module by its package name. The
// registration id and the returned Cordis plugin name must agree with it;
// otherwise the loader runs the bundle twice and the second registration
// throws "duplicate factory registration".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const source = readFileSync(new URL("../client/client.js", import.meta.url), "utf8");
let registration;
const browserWindow = {
  __ModuleLoader__: {
    load(value) {
      registration = value;
    },
  },
};
new Function("window", source)(browserWindow);
assert.ok(registration, "client bundle must register with __ModuleLoader__");
assert.equal(registration.id, pkg.name, "client module registration id must match the package name");

const React = { createElement() {}, useState() {}, useEffect() {}, useCallback() {} };
const plugin = registration.factory((id) => {
  assert.equal(id, "react", "client bundle may only require the host-provided react module");
  return React;
});
assert.equal(plugin.name, pkg.name, "client plugin name must match the package name");
assert.deepEqual(plugin.inject, ["slots"]);
assert.equal(typeof plugin.apply, "function");
console.log("CLIENT IDENTITY SMOKE PASSED");
