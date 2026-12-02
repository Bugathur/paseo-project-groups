const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { create, act } = require("react-test-renderer");
global.IS_REACT_ACT_ENVIRONMENT = true;

test("refresh targets only the selected host's OpenCode, shares pending state and permits retry after error", async () => {
  let settle;
  const calls = [], errors = [];
  const mocks = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { Pressable: "Pressable", View: "View", Image: "Image" },
    "./workspace-tooltip": { useWorkspacePathHover: () => ({ onHoverOut() {}, onHoverIn() {} }) },
    "@getpaseo/plugin/client": {
      useHosts: () => [{ serverId: "remote", status: "online" }],
      getPaseoClient: id => ({ providers: { refresh: options => {
        calls.push({ id, options });
        return new Promise((resolve, reject) => { settle = { resolve, reject }; });
      } } }),
    },
    "@getpaseo/plugin/client/ui": { Icon: "Icon", useToast: () => ({ error: message => errors.push(message) }) },
    "./i18n": { useT: () => (key, values) => values?.reason ?? key },
    "./look": { useLook: () => ({ showProviderRefresh: true, icon: 13 }) },
    "./running-spinner": { RunningSpinner: "Spinner" },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("client/provider-refresh.tsx", "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, Error, require: name => { assert.ok(mocks[name], name); return mocks[name]; } });
  let root;
  await act(async () => { root = create(React.createElement(React.Fragment, null,
    ...["remote", "remote", "offline"].map((hostId, key) => React.createElement(exports.ProviderRefreshButton, { hostId, key, color: "red" })))); });
  const buttons = () => root.root.findAllByType("Pressable");
  assert.equal(buttons()[2].props.disabled, true);
  let stopped = 0;
  await act(async () => {
    buttons()[0].props.onPress({ stopPropagation: () => stopped++ });
    buttons()[1].props.onPress({ stopPropagation: () => stopped++ });
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, "remote");
  assert.equal(JSON.stringify(calls[0].options), '{"providers":["opencode"]}');
  assert.equal(stopped, 2);
  assert.ok(buttons().every(button => button.props.disabled));
  await act(async () => { settle.reject(new Error("Disconnected")); });
  assert.deepEqual(errors, ["Disconnected"]);
  assert.equal(buttons()[1].props.disabled, false);
  await act(async () => { buttons()[1].props.onPress({ stopPropagation() {} }); });
  assert.equal(calls.length, 2);
  await act(async () => { settle.resolve({ acknowledged: true }); });
  assert.equal(buttons()[0].props.disabled, false);
  await act(async () => root.unmount());
});
