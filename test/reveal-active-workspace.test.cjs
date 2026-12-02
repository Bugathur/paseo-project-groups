const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function harness(initial) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client/reveal-active-workspace.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: () => React });
  const reveals = [];
  let props = { workspaceKey: null, projectKey: undefined, projectKeys: [], ready: true, ...initial }, tree;
  function Hook() { exports.useRevealActiveWorkspace({ ...props, reveal: key => reveals.push(key) }); return null; }
  act(() => { tree = create(React.createElement(Hook)); });
  return { reveals,
    update(patch) { props = { ...props, ...patch }; act(() => tree.update(React.createElement(Hook))); },
    unmount() { act(() => tree.unmount()); },
  };
}

test("first-workspace arrival reveals its project without a click and later manual folding is respected", () => {
  const h = harness({ workspaceKey: "remote:new" });
  h.update({ projectKey: "remote:project", projectKeys: ["remote:project"] });
  assert.deepEqual(h.reveals, ["remote:project"]);
  h.update({ projectKeys: ["remote:project"] }); // Includes manual collapse and later title/status refreshes.
  assert.equal(h.reveals.length, 1);
  h.unmount();
});

test("native workspace navigation waits for the project snapshot and layout readiness", () => {
  const h = harness({ workspaceKey: "old:w", projectKey: "old:p", projectKeys: ["old:p"] });
  assert.equal(h.reveals.length, 0, "mounting the existing workspace preserves saved folds");
  h.update({ workspaceKey: "remote:new", projectKey: undefined, ready: false });
  h.update({ projectKey: "remote:p", projectKeys: ["old:p", "remote:p"] });
  assert.equal(h.reveals.length, 0);
  h.update({ ready: true });
  assert.deepEqual(h.reveals, ["remote:p"]);
  h.update({ workspaceKey: null, projectKey: undefined });
  h.update({ workspaceKey: "old:w", projectKey: "old:p" });
  assert.deepEqual(h.reveals, ["remote:p", "old:p"]);
  h.unmount();
});
