const { assert, test, React, act, create, theme, noop, load, model, render, groupHeader, openSub } = require("./helpers/folded-rows.cjs");

test("an empty folded subgroup exposes Add project separately without toggling or deleting the group", () => {
  const group = { id: "subgroup", parentId: "parent", name: "Navigator", projects: [] };
  const added = [];
  const props = {
    group, statusKeys: [], count: 0, collapsed: true, renaming: false, dragging: false,
    view: { theme, layout: { compact: true, platform: "web" }, active: { workspace: null } },
    onAddProject: selected => added.push(selected),
    onToggle() { assert.fail("adding a project must not toggle the group"); },
    onDelete() { assert.fail("adding a project must not delete the group"); },
  };
  const { renderer } = render("GroupHeader", props, { showFoldedStatus: false, statuses: [] });
  const button = renderer.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "group.addProject" });
  assert.equal(button.props.disabled, false);
  act(() => button.props.onPress());
  assert.equal(added[0], group);
  act(() => renderer.update(React.createElement(renderer.root.type, { ...props, addingProject: true })));
  assert.equal(renderer.root.findByProps({ accessibilityRole: "button", accessibilityLabel: "group.addProject" }).props.disabled, true);
  act(() => renderer.unmount());
});

test("a folded group shows its most urgent status", () => {
  const { badges, queries, renderer } = groupHeader({
    collapsed: true,
    showFoldedStatus: true,
    statuses: ["running", "needs_input"],
  });
  assert.equal(badges.length, 1);
  assert.equal(badges[0].props.accessibilityLabel, "status.needs_input");
  const where = queries[0].where;
  const workspace = { project: { key: "p1" }, pinnedAt: null, background: false, archivingAt: null };
  assert.equal(where(workspace), true);
  assert.equal(where({ ...workspace, project: { key: "other" } }), false);
  assert.equal(where({ ...workspace, project: { key: "p1-sub" } }), true, "sub-projects roll up");
  assert.equal(where({ ...workspace, background: true }), false);
  act(() => renderer.unmount());
});

test("an open group, or the setting off, shows no badge", () => {
  for (const options of [
    { collapsed: false, showFoldedStatus: true },
    { collapsed: true, showFoldedStatus: false },
  ]) {
    const { badges, queries, renderer } = groupHeader({ ...options, statuses: [] });
    assert.equal(badges.length, 0);
    assert.equal(queries[0].where({ project: { key: "p1" } }), false);
    act(() => renderer.unmount());
  }
});

test("all done shows no badge", () => {
  const { badges, renderer } = groupHeader({ collapsed: true, showFoldedStatus: true, statuses: ["done"] });
  assert.equal(badges.length, 0);
  act(() => renderer.unmount());
});

test("a row without an icon keeps the badge slot while the setting is on", () => {
  for (const collapsed of [false, true]) {
    const { slots, renderer } = groupHeader({ collapsed, showFoldedStatus: true, statuses: [] });
    assert.equal(slots.length, 1, "the name must not move when an agent starts or stops");
    act(() => renderer.unmount());
  }
  const { slots, renderer } = groupHeader({ collapsed: true, showFoldedStatus: false, statuses: [] });
  assert.equal(slots.length, 0);
  act(() => renderer.unmount());
});

test("the folded Ungrouped section shows the status of projects in no group", () => {
  const props = {
    projects: ["p1"],
    count: 1,
    collapsed: true,
    view: { theme, layout: { compact: true }, active: { workspace: null } },
    onToggle: noop,
  };
  const { badges, slots, queries, renderer } = render("UngroupedHeader", props, {
    showFoldedStatus: true,
    statuses: ["attention", "failed"],
  });
  assert.equal(badges.length, 1);
  assert.equal(badges[0].props.accessibilityLabel, "status.failed");
  assert.equal(slots.length, 1);
  const workspace = { project: { key: "p1" }, pinnedAt: null, background: false, archivingAt: null };
  assert.equal(queries[0].where(workspace), true);
  assert.equal(queries[0].where({ ...workspace, project: { key: "p2" } }), false);
  act(() => renderer.unmount());
});

test("a folded project rolls up the status of its sub-projects", () => {
  const props = {
    reference: { key: "p1", id: "one", hostId: "host" },
    groupId: null,
    nested: false,
    subProjects: ["p1-sub"],
    collapsed: true,
    dragging: false,
    view: { theme, layout: { compact: true }, active: { workspace: null }, navigation: {} },
    onToggle: noop,
    onMenu: noop,
    renderWorkspace: noop,
  };
  const { badges, queries, renderer } = render("ProjectBlock", props, {
    showFoldedStatus: true,
    statuses: ["needs_input"],
  });
  assert.equal(badges.length, 1);
  const workspace = { project: { key: "p1-sub" }, pinnedAt: null, background: false, archivingAt: null };
  const folded = queries.find(query => query.groupBy).where;
  assert.equal(folded(workspace), true);
  assert.equal(folded({ ...workspace, project: { key: "p2" } }), false);
  assert.equal(queries[0].where(workspace), false, "the workspace list stays the project's own");
  act(() => renderer.unmount());
});

test("a folded group holding the open workspace gets a soft fill, setting on or off", () => {
  for (const showFoldedStatus of [true, false]) {
    const { fills, renderer } = groupHeader({
      collapsed: true,
      showFoldedStatus,
      statuses: [],
      active: { key: "w1" },
      workspaces: [openSub],
    });
    assert.equal(fills.length, 1);
    act(() => renderer.unmount());
  }
});

test("no fill when the group is open or the open workspace is elsewhere", () => {
  for (const options of [
    { collapsed: false, active: { key: "w1" } },
    { collapsed: true, active: { key: "other" } },
    { collapsed: true, active: null },
  ]) {
    const { fills, renderer } = groupHeader({
      ...options,
      showFoldedStatus: true,
      statuses: [],
      workspaces: [openSub, { ...openSub, ref: { key: "w2" }, project: { key: "p9" } }],
    });
    assert.equal(fills.length, 0, JSON.stringify(options));
    act(() => renderer.unmount());
  }
});

test("a folded project holding the open workspace in a sub-project gets the fill", () => {
  const props = {
    reference: { key: "p1", id: "one", hostId: "host" },
    groupId: null,
    nested: false,
    subProjects: ["p1-sub"],
    collapsed: true,
    dragging: false,
    view: { theme, layout: { compact: true }, active: { workspace: { key: "w1" } }, navigation: {} },
    onToggle: noop,
    onMenu: noop,
    renderWorkspace: noop,
  };
  const { fills, renderer } = render("ProjectBlock", props, {
    showFoldedStatus: true,
    statuses: [],
    workspaces: [openSub],
  });
  assert.equal(fills.length, 1);
  act(() => renderer.unmount());
});

test("workspace title drops vertical flex and keeps status dot and running ring centered across text sizes", () => {
  const flatten = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : (style ?? {}));
  const lookModule = load("look.tsx", {
    react: React,
    "../shared/settings": {
      appearanceDocument: { schema: { parse: () => ({ textSize: 12, density: "comfortable", indent: "normal", groupSpacing: "small", boldGroupNames: true, showProjectIcons: true, showHostTags: true, showStatusDots: true, showFoldedStatus: true, showDiffStats: true, showBranch: false, showLabels: true, showPinned: true, workspaceSort: "name", workspaceTitle: "title", showBackground: false, language: "auto" }) } },
    },
  });
  for (const textSize of [11, 12, 15]) {
    const look = lookModule.lookFrom({
      textSize, density: "comfortable", indent: "normal", groupSpacing: "small",
      boldGroupNames: true, showProjectIcons: true, showHostTags: true, showStatusDots: true,
      showFoldedStatus: true, showDiffStats: true, showBranch: false, showLabels: true,
      showPinned: true, workspaceSort: "name", workspaceTitle: "title", showBackground: false, language: "auto",
    });
    for (const indicator of ["running", "attention"]) {
      const rows = load("rows.tsx", {
        react: React,
        "react/jsx-runtime": require("react/jsx-runtime"),
        "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
        "@getpaseo/plugin/client": {
          useWorkspace: (_ref, selector) => selector({
            title: "Codeg 内存修复", name: "Codeg 内存修复", branch: null, indicator,
            indicatorLabel: null, diffStat: null, labels: [], statusEnteredAt: null,
          }),
        },
        "@getpaseo/plugin/client/ui": { Icon: "Icon", TextInput: "Input" },
        "./chat-title": { useChatTitle: () => null },
        "./new-chat": { NewChatButton: () => null },
        "./provider-refresh": { ProviderRefreshButton: () => null },
        "./workspace-tooltip": { useActionTooltip: (_label, onHoverIn) => ({ onHoverIn }), useWorkspacePathHover: () => ({ ref: null, onHoverIn() {}, onHoverOut() {} }) },
        "./i18n": { useT: () => (key) => key },
        "./model": model,
        "./project-icon": { ProjectIcon: "ProjectIcon" },
        "./running-spinner": { RunningSpinner: "RunningSpinner" },
        "./web": { sidebarNavProps: () => ({}) },
        "./labels": { LabelChip: "LabelChip", labelKey: (name) => name.toLowerCase(), useLabelCatalog: () => ({ labels: null, refresh() {} }) },
        "./look": { useLook: () => look },
        "./drag": { useDrag: () => ({ recentlyDropped: () => false }), useDragSlot: () => null, useDragHandle: () => ({}) },
        "./decor": { DecorIcon: "DecorIcon", useDecorations: () => ({ get: () => ({ color: null, icon: null }) }) },
      });
      let renderer;
      act(() => {
        renderer = create(React.createElement(rows.WorkspaceRow, {
          reference: { key: "h:w1", id: "w1", hostId: "h" },
          indent: 36,
          view: { theme, layout: { compact: true, platform: "ios" }, active: { workspace: null }, navigation: { openWorkspace: noop } },
          onMenu: noop,
        }));
      });
      const titleNode = renderer.root.find((n) => n.type === "Text" && n.props.children === "Codeg 内存修复");
      const titleStyle = flatten(titleNode.props.style);
      assert.equal(titleStyle.flex, undefined, `title at ${textSize}pt must not set vertical flex inside column View`);
      assert.equal(titleStyle.lineHeight, look.line);
      const dotSlot = renderer.root.find((n) =>
        n.type === "View" && n.props.pointerEvents === "none" && n.props.style?.width === 12 && n.props.style?.height === 12,
      );
      assert.equal(dotSlot.props.style.transform, undefined, "running ring and static dot share centered slot with no fixed translateY");
      act(() => renderer.unmount());
    }
  }
});

test('a waiting workspace gives a folded group a blue animated badge', () => {
  const { badges, renderer } = groupHeader({ collapsed: true, showFoldedStatus: true, statuses: ['attention', 'waiting'] });
  assert.equal(badges[0].props.accessibilityLabel, 'status.waiting');
  assert.equal(renderer.root.findByType('RunningSpinner').props.color, '#3085ff');
  act(() => renderer.unmount());
});
