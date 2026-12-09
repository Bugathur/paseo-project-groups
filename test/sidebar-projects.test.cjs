const { assert, test, act, theme, ref, textOf, flattenStyle, makeHarness, sampleCrossProjectData } = require("./helpers/sidebar.cjs");

test("project view keeps workspace rows as the single entry without duplicate drawers/chips and never scrolls on click", async (t) => {
  const data = sampleCrossProjectData();
  const harness = makeHarness({
    projects: data.projects,
    workspaces: data.workspaces,
    agents: data.agents,
    groups: data.groups,
    activeAgent: data.refs.aRep,
    activeWorkspace: data.refs.wRep,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  // Every useWorkspace call receives a real host-scoped WorkspaceRef object.
  assert.ok(harness.workspaceRefCalls.length > 0);
  for (const call of harness.workspaceRefCalls) {
    assert.equal(typeof call, "object", `useWorkspace received string instead of WorkspaceRef: ${String(call)}`);
    assert.equal(call.kind, "workspace");
    assert.ok(call.hostId && call.id && call.key);
  }
  assert.ok(
    harness.workspaceRefCalls.some((r) => r.hostId === "host-b" && r.id === "ws-perm"),
    "cross-host child workspace subscribed via host-b WorkspaceRef",
  );

  // No duplicate parent/child jump pills or expandable drawer buttons exist in project view.
  const allButtons = renderer.root.findAllByProps({ accessibilityRole: "button" });
  const duplicateJumpButtons = allButtons.filter((btn) =>
    /^(父|子|同父)\s/.test(String(btn.props.accessibilityLabel ?? "")),
  );
  assert.equal(duplicateJumpButtons.length, 0, "no inline quick-jump pills or duplicate entry buttons");
  assert.equal(
    renderer.root.findAllByProps({ accessibilityLabel: "2 个子 Agent", accessibilityRole: "button" }).length,
    0,
    "parent count badge must not be an expandable drawer toggle",
  );

  // Parent row still shows a quiet non-interactive count badge and related rows get surface1 highlight.
  const countBadge = renderer.root.findByProps({ accessibilityLabel: "2 个子 Agent", accessibilityRole: "text" });
  assert.equal(textOf(countBadge), "2 子");
  const parentRow = renderer.root.findByProps({ accessibilityLabel: "打开MOM CLI", accessibilityRole: "button" });
  assert.equal(flattenStyle(parentRow.props.style).backgroundColor, theme.colors.surface1);

  // Clicking an already-visible workspace row opens the agent WITHOUT calling scrollTo or changing folds.
  await act(async () => {
    parentRow.props.onPress();
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.deepEqual(harness.openedAgents, [data.refs.aCli]);
  assert.equal(harness.scrollCalls.length, 0, "clicking an existing row must not scroll the sidebar");
  assert.equal(harness.savedLayouts.length, 0, "clicking an existing row must not alter fold state");
});

test("keyboard jump unfolds a collapsed group and project and minimally scrolls to reveal it", async (t) => {
  const data = sampleCrossProjectData();
  const harness = makeHarness({
    projects: data.projects,
    workspaces: data.workspaces,
    agents: data.agents,
    groups: [
      { id: "parent-grp", name: "Parent Group", projects: [data.refs.pCli.key] },
      { id: "child-grp", name: "Child Group", projects: [data.refs.pRep.key, data.refs.pPerm.key] },
    ],
    collapsed: ["g:parent-grp", `p:${data.refs.pCli.key}`, `p:${data.refs.pPerm.key}`],
    activeAgent: data.refs.aRep,
    activeWorkspace: data.refs.wRep,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  await act(async () => {
    assert.equal(harness.fireKeyOnAgent(data.refs.aRep.key, "p"), true);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });

  assert.deepEqual(harness.openedAgents, [data.refs.aCli]);
  assert.equal(harness.savedLayouts.length, 1);
  assert.deepEqual(harness.savedLayouts[0], [`p:${data.refs.pPerm.key}`], "both parent group and parent project unfolded");
  assert.ok(
    renderer.root.findByProps({ accessibilityLabel: "打开MOM CLI", accessibilityRole: "button" }),
    "unfolded parent workspace row is now mounted",
  );
  assert.ok(harness.scrollCalls.length >= 1, "jumping to a collapsed target scrolls to reveal it");
});

test("same-workspace subagent tabs are hidden from both views, counts, rail, and keyboard nav", (t) => {
  const pGroups = ref("project", "host-a", "paseo-project-groups");
  const pCross = ref("project", "host-b", "cross-project");
  const wMain = ref("workspace", "host-a", "ws-1");
  // Same opaque workspace ID ("ws-1") on a different host must stay distinct!
  const wOtherHost = ref("workspace", "host-b", "ws-1");

  const aRoot = ref("agent", "host-a", "ag-root");
  const aTabChild = ref("agent", "host-a", "ag-tab-child");
  const aTabGrandchild = ref("agent", "host-a", "ag-tab-grandchild");
  const aCrossHostChild = ref("agent", "host-b", "ag-cross-host-child");

  const harness = makeHarness({
    projects: [
      { ref: pGroups, hostId: "host-a", displayName: "paseo-project-groups", iconRevision: null },
      { ref: pCross, hostId: "host-b", displayName: "cross-project", iconRevision: null },
    ],
    workspaces: [
      {
        ref: wMain, hostId: "host-a", project: pGroups, pinnedAt: null, labels: [], background: false,
        branch: "main", createdAt: "2026-01-01T00:00:00Z", lastPromptAt: null, parentAgent: null,
        indicator: "done", indicatorLabel: null, id: "ws-1", projectId: "paseo-project-groups",
        projectDisplayName: "paseo-project-groups", name: "项目分组插件", title: "项目分组插件",
        status: "done", statusEnteredAt: null, archivingAt: null, diffStat: { additions: 961, deletions: 63 },
      },
      {
        ref: wOtherHost, hostId: "host-b", project: pCross, pinnedAt: null, labels: [], background: false,
        branch: "main", createdAt: "2026-01-02T00:00:00Z", lastPromptAt: null, parentAgent: aRoot,
        indicator: "running", indicatorLabel: "运行中", id: "ws-1", projectId: "cross-project",
        projectDisplayName: "cross-project", name: "远端跨工作区子 Agent", title: "远端跨工作区子 Agent",
        status: "running", statusEnteredAt: null, archivingAt: null, diffStat: null,
      },
    ],
    agents: [
      { ref: aRoot, hostId: "host-a", workspace: wMain, parentAgent: null, id: "ag-root", workspaceId: "ws-1", status: "idle", background: false, createdAt: "2026-01-01T00:00:00Z", title: "项目分组插件", requiresAttention: false },
      { ref: aTabChild, hostId: "host-a", workspace: wMain, parentAgent: aRoot, id: "ag-tab-child", workspaceId: "ws-1", status: "running", background: false, createdAt: "2026-01-02T00:00:00Z", title: "同窗口子标签", requiresAttention: false },
      { ref: aTabGrandchild, hostId: "host-a", workspace: wMain, parentAgent: aTabChild, id: "ag-tab-grandchild", workspaceId: "ws-1", status: "idle", background: false, createdAt: "2026-01-03T00:00:00Z", title: "同窗口孙标签", requiresAttention: false },
      { ref: aCrossHostChild, hostId: "host-b", workspace: wOtherHost, parentAgent: aRoot, id: "ag-cross-host-child", workspaceId: "ws-1", status: "running", background: false, createdAt: "2026-01-04T00:00:00Z", title: "远端跨工作区子 Agent", requiresAttention: false },
    ],
    groups: [{ id: "g1", name: "paseo插件", projects: [pGroups.key, pCross.key] }],
    activeAgent: aRoot,
    activeWorkspace: wMain,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  // Project view: no duplicate parent row, same-workspace subagent tabs never appear,
  // and child count only counts the cross-host/cross-workspace child (1, not 3).
  const projectText = textOf(renderer.toJSON());
  assert.ok(!projectText.includes("同窗口子标签"), "same-workspace subagent tab must not appear in project view");
  assert.ok(!projectText.includes("同窗口孙标签"), "same-workspace grandchild tab must not appear in project view");
  assert.equal(
    renderer.root.findAllByProps({ accessibilityLabel: "打开项目分组插件", accessibilityRole: "button" }).length,
    1,
    "workspace row must not duplicate its parent agent underneath",
  );
  const countBadge = renderer.root.findByProps({ accessibilityLabel: "1 个子 Agent", accessibilityRole: "text" });
  assert.equal(textOf(countBadge), "1 子");

  // Keyboard `]` from parent jumps directly to the cross-host child, skipping same-workspace tabs.
  act(() => {
    assert.equal(harness.fireKeyOnAgent(aRoot.key, "]"), true);
  });
  assert.deepEqual(harness.openedAgents, [aCrossHostChild]);

  // Switch to "按关系" view: same-workspace subagent tabs remain absent; cross-host child stays linked.
  const relToggle = renderer.root.findByProps({ accessibilityLabel: "按关系", accessibilityRole: "button" });
  act(() => relToggle.props.onPress());
  const relText = textOf(renderer.toJSON());
  assert.ok(!relText.includes("同窗口子标签"), "same-workspace subagent tab must not appear in relation view");
  assert.ok(!relText.includes("同窗口孙标签"));
  assert.ok(relText.includes("项目分组插件"));
  assert.ok(relText.includes("远端跨工作区子 Agent"));
});

test("same workspace with multiple true root agents keeps a single workspace row and missing parents fabricate no link", (t) => {
  const p1 = ref("project", "host-a", "monorepo");
  const w1 = ref("workspace", "host-a", "ws-multi-root");
  const wOrphan = ref("workspace", "host-a", "ws-orphan");

  const aRoot1 = ref("agent", "host-a", "ag-root-1");
  const aRoot2 = ref("agent", "host-a", "ag-root-2");
  const aTabOfRoot1 = ref("agent", "host-a", "ag-tab-1");
  const aMissingParent = ref("agent", "host-a", "ag-archived-parent");
  const aOrphan = ref("agent", "host-a", "ag-orphan");

  const harness = makeHarness({
    projects: [{ ref: p1, hostId: "host-a", displayName: "monorepo", iconRevision: null }],
    workspaces: [
      {
        ref: w1, hostId: "host-a", project: p1, pinnedAt: null, labels: [], background: false,
        branch: "main", createdAt: "2026-01-01T00:00:00Z", lastPromptAt: null, parentAgent: null,
        indicator: "done", indicatorLabel: null, id: "ws-multi-root", projectId: "monorepo",
        projectDisplayName: "monorepo", name: "Multi Root WS", title: "Multi Root WS",
        status: "done", statusEnteredAt: null, archivingAt: null, diffStat: null,
      },
      {
        ref: wOrphan, hostId: "host-a", project: p1, pinnedAt: null, labels: [], background: false,
        branch: "fix/orphan", createdAt: "2026-01-02T00:00:00Z", lastPromptAt: null, parentAgent: aMissingParent,
        indicator: "done", indicatorLabel: null, id: "ws-orphan", projectId: "monorepo",
        projectDisplayName: "monorepo", name: "Orphan WS", title: "Orphan WS",
        status: "done", statusEnteredAt: null, archivingAt: null, diffStat: null,
      },
    ],
    agents: [
      { ref: aRoot1, hostId: "host-a", workspace: w1, parentAgent: null, id: "ag-root-1", workspaceId: "ws-multi-root", status: "idle", background: false, createdAt: "2026-01-01T00:00:00Z", title: "Root One", requiresAttention: false },
      { ref: aRoot2, hostId: "host-a", workspace: w1, parentAgent: null, id: "ag-root-2", workspaceId: "ws-multi-root", status: "idle", background: false, createdAt: "2026-01-02T00:00:00Z", title: "Root Two", requiresAttention: false },
      { ref: aTabOfRoot1, hostId: "host-a", workspace: w1, parentAgent: aRoot1, id: "ag-tab-1", workspaceId: "ws-multi-root", status: "running", background: false, createdAt: "2026-01-03T00:00:00Z", title: "Inner Tab", requiresAttention: false },
      { ref: aOrphan, hostId: "host-a", workspace: wOrphan, parentAgent: aMissingParent, id: "ag-orphan", workspaceId: "ws-orphan", status: "idle", background: false, createdAt: "2026-01-04T00:00:00Z", title: "Orphan Agent", requiresAttention: false },
    ],
    groups: [{ id: "g1", name: "Work", projects: [p1.key] }],
    activeAgent: aOrphan,
    activeWorkspace: wOrphan,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());

  // Multi-root workspace renders exactly one WorkspaceRow with default workspace navigation.
  const multiWsBtn = renderer.root.findByProps({ accessibilityLabel: "打开Multi Root WS", accessibilityRole: "button" });
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: "打开Root One", accessibilityRole: "button" }).length, 0);
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: "打开Root Two", accessibilityRole: "button" }).length, 0);
  assert.ok(!textOf(renderer.toJSON()).includes("Inner Tab"));
  act(() => multiWsBtn.props.onPress());
  assert.deepEqual(harness.openedWorkspaces, [w1]);

  // Missing parent keeps normal WorkspaceRow & default navigation without fabricating a relationship.
  const orphanWsBtn = renderer.root.findByProps({ accessibilityLabel: "打开Orphan WS", accessibilityRole: "button" });
  assert.equal(harness.fireKeyOnAgent(aOrphan.key, "p"), false, "missing parent must not navigate");
  act(() => orphanWsBtn.props.onPress());
  assert.deepEqual(harness.openedWorkspaces, [w1, wOrphan]);
  assert.deepEqual(harness.openedAgents, []);
  assert.equal(harness.scrollCalls.length, 0);
});
