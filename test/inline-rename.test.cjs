const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const theme = { colors: { foreground: "black", foregroundMuted: "gray", border: "gray", statusDanger: "red" } };
const t = (key, values) => values?.name ? `${key}:${values.name}` : key;
const Modal = ({ icon, children, ...props }) => React.createElement("HostModal", props, icon, children);
Modal.Content = ({ children }) => React.createElement("Content", null, children);
function loader(overrides = {}) {
  const cache = new Map();
  const modules = {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable", Platform: { OS: "web" } },
    "@getpaseo/plugin/client": {},
    "@getpaseo/plugin/client/ui": { Icon: "Icon", Modal, TextInput: "Input", useToast: () => ({ error() {}, show() {} }) },
    "./i18n": { useT: () => t }, "./labels": {}, "../shared/rpc": {}, ...overrides,
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client", file), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText, { exports, require: name => {
      if (name === "./navigation-data") return modules["@getpaseo/plugin/client"];
      if (name in modules) return modules[name];
      assert.ok(name.startsWith("./"), name);
      return load(`${name.slice(2)}${name === "./editable-menu-modal" ? ".tsx" : ".ts"}`);
    } });
    return exports;
  }
  return load;
}
const button = (tree, label) => tree.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });
const input = tree => tree.root.findByType("Input");

function mountHeader(rename = async value => value ?? "Automatic") {
  const { EditableMenuModal } = loader()("editable-menu-modal.tsx");
  let closed = 0, tree;
  const listeners = new Map(), saved = [];
  let props = { name: "Original", title: "Workspace: Original", nameLabel: "Name", renameLabel: "Edit name", theme,
    onRename: async value => { saved.push(value); return rename(value); }, onClose: () => closed++,
    children: React.createElement("MenuAction", { id: "preserved" }),
  };
  act(() => { tree = create(React.createElement(EditableMenuModal, props), {
    createNodeMock: element => element.props.accessibilityRole === "header" ? {
      addEventListener: (type, callback) => listeners.set(type, callback),
      removeEventListener: (type, callback) => { if (listeners.get(type) === callback) listeners.delete(type); },
    } : null,
  }); });
  return { tree, saved, listeners, closed: () => closed,
    update(changes) { props = { ...props, ...changes }; act(() => tree.update(React.createElement(EditableMenuModal, props))); },
  };
}

test("pencil edits the actual menu header; native IME draft survives rerenders and Enter saves without closing", async () => {
  const h = mountHeader();
  act(() => button(h.tree, "Edit name").props.onPress());
  assert.equal(input(h.tree).props.autoFocus, true);
  assert.equal(input(h.tree).props.selectTextOnFocus, true);
  assert.equal(input(h.tree).props.value, undefined);
  act(() => input(h.tree).props.onChangeText("新项目名称"));
  h.update({ title: "Workspace: Original" });
  assert.equal(input(h.tree).props.defaultValue, "Original");
  assert.equal(input(h.tree).props.onBlur, undefined, "blur must not commit a draft");
  await act(async () => input(h.tree).props.onSubmitEditing());
  assert.deepEqual(h.saved, ["新项目名称"]);
  assert.equal(h.tree.root.findByProps({ accessibilityRole: "header" }).props.accessibilityLabel, "Workspace: 新项目名称");
  assert.equal(h.tree.root.findAllByType("Input").length, 0);
  assert.equal(h.tree.root.findAllByType("MenuAction").length, 1);
  assert.equal(h.closed(), 0);
  act(() => h.tree.unmount());
});

test("real double-click edits the title; Escape cancels the draft and keeps the menu open", () => {
  const h = mountHeader();
  const titleStyle = h.tree.root.findByProps({ accessibilityRole: "header" }).props.style;
  assert.equal(titleStyle.flex, undefined, "short titles must not push the pencil to the far edge");
  assert.equal(titleStyle.flexShrink, 1, "long titles still leave space for the adjacent pencil");
  assert.ok(h.listeners.has("dblclick"));
  act(() => h.listeners.get("dblclick")());
  assert.equal(h.listeners.has("dblclick"), false);
  act(() => input(h.tree).props.onChangeText("Discard"));
  let stopped = false;
  act(() => input(h.tree).props.onKeyPress({ nativeEvent: { key: "Escape" }, stopPropagation: () => { stopped = true; } }));
  assert.equal(stopped, true);
  assert.deepEqual(h.saved, []);
  assert.equal(h.closed(), 0);
  act(() => button(h.tree, "Edit name").props.onPress());
  assert.equal(input(h.tree).props.defaultValue, "Original");
  act(() => h.tree.root.findByType("HostModal").props.onOpenChange(false));
  assert.equal(h.closed(), 0, "host Escape dismisses the editor first");
  act(() => h.tree.root.findByType("HostModal").props.onOpenChange(false));
  assert.equal(h.closed(), 1);
  act(() => h.tree.unmount());
  assert.equal(h.listeners.size, 0);
});

test("unchanged automatic titles send no rename; empty text resets the custom title", async () => {
  const h = mountHeader();
  act(() => button(h.tree, "Edit name").props.onPress());
  await act(async () => button(h.tree, "common.save").props.onPress());
  assert.deepEqual(h.saved, []);
  act(() => button(h.tree, "Edit name").props.onPress());
  act(() => input(h.tree).props.onChangeText("  "));
  await act(async () => button(h.tree, "common.save").props.onPress());
  assert.deepEqual(h.saved, [null]);
  assert.equal(h.tree.root.findByProps({ accessibilityRole: "header" }).props.accessibilityLabel, "Workspace: Automatic");
  act(() => h.tree.unmount());
});

test("rename errors retain the committed native draft for retry and pending saves cannot duplicate", async () => {
  let attempt = 0, complete;
  const h = mountHeader(value => {
    if (++attempt === 1) throw new Error("offline");
    return new Promise(resolve => { complete = () => resolve(value); });
  });
  act(() => button(h.tree, "Edit name").props.onPress());
  act(() => input(h.tree).props.onChangeText("Retry me"));
  await act(async () => button(h.tree, "common.save").props.onPress());
  assert.equal(h.tree.root.findAllByProps({ accessibilityRole: "alert" }).length, 1);
  assert.equal(input(h.tree).props.editable, true);
  let saving;
  act(() => { const save = button(h.tree, "common.save").props.onPress; saving = save(); save(); });
  assert.deepEqual(h.saved, ["Retry me", "Retry me"]);
  assert.equal(input(h.tree).props.editable, false);
  await act(async () => { complete(); await saving; });
  assert.equal(h.tree.root.findAllByType("Input").length, 0);
  assert.equal(h.closed(), 0);
  act(() => h.tree.unmount());
});

test("workspace header saves through its own ref and the alternative Rename dialog remains available", async () => {
  const reference = { hostId: "remote", id: "w", key: "remote:w", kind: "workspace" };
  const project = { hostId: "remote", id: "p", key: "remote:p", kind: "project" };
  const calls = [];
  const { WorkspaceMenuDialog } = loader({
    "@getpaseo/plugin/client": {
      useWorkspace: (_ref, select) => select({ title: null, name: "main", project, directory: "/project", labels: [], status: "done" }),
      useProject: (_ref, select) => select({ displayName: "Project" }),
      useRpc: () => () => {},
      usePaseo: () => ({ workspaces: { ref: ref => { assert.equal(ref, reference); return { setTitle: async title => calls.push(title) }; } } }),
    },
  })("dialogs.tsx");
  let tree;
  act(() => { tree = create(React.createElement(WorkspaceMenuDialog, { reference, theme, onClose() {}, onOpenProject() {} })); });
  act(() => button(tree, "workspace.renameTitle").props.onPress());
  act(() => input(tree).props.onChangeText("New title"));
  await act(async () => button(tree, "common.save").props.onPress());
  assert.deepEqual(calls, ["New title"]);
  act(() => button(tree, "workspace.rename").props.onPress());
  assert.equal(input(tree).props.accessibilityLabel, "workspace.nameLabel");
  act(() => tree.unmount());
});

test("project header delegates to the host router and preserves Project settings", async () => {
  const reference = { hostId: "remote", id: "p", key: "remote:p", kind: "project" };
  const calls = [];
  const { ProjectMenuDialog } = loader({
    "@getpaseo/plugin/client": { useProject: (_ref, select) => select({ displayName: "Project", rootPath: "/project" }) },
    "./project-actions": { getProjectActionRouter: () => ({ rename: async (ref, name) => {
      calls.push([ref, name]); return { customName: name };
    } }) },
  })("dialogs.tsx");
  let tree;
  act(() => { tree = create(React.createElement(ProjectMenuDialog, { reference, theme, groups: [], parents: {}, parentChoices: [],
    onClose() {}, onOpenSettings() {},
  })); });
  act(() => button(tree, "project.rename").props.onPress());
  act(() => input(tree).props.onChangeText("Renamed project"));
  await act(async () => button(tree, "common.save").props.onPress());
  assert.equal(calls[0][0], reference);
  assert.equal(calls[0][1], "Renamed project");
  assert.ok(button(tree, "project.openSettings"));
  act(() => tree.unmount());
});
