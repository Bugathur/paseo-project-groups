const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function mount(workspaces = [], collapsed = false) {
  const project = { kind: "project", hostId: "remote", id: "p", key: "remote:p" };
  const opened = [];
  const modules = {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "@getpaseo/plugin/client": {
      useProject: (_ref, select) => select({ displayName: "Project" }),
      useWorkspaces: query => query.groupBy ? [] : workspaces.filter(query.where).map(item => item.ref),
    },
    "@getpaseo/plugin/client/ui": { Icon: "Icon" },
    "./i18n": { useT: () => key => key },
    "./look": { useLook: () => ({ compactProjects: true, showBackground: false, showPinned: true, showFoldedStatus: false, icon: 13 }) },
    "./drag": { useDrag: () => ({ recentlyDropped: () => false }), useDragSlot: () => null, useDragHandle: () => ({}) },
    "./decor": { useDecorations: () => ({ get: () => ({ color: null, icon: null }) }) },
    "./model": { mostUrgent: () => "done", compareWorkspaceTimes: () => () => 0 },
    "./project-icon": { ProjectIcon: "ProjectIcon" }, "./running-spinner": {}, "./web": { sidebarNavProps: () => ({}) },
    "./labels": {}, "./chat-title": {}, "./workspace-tooltip": {}, "./new-chat": {},
    "./provider-refresh": { ProviderRefreshButton: () => null },
  };
  const exports = {};
  modules["./navigation-data"] = modules["@getpaseo/plugin/client"];
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client/rows.tsx"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: name => { assert.ok(name in modules, name); return modules[name]; } });
  let tree;
  act(() => { tree = create(React.createElement(exports.ProjectBlock, {
    reference: project, groupId: "g", nested: false, subProjects: [], collapsed, dragging: false,
    view: { theme: { colors: {} }, layout: { compact: true, platform: "web" }, active: { workspace: null },
      navigation: { openProject: ref => opened.push(ref) } },
    onMenu() {}, onToggle() { assert.fail("must not toggle project"); }, renderWorkspace: () => React.createElement("WorkspaceRow"),
  })); });
  return { tree, opened, project };
}
const chats = tree => tree.root.findAllByProps({ accessibilityRole: "button", accessibilityLabel: "project.newChat" });
const workspace = overrides => ({ ref: { key: "remote:w" }, project: { key: "remote:p" }, background: false, pinnedAt: null, archivingAt: null, ...overrides });

test("new empty projects expose a chat button that opens the native workspace+agent form on the right host", () => {
  const h = mount();
  assert.equal(chats(h.tree).length, 1);
  act(() => chats(h.tree)[0].props.onPress());
  assert.equal(h.opened[0], h.project);
  assert.equal(h.tree.root.findAllByProps({ accessibilityRole: "button", accessibilityLabel: "project.newWorkspace" }).length, 1, "old plus remains");
  act(() => h.tree.unmount());
});

test("collapsed, pinned and hidden background workspaces do not make a project empty", () => {
  for (const [workspaces, collapsed] of [[ [workspace({})], true ], [ [workspace({ background: true })], false ], [ [workspace({ pinnedAt: "now" })], false ]]) {
    const h = mount(workspaces, collapsed);
    assert.equal(chats(h.tree).length, 0);
    act(() => h.tree.unmount());
  }
});

test("archived workspaces and another host's project do not hide the empty-project action", () => {
  const h = mount([workspace({ archivingAt: "now" }), workspace({ project: { key: "other:p" } })]);
  assert.equal(chats(h.tree).length, 1);
  act(() => h.tree.unmount());
});
