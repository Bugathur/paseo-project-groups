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

for (const kind of ["HostSection", "UngroupedHeader"]) {
  test(`${kind}: refresh is separate from folding and stays visible while hovering the button`, async t => {
    const { createLoader, theme } = require("./helpers/plugin.cjs");
    let finish, toggles = 0;
    const calls = [];
    const load = createLoader({
      "react-native": { Platform: { OS: "web" } },
      "@getpaseo/plugin/client": {
        useHosts: () => [{ serverId: "remote", status: "online" }],
        getPaseoClient: hostId => ({ providers: { refresh: options => {
          calls.push({ hostId, options });
          return new Promise(resolve => { finish = resolve; });
        } } }),
      },
    });
    const Header = load("client/rows.tsx")[kind];
    const { DragProvider } = load("client/drag.tsx");
    const { LookContext, lookFrom, DEFAULT_APPEARANCE } = load("client/look.tsx");
    const props = {
      groupId: "group", hostId: "remote", title: "Remote", hostLabel: "Remote", projects: [], count: 0,
      collapsed: false, onToggle: () => { toggles++; },
      view: { theme, layout: { compact: false, platform: "web" }, active: {} },
    };
    let renderer;
    await act(async () => { renderer = create(React.createElement(LookContext.Provider,
      { value: lookFrom({ ...DEFAULT_APPEARANCE, showProviderRefresh: true }) },
      React.createElement(DragProvider, { value: { register() {}, recentlyDropped: () => false } },
        React.createElement(Header, props)))); });
    t.after(() => act(() => renderer.unmount()));
    const refresh = () => renderer.root.findAllByType("Pressable").find(node =>
      node.props.accessibilityLabel === "Перезапустить провайдер OpenCode");
    const row = () => renderer.root.findAllByType("View").find(node => node.props.onPointerEnter);
    assert.equal(refresh().props.style.opacity, 0);
    for (let ancestor = refresh().parent; ancestor; ancestor = ancestor.parent) {
      assert.equal(ancestor.type === "Pressable" && typeof ancestor.props.onPress === "function", false,
        "refresh must not be nested in the folding button");
    }
    await act(async () => row().props.onPointerEnter());
    assert.equal(refresh().props.style.opacity, 1);
    await act(async () => { refresh().props.onHoverIn(); refresh().props.onHoverOut(); refresh().props.onHoverIn(); });
    assert.equal(refresh().props.pointerEvents, "auto");
    assert.equal(refresh().props.style.opacity, 1, "moving onto the icon must not reset row hover");
    await act(async () => refresh().props.onPress({ stopPropagation() {} }));
    assert.equal(toggles, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].hostId, "remote");
    assert.equal(JSON.stringify(calls[0].options), '{"providers":["opencode"]}');
    assert.equal(refresh().props.disabled, true);
    await act(async () => { finish({ acknowledged: true }); });
    assert.equal(refresh().props.disabled, false);
    await act(async () => row().props.onPointerLeave());
    assert.equal(refresh().props.style.opacity, 0);
    const fold = renderer.root.findAllByType("Pressable").find(node => node !== refresh());
    await act(async () => fold.props.onPress());
    assert.equal(toggles, 1);
  });
}
