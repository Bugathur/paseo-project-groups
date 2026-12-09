const { assert, test, act, theme, createLoader, textOf, makeHarness, sampleCrossProjectData } = require("./helpers/sidebar.cjs");

test("By relation view displays clickable tree rows with full project names, no duplicate jump strip, and no scroll on click", async (t) => {
  const data = sampleCrossProjectData();
  const harness = makeHarness({
    projects: data.projects,
    workspaces: data.workspaces,
    agents: data.agents,
    groups: data.groups,
    activeAgent: null,
    activeWorkspace: data.refs.wRep,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  const relToggle = renderer.root.findByProps({ accessibilityLabel: "按关系", accessibilityRole: "button" });
  act(() => relToggle.props.onPress());
  harness.scrollCalls.length = 0;

  const treeText = textOf(renderer.toJSON());
  assert.ok(treeText.includes("MOM CLI"));
  assert.ok(treeText.includes("MOM报表"));
  assert.ok(treeText.includes("MOM 权限工作台"));
  assert.ok(treeText.includes("mom-permission-workbench"), "full project name visible in relation tree");
  assert.ok(treeText.includes("+33537"), "diff stats visible in relation tree");

  // Single-agent workspace fallback still highlights MOM报表 as selected in relation tree.
  const repRow = renderer.root.findByProps({ accessibilityLabel: "打开MOM报表", accessibilityRole: "button" });
  assert.equal(repRow.props.accessibilityState.selected, true);

  // Clicking a tree row opens the agent directly without scrolling.
  const permRow = renderer.root.find(node => node.props.accessibilityRole === "button" &&
    node.props.accessibilityLabel?.startsWith("打开MOM 权限工作台"));
  await act(async () => {
    permRow.props.onPress();
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.deepEqual(harness.openedAgents, [data.refs.aPerm]);
  assert.equal(harness.scrollCalls.length, 0, "clicking a tree row must not call scrollTo");
});

test("By relation status dots match By project: a workspace's only agent shows the workspace status", (t) => {
  const data = sampleCrossProjectData();
  // The agents look idle, but their workspaces carry Paseo's status (unread finish, needs input).
  const workspaces = data.workspaces.map((item) =>
    item.id === "ws-rep" ? { ...item, indicator: "attention" } : item.id === "ws-perm" ? { ...item, indicator: "needs_input" } : item);
  const agents = data.agents.map((item) => ({ ...item, status: "idle", requiresAttention: false }));
  const harness = makeHarness({
    projects: data.projects, workspaces, agents, groups: data.groups, activeAgent: null, activeWorkspace: null,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  act(() => renderer.root.findByProps({ accessibilityLabel: "按关系", accessibilityRole: "button" }).props.onPress());

  const dotColor = (label) => {
    const row = renderer.root.find(node => node.props.accessibilityRole === "button" &&
      node.props.accessibilityLabel?.startsWith(label));
    const dot = row.findAll((node) => node.type === "View" && node.props.style?.width === 6 && node.props.style?.height === 6);
    return dot[0]?.props.style.backgroundColor;
  };
  assert.equal(dotColor("打开MOM报表"), theme.colors.statusSuccess, "unread finish is green, as in By project");
  assert.equal(dotColor("打开MOM 权限工作台"), theme.colors.statusWarning, "needs input is orange");
  assert.equal(dotColor("打开MOM CLI"), "transparent");
});

test("always-visible rail uses deterministic family color, promotes active/hovered family, echoes ChildBadge color, and respects collapsed folds", async (t) => {
  const data = sampleCrossProjectData();
  const railMod = createLoader({ "react-native": { Platform: { OS: "web" }, View: "View" } })("client/relationship-rail.tsx");
  const expectedHex = railMod.familyColor(data.refs.aCli.key);
  assert.notEqual(expectedHex, "#E5484D", "family palette must avoid alert red");

  // Select an unrelated workspace (paseo-project-groups) with no hover.
  const harness = makeHarness({
    projects: data.projects,
    workspaces: data.workspaces,
    agents: data.agents,
    groups: data.groups,
    activeAgent: data.refs.aGroups,
    activeWorkspace: data.refs.wGroups,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });

  // Rail overlay is mounted with calm default rgba family color (no container/view opacity < 1 stacking).
  const railOverlay = renderer.root.findByProps({ accessibilityElementsHidden: true, pointerEvents: "none" });
  const railViews = railOverlay.findAllByType("View");
  assert.ok(
    railViews.some((v) => v.props.style?.backgroundColor === railMod.withAlpha(expectedHex, 0.62) && v.props.style?.width === 1.5),
    "unrelated selection draws calm 1.5px rgba family rail",
  );
  assert.equal(
    railViews.some((v) => typeof v.props.style?.opacity === "number" && v.props.style.opacity < 1),
    false,
    "rail views must use rgba colors instead of view opacity < 1 to prevent dark joint overlap dots",
  );
  // Parent origin node (soft family-color translucent halo + solid dot) and child terminal dots both render.
  const parentHalo = railOverlay.findByProps({ testID: "rail-parent-halo" });
  const parentNode = railOverlay.findByProps({ testID: "rail-parent-node" });
  const childNodes = railOverlay.findAllByProps({ testID: "rail-child-node" });
  assert.equal(parentHalo.props.style.backgroundColor, railMod.withAlpha(expectedHex, 0.16));
  assert.notEqual(parentHalo.props.style.backgroundColor, theme.colors.surface0, "parent halo must not punch a surface0 hole on selected/highlighted rows");
  assert.equal(childNodes.length, 2);
  assert.ok(parentNode.props.style.width > childNodes[0].props.style.width, "parent node is more prominent than child dots");

  // Right-side ChildBadge echoes the same family color.
  const badge = renderer.root.findByProps({ accessibilityLabel: "2 个子 Agent", accessibilityRole: "text" });
  const forkIcon = badge.findByType("Icon");
  assert.equal(forkIcon.props.color, railMod.withAlpha(expectedHex, 0.85));

  // Hovering a member of the MOM family promotes its rail to solid 2px family color and brightens ChildBadge.
  const parentRow = renderer.root.findByProps({ accessibilityLabel: "打开MOM CLI", accessibilityRole: "button" });
  act(() => parentRow.props.onHoverIn());
  const hoveredOverlay = renderer.root.findByProps({ accessibilityElementsHidden: true, pointerEvents: "none" });
  const hoveredViews = hoveredOverlay.findAllByType("View");
  assert.ok(
    hoveredViews.some((v) => v.props.style?.backgroundColor === expectedHex && v.props.style?.width === 2),
    "hovered family rail switches to solid 2px family color",
  );
  const hoveredBadge = renderer.root.findByProps({ accessibilityLabel: "2 个子 Agent", accessibilityRole: "text" });
  assert.equal(hoveredBadge.findByType("Icon").props.color, expectedHex);
  assert.equal(hoveredBadge.props.style.backgroundColor, railMod.withAlpha(expectedHex, 0.12));
  assert.equal(harness.scrollCalls.length, 0);
  assert.equal(harness.savedLayouts.length, 0);

  // When parent project is collapsed, no rail is drawn and nothing auto-expands.
  const collapsedHarness = makeHarness({
    projects: data.projects,
    workspaces: data.workspaces,
    agents: data.agents,
    groups: data.groups,
    collapsed: [`p:${data.refs.pCli.key}`],
    activeAgent: null,
    activeWorkspace: null,
  });
  const collapsedRenderer = collapsedHarness.mount();
  t.after(() => collapsedHarness.unmount());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(
    collapsedRenderer.root.findAllByProps({ accessibilityElementsHidden: true, pointerEvents: "none" }).length,
    0,
    "collapsed parent hides rail without auto-expanding",
  );
  assert.equal(collapsedHarness.savedLayouts.length, 0);
});
