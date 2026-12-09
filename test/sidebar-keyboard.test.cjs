const { assert, test, createLoader } = require("./helpers/sidebar.cjs");

test("bindSidebarKeys handles Arrow nav, group/project fold, P/[/], and ignores IME & text inputs", () => {
  const load = createLoader({ "react-native": { Platform: { OS: "web" } } });
  const { bindSidebarKeys } = load("client/web.ts");

  let handler = null;
  let focusedItem = null;
  let foldClicks = 0;
  const jumps = [];

  const groupRow = {
    getAttribute: (attr) => (attr === "aria-expanded" ? "false" : null),
    getClientRects: () => [{}],
    focus: () => { focusedItem = "group"; },
    click: () => { foldClicks += 1; },
    closest: (sel) => (sel === "[data-pg-nav]" ? groupRow : null),
  };
  const agentRow = {
    getAttribute: (attr) => (attr === "data-pg-agent" ? "h1:a1" : null),
    getClientRects: () => [{}],
    focus: () => { focusedItem = "agent"; },
    closest: (sel) => (sel === "[data-pg-nav]" ? agentRow : null),
  };
  const root = {
    addEventListener: (_type, fn) => { handler = fn; },
    removeEventListener: () => { handler = null; },
    querySelectorAll: () => [groupRow, agentRow],
  };

  const cleanup = bindSidebarKeys(root, (agent, direction) => {
    jumps.push([agent, direction]);
    return true;
  });

  const fire = (target, overrides) => {
    let prevented = false;
    handler({
      target,
      key: "",
      isComposing: false,
      defaultPrevented: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => {},
      ...overrides,
    });
    return prevented;
  };

  assert.equal(fire(groupRow, { key: "ArrowDown" }), true);
  assert.equal(focusedItem, "agent");

  assert.equal(fire(groupRow, { key: "ArrowRight" }), true);
  assert.equal(foldClicks, 1);

  assert.equal(fire(agentRow, { key: "p" }), true);
  assert.equal(fire(agentRow, { key: "]" }), true);
  assert.equal(fire(agentRow, { key: "[" }), true);
  assert.deepEqual(jumps, [["h1:a1", "parent"], ["h1:a1", "next"], ["h1:a1", "previous"]]);

  // IME composition events and input fields are never intercepted.
  assert.equal(fire(agentRow, { key: "p", isComposing: true }), false);
  assert.equal(fire(agentRow, { key: "Process" }), false);
  assert.equal(fire(agentRow, { key: "p", keyCode: 229 }), false);
  const inputTarget = { closest: (sel) => (sel.includes("input") ? {} : agentRow) };
  assert.equal(fire(inputTarget, { key: "ArrowDown" }), false);
  assert.equal(jumps.length, 3);

  cleanup();
  assert.equal(handler, null);
});
