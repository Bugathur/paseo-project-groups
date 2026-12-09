const { assert, test, React, act, create, theme, createLoader, plain } = require("./helpers/sidebar.cjs");

test("rail geometry keeps lanes/bridges in pure surface0 gutter outside row capsules, clears pinned/narrow rows, uses non-surface0 parent halo, and protects 3-level relay corners", async (t) => {
  const load = createLoader({
    "react-native": { Platform: { OS: "web" }, View: "View" },
  });
  const {
    RAIL_BASE_X,
    LANE_STEP,
    RAIL_RADIUS,
    RAIL_ELBOW_INSET,
    MAX_LANES,
    assignLanes,
    familyColor,
    withAlpha,
    RelationshipRail,
  } = load("client/relationship-rail.tsx");

  // Geometry invariants across 1..MAX_LANES:
  // 1) radius strictly smaller than lane pitch (2x ratio -> 4px straight segment)
  // 2) every vertical lane and crossing bridge halo stays strictly left of the row highlight capsule (extra + 4)
  // 3) parent halo right edge stays strictly left of both pinned (extra + 22) and narrow (extra + 30) workspaces
  assert.ok(RAIL_RADIUS < LANE_STEP, `RAIL_RADIUS (${RAIL_RADIUS}) must be strictly smaller than LANE_STEP (${LANE_STEP})`);
  assert.ok(LANE_STEP - RAIL_RADIUS >= 4, "sufficient straight horizontal run between curve and adjacent lane");
  for (let lanes = 1; lanes <= MAX_LANES; lanes++) {
    const extra = lanes * LANE_STEP;
    const rowCapsuleLeft = extra + 4;
    const innermostLaneX = RAIL_BASE_X + (lanes - 1) * LANE_STEP;
    const maxBridgeRightEdge = innermostLaneX - 2 + (2 + 4); // stroke(2) + 2*pad(2)
    assert.ok(
      maxBridgeRightEdge <= rowCapsuleLeft,
      `lane ${lanes - 1} bridge right edge (${maxBridgeRightEdge}) must stay outside row capsule (${rowCapsuleLeft})`,
    );
    const armEnd = extra + RAIL_ELBOW_INSET - 1;
    const parentHaloRightEdge = armEnd + 9.5 / 2;
    const pinnedStart = extra + 4 + 18;
    const narrowStart = extra + 4 + 26;
    assert.ok(parentHaloRightEdge < pinnedStart, `parent halo (${parentHaloRightEdge}) must clear pinned row (${pinnedStart})`);
    assert.ok(parentHaloRightEdge < narrowStart, `parent halo (${parentHaloRightEdge}) must clear narrow row (${narrowStart})`);
  }

  // Outer-long / inner-short lane packing eliminates crossings for nested spans.
  const nested = plain(assignLanes([
    { parentKey: "short-inner", parent: 100, children: [{ key: "sc1", y: 180 }], top: 100, bottom: 180 },
    { parentKey: "long-outer", parent: 20, children: [{ key: "lc1", y: 280 }], top: 20, bottom: 280 },
  ]));
  const longLane = nested.rails.find((r) => r.parentKey === "long-outer").lane;
  const shortLane = nested.rails.find((r) => r.parentKey === "short-inner").lane;
  assert.equal(longLane, 0, "enclosing long span takes outer lane 0");
  assert.equal(shortLane, 1, "nested short span takes inner lane 1");

  // 3-level chain (A -> B -> C) sharing relay row B (y=120): neither side emits a false crossing bridge on B!
  const chainLayout = assignLanes([
    { parentKey: "chain-a", parent: 20, children: [{ key: "chain-b", y: 120 }], top: 20, bottom: 120 },
    { parentKey: "chain-b", parent: 120, children: [{ key: "chain-c", y: 220 }], top: 120, bottom: 220 },
  ]);
  assert.equal(chainLayout.laneCount, 2);
  let chainRenderer;
  act(() => {
    chainRenderer = create(React.createElement(RelationshipRail, {
      rails: chainLayout.rails,
      laneCount: chainLayout.laneCount,
      activeParentKey: "chain-b",
      theme,
    }));
  });
  t.after(() => act(() => chainRenderer.unmount()));
  assert.equal(
    chainRenderer.root.findAllByProps({ testID: "rail-bridge-halo" }).length,
    0,
    "3-level chain sharing relay row B must not emit crossing bridge halos at the shared endpoint",
  );

  // Partial overlap creates a real interior crossing: outer lane 0 arm at y=160 crosses inner lane 1 trunk [100..240].
  const crossingLayout = assignLanes([
    { parentKey: "fam-a", parent: 20, children: [{ key: "a1", y: 160 }], top: 20, bottom: 160 },
    { parentKey: "fam-b", parent: 100, children: [{ key: "b1", y: 240 }], top: 100, bottom: 240 },
  ]);
  assert.equal(crossingLayout.laneCount, 2);

  // Render with NO active family: outer arm emits an opaque `surface0` crossing bridge halo strictly outside row capsule.
  let renderer;
  act(() => {
    renderer = create(React.createElement(RelationshipRail, {
      rails: crossingLayout.rails,
      laneCount: crossingLayout.laneCount,
      activeParentKey: null,
      theme,
    }));
  });
  t.after(() => act(() => renderer.unmount()));

  const bridges = renderer.root.findAllByProps({ testID: "rail-bridge-halo" });
  assert.ok(bridges.length >= 1, "crossing arm renders opaque surface0 bridge halo over crossed vertical trunk");
  const capsuleLeft = crossingLayout.laneCount * LANE_STEP + 4;
  for (const bridge of bridges) {
    assert.equal(bridge.props.style.backgroundColor, theme.colors.surface0);
    assert.equal(bridge.props.style.opacity, undefined, "bridge halo must remain 100% opaque");
    assert.ok(
      bridge.props.style.left + bridge.props.style.width <= capsuleLeft,
      "crossing bridge halo must stay strictly inside the pure surface0 left gutter",
    );
  }

  // Render with inner family (`fam-b`) active: active family gets solid 2px on top, outer `fam-a` dims to 0.28 alpha & 1.25px.
  act(() => {
    renderer.update(React.createElement(RelationshipRail, {
      rails: crossingLayout.rails,
      laneCount: crossingLayout.laneCount,
      activeParentKey: "fam-b",
      theme,
    }));
  });
  const allViews = renderer.root.findAllByType("View");
  const colorA = familyColor("fam-a");
  const colorB = familyColor("fam-b");
  assert.ok(
    allViews.some((v) => v.props.style?.backgroundColor === colorB && v.props.style?.width === 2),
    "active family renders solid 2px trunk",
  );
  assert.ok(
    allViews.some((v) => v.props.style?.backgroundColor === withAlpha(colorA, 0.28) && v.props.style?.width === 1.25),
    "non-active family recedes to dimmed 0.28 alpha & 1.25px stroke",
  );
  assert.ok(
    renderer.root.findAllByProps({ testID: "rail-bridge-halo" }).length >= 1,
    "active inner trunk renders opaque vertical bridge halo over dimmed outer arm",
  );
  // Active family's parent halo uses soft family tint (0.22 alpha), never surface0, and renders last on top.
  const parentHalos = renderer.root.findAllByProps({ testID: "rail-parent-halo" });
  assert.equal(parentHalos.at(-1).props.style.backgroundColor, withAlpha(colorB, 0.22));
  assert.equal(parentHalos[0].props.style.backgroundColor, withAlpha(colorA, 0.1));
  const parentNodes = renderer.root.findAllByProps({ testID: "rail-parent-node" });
  assert.equal(parentNodes.at(-1).props.style.backgroundColor, colorB, "active family renders last on top");
});
