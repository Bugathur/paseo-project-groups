const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");
const React = require("react");
const { act, create } = require("react-test-renderer");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function load(file, modules = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, URLSearchParams, setTimeout, clearTimeout, ...globals,
    require: name => { assert.ok(name in modules, name); return modules[name]; },
  });
  return exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

function setup({ overflow = false, autoOpen = true } = {}) {
  const observers = new Set(), timers = new Map(), clicks = [];
  let time = 0, timerId = 0;
  const notify = () => { for (const callback of [...observers]) callback(); };
  const element = (id, children = []) => ({
    attributes: { "data-testid": id }, children,
    getAttribute(key) { return this.attributes[key] ?? null; },
    getClientRects() { return [1]; },
    querySelectorAll() { return this.children.flatMap(child => [child, ...child.querySelectorAll()]); },
    click() {},
  });
  const body = element("body");
  const modal = element("add-project-flow");
  const add = element("sidebar-add-project");
  add.click = () => { clicks.push("add"); if (autoOpen) body.children.push(modal); notify(); };
  const more = element("sidebar-footer-overflow");
  more.click = () => {
    clicks.push("overflow");
    const expanded = more.attributes["aria-expanded"] !== "true";
    more.attributes["aria-expanded"] = String(expanded);
    body.children = body.children.filter(child => child !== add);
    if (expanded) body.children.push(add);
    notify();
  };
  body.children.push(overflow ? more : add);
  const browser = {
    document: { body }, location: { pathname: "/h/host/workspace/ws", search: "" },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this.callback); }
      disconnect() { observers.delete(this.callback); }
    },
  };
  const globals = {
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, at: time + delay }); return timerId; },
    clearTimeout: id => timers.delete(id),
  };
  const { createAddProjectFlow, addedProjectRoute } = load("add-project-flow.ts", {}, globals);
  const flow = createAddProjectFlow(() => browser);
  return { flow, addedProjectRoute, browser, observers, timers, clicks, modal, body, element, notify,
    submit() { modal.children.push(element("add-project-flow-progress")); notify(); },
    close() { body.children = body.children.filter(child => child !== modal); notify(); },
    route(hostId, projectId) {
      browser.location.pathname = "/new";
      browser.location.search = `?serverId=${encodeURIComponent(hostId)}&projectId=${encodeURIComponent(projectId)}`;
      notify();
    },
    advance(ms) {
      time += ms;
      for (const [id, timer] of [...timers]) if (timer.at <= time && timers.delete(id)) timer.callback();
    },
  };
}

test("group action opens native Add project and retains only its exact host-qualified result", () => {
  const h = setup();
  h.flow.start("nested");
  assert.deepEqual(h.clicks, ["add"]);
  assert.equal(h.flow.getSnapshot().phase, "choosing");
  h.flow.start("wrong-group");
  assert.equal(h.flow.getSnapshot().groupId, "nested");
  h.submit();
  h.close(); // Native onClose precedes router.push.
  h.route("host / 你好", "project/with spaces");
  const result = h.flow.getSnapshot();
  assert.equal(result.phase, "result");
  assert.equal(result.groupId, "nested");
  assert.deepEqual(plain(result.result), { hostId: "host / 你好", projectId: "project/with spaces" });
  assert.equal(h.observers.size, 0);
  assert.equal(h.timers.size, 0);
  // Result survives having no sidebar subscriber until it can save the placement.
  h.flow.consume(result.id + 1);
  assert.equal(h.flow.getSnapshot(), result);
  h.flow.consume(result.id);
  assert.equal(h.flow.getSnapshot(), null);
});

test("narrow sidebar invokes the native overflow item and does not replace the chosen method UI", () => {
  const h = setup({ overflow: true });
  h.flow.start("group");
  assert.deepEqual(h.clicks, ["overflow", "add"]);
  assert.equal(h.flow.getSnapshot().phase, "choosing");
  h.flow.dispose();
  assert.equal(h.observers.size, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.flow.getSnapshot(), null);
});

test("cancellation cannot claim the next unrelated project and native errors leave the flow open", () => {
  const h = setup();
  h.flow.start("group");
  h.modal.children.push(h.element("add-project-flow-error")); h.notify();
  h.advance(20000);
  assert.equal(h.flow.getSnapshot().phase, "choosing");
  h.close(); h.advance(100);
  assert.equal(h.flow.getSnapshot(), null);
  h.route("other", "unrelated");
  assert.equal(h.flow.getSnapshot(), null);
  assert.equal(h.observers.size, 0);
});

test("cancelling from an existing /new screen does not move that screen's previous project", () => {
  const h = setup(); h.route("host", "old-project");
  h.flow.start("group"); h.close(); h.advance(100);
  assert.equal(h.flow.getSnapshot(), null);
});

test("adding an already registered project from the same route still completes after actual submission", () => {
  const h = setup(); h.route("host", "existing");
  h.flow.start("group"); h.submit(); h.close(); h.advance(100);
  assert.deepEqual(plain(h.flow.getSnapshot().result), { hostId: "host", projectId: "existing" });
});

test("missing native action times out and plugin disposal cancels late results", () => {
  const h = setup({ autoOpen: false });
  h.flow.start("group"); h.advance(8000);
  assert.equal(h.flow.getSnapshot().phase, "error");
  assert.equal(h.observers.size, 0);
  h.flow.dispose(); h.body.children.push(h.modal); h.route("host", "late");
  assert.equal(h.flow.getSnapshot(), null);
  const other = setup();
  other.body.children.push(other.modal);
  other.flow.start("group");
  assert.equal(other.flow.getSnapshot(), null, "a flow opened elsewhere is not adopted");
  assert.deepEqual(other.clicks, []);
});

function placementHook(h) {
  const errors = [], saved = [], revealed = [];
  const { useGroupProjectCreation } = load("group-project-creation.ts", {
    react: React,
    "@getpaseo/plugin/client/ui": { useToast: () => ({ error: message => errors.push(message) }) },
    "./add-project-flow": { addProjectFlow: h.flow },
    "./group-tree": load("group-tree.ts"), "./model": load("model.ts"),
    "./i18n": { useT: () => key => key },
  });
  const groups = [{ id: "parent", name: "Parent", projects: [] }, { id: "group", name: "Group", parentId: "parent", projects: [] }];
  let input = { projects: [], groups, parents: {}, ready: true,
    save: async transform => {
      const next = transform({ groups: input.groups, parents: input.parents });
      if (next) { saved.push(plain(next)); input = { ...input, ...next }; }
      return true;
    }, reveal: keys => revealed.push([...keys]),
  }, tree;
  function Hook() { useGroupProjectCreation(input); return null; }
  return { saved, errors, revealed,
    async mount() { await act(async () => { tree = create(React.createElement(Hook)); }); },
    async update(changes) { input = { ...input, ...changes }; await act(async () => tree.update(React.createElement(Hook))); },
    unmount() { act(() => tree.unmount()); },
  };
}

test("assignment waits for the exact result snapshot, survives remount and reveals nested ancestors", async () => {
  const h = setup(), hook = placementHook(h);
  await hook.mount();
  act(() => h.flow.start("group"));
  hook.unmount();
  h.submit(); h.close(); h.route("remote", "chosen");
  await hook.mount();
  await hook.update({ projects: [{ hostId: "other", id: "chosen", key: "other:chosen" }, { hostId: "remote", id: "unrelated", key: "remote:unrelated" }] });
  assert.equal(hook.saved.length, 0);
  await hook.update({ projects: [{ hostId: "remote", id: "chosen", key: "remote:chosen" }] });
  assert.equal(hook.saved.length, 1);
  assert.deepEqual(hook.saved[0].groups[1].projects, ["remote:chosen"]);
  assert.deepEqual(hook.revealed[0], ["g:group", "g:parent", 'h:["group","remote"]']);
  assert.equal(h.flow.getSnapshot(), null);
  hook.unmount();
});

test("deleted target groups are not recreated; an existing project moves without duplication", async () => {
  const h = setup(); h.flow.start("group"); h.submit(); h.close(); h.route("host", "project");
  const hook = placementHook(h); await hook.mount();
  await hook.update({ groups: [] });
  assert.equal(hook.saved.length, 0);
  assert.equal(h.flow.getSnapshot(), null);
  hook.unmount();
  const h2 = setup(); h2.flow.start("group"); h2.submit(); h2.close(); h2.route("host", "project");
  const hook2 = placementHook(h2); await hook2.mount();
  await hook2.update({ projects: [{ hostId: "host", id: "project", key: "host:project" }],
    groups: [{ id: "old", name: "Old", projects: ["host:project"] }, { id: "group", name: "Group", projects: [] }] });
  assert.deepEqual(hook2.saved[0].groups.map(group => group.projects), [[], ["host:project"]]);
  hook2.unmount();
});
