const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const ts = require("typescript");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const theme = { colors: { foreground: "black", foregroundMuted: "gray", border: "gray" } };
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: `${kind}:${hostId}:${id}` });
const workspace = ref("workspace", "remote", "w1");
const project = ref("project", "remote", "p1");
const Modal = ({ children, ...props }) => React.createElement("Modal", props, children);
Modal.Content = ({ children }) => React.createElement("Content", null, children);
const t = (key, values) => values?.name ? `${key}:${values.name}` : key;
function load(file, host, browser = {}) {
  const modules = {
    react: React, "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable", Platform: { OS: host.platform ?? "web" } },
    "@getpaseo/plugin/client": host,
    "@getpaseo/plugin/client/ui": { Icon: "Icon", Modal, TextInput: "Input", useToast: () => ({ error: host.error ?? (() => {}), show() {} }) },
    "./i18n": { useT: () => t }, "./labels": {}, "../shared/rpc": {},
    "./editable-menu-modal": { EditableMenuModal: ({ children }) => React.createElement(Modal, null, children) },
    "./project-actions": {},
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, `../client/${file}`), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: name => {
    if (name === "./navigation-data") return host;
    if (["./model", "./group-tree", "./navigation", "./workspace-chat"].includes(name)) return load(`${name.slice(2)}.ts`, host, browser);
    assert.ok(name in modules, name); return modules[name];
  }, AbortController, setTimeout, clearTimeout, ...browser });
  return exports;
}
const button = (tree, label) => tree.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label });

test("project actions are short, group and parent choices search separately, and Back preserves context", () => {
  const groups = [{ id: "root", name: "Clients", projects: [project.key] }, { id: "child", name: "Navigator", parentId: "root", projects: [] }];
  const other = ref("project", "remote", "p2");
  const { ProjectMenuDialog } = load("dialogs.tsx", {
    useProject: (r, selector) => selector({ displayName: r.id === "p2" ? "Other project" : "My project", rootPath: "/root" }),
  });
  let back = 0, selected, tree;
  act(() => { tree = create(React.createElement(ProjectMenuDialog, {
    reference: project, groups, parents: {}, parentChoices: [other], theme,
    onChooseGroup: id => { selected = id; }, onBack: () => back++, onClose() {},
  })); });
  assert.equal(tree.root.findAllByProps({ accessibilityLabel: "Clients" }).length, 0);
  act(() => button(tree, "project.moveToGroup").props.onPress());
  assert.ok(button(tree, "Clients / Navigator"));
  act(() => tree.root.findByType("Input").props.onChangeText("navigator"));
  assert.equal(tree.root.findAllByProps({ accessibilityLabel: "Clients" }).length, 0);
  act(() => button(tree, "Clients / Navigator").props.onPress());
  assert.equal(selected, "child");
  act(() => button(tree, "common.back").props.onPress());
  act(() => button(tree, "project.parentSection").props.onPress());
  assert.ok(button(tree, "Other project"));
  act(() => tree.root.findByType("Input").props.onChangeText("missing"));
  assert.equal(tree.root.findAllByProps({ accessibilityLabel: "Other project" }).length, 0);
  act(() => button(tree, "common.back").props.onPress());
  act(() => button(tree, "common.back").props.onPress());
  assert.equal(back, 1);
  act(() => tree.unmount());
});

test("workspace menu exposes the owning project rather than a second unrelated menu", () => {
  let opened;
  const { WorkspaceMenuDialog } = load("dialogs.tsx", {
    useWorkspace: (_r, select) => select({ name: "main", project, directory: "/worktree", labels: [], status: "done" }),
    useProject: (_r, select) => select({ displayName: "My project" }),
    usePaseo: () => ({}), useRpc: () => () => {},
  });
  let tree;
  act(() => { tree = create(React.createElement(WorkspaceMenuDialog, {
    reference: workspace, theme, onClose() {}, onOpenProject: r => { opened = r; },
  })); });
  act(() => button(tree, "project.menuTitle:My project").props.onPress());
  assert.equal(opened, project);
  act(() => tree.unmount());
});

function nativeTabs() {
  const observers = new Set(), calls = [];
  const notify = () => { for (const observer of [...observers]) observer(); };
  const element = (id, children = [], visible = true) => ({
    attributes: { "data-testid": id }, children, visible,
    getAttribute(key) { return this.attributes[key] ?? null; },
    getClientRects() { return this.visible ? [1] : []; },
    querySelectorAll() { return this.children.flatMap(child => [child, ...child.querySelectorAll()]); },
    click() {},
  });
  const body = element("body");
  const trigger = element("workspace-new-tab-button");
  const deck = element(`workspace-deck-entry-${workspace.hostId}:${workspace.id}`, [trigger]);
  body.children.push(deck);
  let active = true;
  trigger.click = () => {
    if (trigger.attributes["aria-expanded"] === "true") {
      trigger.attributes["aria-expanded"] = "false";
      body.children = body.children.filter(child => child === deck);
      calls.push("close"); notify(); return;
    }
    calls.push("+");
    trigger.attributes["aria-expanded"] = "true";
    queueMicrotask(() => {
      const agent = element("workspace-new-tab-menu-agent", [], false);
      agent.click = () => {
        calls.push("agent");
        trigger.attributes["aria-expanded"] = "false";
        body.children = body.children.filter(child => child === deck);
        notify();
      };
      body.children.push(agent); notify();
    });
  };
  const browser = {
    document: { body },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    },
    history: { pushState() { assert.fail("must not change browser history"); } },
    dispatchEvent() { assert.fail("must not dispatch popstate or synthetic keyboard events"); },
  };
  return { browser, calls, body, deck, trigger, observers, notify, element,
    isActive: () => active,
    setActive(value) { active = value; deck.visible = value; notify(); },
  };
}

test("chat shortcut invokes native + → Agent without router events, dismissing the sidebar or agent/model APIs", async () => {
  const tabs = nativeTabs();
  const { NewChatButton } = load("new-chat.tsx", {}, tabs.browser);
  let tree;
  act(() => { tree = create(React.createElement(NewChatButton, {
    reference: workspace, name: "main", size: 13, onHoverIn() {},
    view: { theme, active: { workspace }, navigation: { openWorkspace() { assert.fail("already active"); } },
      dismiss() { assert.fail("must not dismiss sidebar"); } },
  })); });
  assert.equal(tree.root.findAllByType("Modal").length, 0);
  await act(async () => {
    const press = button(tree, "workspace.newChat:main").props.onPress;
    await Promise.all([press(), press()]);
  });
  assert.deepEqual(tabs.calls, ["+", "agent"]);
  await act(async () => button(tree, "workspace.newChat:main").props.onPress());
  assert.deepEqual(tabs.calls, ["+", "agent", "+", "agent"]);
  assert.equal(tabs.observers.size, 0);
  act(() => tree.unmount());
});

test("another workspace uses SDK navigation and waits for that host's visible deck before launching", async () => {
  const tabs = nativeTabs(); tabs.setActive(false);
  const wrong = tabs.element("workspace-deck-entry-other:w1", [tabs.element("workspace-new-tab-button")]);
  wrong.children[0].click = () => assert.fail("wrong host/workspace");
  tabs.body.children.unshift(wrong);
  // An old portal must not be selected while the new native menu mounts.
  const stale = tabs.element("workspace-new-tab-menu-agent");
  stale.click = () => assert.fail("stale menu");
  tabs.body.children.push(stale);
  const { openWorkspaceChat } = load("workspace-chat.ts", {}, tabs.browser);
  const opened = [];
  const launch = openWorkspaceChat({ reference: workspace, navigation: { openWorkspace: r => opened.push(r) },
    isActive: tabs.isActive, signal: new AbortController().signal });
  assert.equal(opened[0], workspace);
  assert.deepEqual(tabs.calls, []);
  tabs.setActive(true);
  await launch;
  assert.deepEqual(tabs.calls, ["+", "agent"]);
  assert.equal(tabs.observers.size, 0);
});

test("cancelled or superseded launches release observers and never create a chat later", async () => {
  const tabs = nativeTabs(); tabs.setActive(false);
  const { openWorkspaceChat } = load("workspace-chat.ts", {}, tabs.browser);
  const controller = new AbortController();
  const input = { reference: workspace, navigation: { openWorkspace() {} }, isActive: tabs.isActive, signal: controller.signal };
  const first = openWorkspaceChat(input);
  const second = openWorkspaceChat(input);
  await first;
  controller.abort(); await second;
  tabs.setActive(true);
  assert.deepEqual(tabs.calls, []);
  assert.equal(tabs.observers.size, 0);
});

test("switching away during menu opening cancels selection and closes only the menu opened by the shortcut", async () => {
  const tabs = nativeTabs();
  const click = tabs.trigger.click;
  tabs.trigger.click = () => {
    click();
    if (tabs.trigger.getAttribute("aria-expanded") === "true") tabs.setActive(false);
  };
  const { openWorkspaceChat } = load("workspace-chat.ts", {}, tabs.browser);
  await assert.rejects(openWorkspaceChat({ reference: workspace, navigation: {},
    isActive: tabs.isActive, signal: new AbortController().signal }), /active workspace changed/);
  assert.deepEqual(tabs.calls, ["+", "close"]);
  assert.equal(tabs.observers.size, 0);
});

test("missing native action times out, releases its observer and does not fall back to URL navigation", async () => {
  const tabs = nativeTabs(); tabs.deck.children = [];
  let expire, cleared = false;
  const { openWorkspaceChat } = load("workspace-chat.ts", {}, { ...tabs.browser,
    setTimeout: fn => { expire = fn; return 1; }, clearTimeout: () => { cleared = true; },
  });
  const launch = openWorkspaceChat({ reference: workspace, navigation: {},
    isActive: tabs.isActive, signal: new AbortController().signal });
  expire();
  await assert.rejects(launch, /action is unavailable/);
  assert.equal(tabs.observers.size, 0);
  assert.equal(cleared, true);
  assert.deepEqual(tabs.calls, []);
});

test("native clients do not offer an unsupported shortcut or fall back to direct creation", () => {
  for (const platform of ["ios", "android"]) {
    const { NewChatButton } = load("new-chat.tsx", { platform });
    let tree;
    act(() => { tree = create(React.createElement(NewChatButton, { reference: workspace, name: "main", view: { theme } })); });
    assert.equal(tree.toJSON(), null);
    act(() => tree.unmount());
  }
});
