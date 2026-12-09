const { assert, test, React, act, create, theme, createLoader, ref } = require("./helpers/sidebar.cjs");

test("useRelationshipRail batches multiple families, assigns separate lanes for overlapping spans, keeps stability, and minimally scrolls", async (t) => {
  const load = createLoader({
    "react-native": { Platform: { OS: "web" }, View: "View" },
  });
  const { useRelationshipRail, RelationshipRail, LANE_STEP } = load("client/relationship-rail.tsx");

  const p1 = ref("agent", "h1", "p1");
  const c1Above = ref("agent", "h1", "c1-above");
  const c1Below = ref("agent", "h1", "c1-below");
  const p2 = ref("agent", "h1", "p2");
  const c2 = ref("agent", "h1", "c2");
  const families = [
    { parent: p1, children: [c1Above, c1Below] },
    { parent: p2, children: [c2] },
  ];

  let renders = 0;
  let hookApi;
  let useFallback = false;
  const focusCalls = [];
  const scrolled = [];

  const contentRef = {
    current: {
      measureInWindow: (cb) => cb(0, 100, 280, 600),
    },
  };
  const scrollRef = {
    current: {
      scrollTo: (opts) => scrolled.push(opts),
    },
  };

  function Harness({ activeFamilies, activeParentKey = null }) {
    renders += 1;
    hookApi = useRelationshipRail(activeFamilies, contentRef, scrollRef);
    return React.createElement(RelationshipRail, {
      rails: hookApi.rails,
      laneCount: hookApi.laneCount,
      activeParentKey,
      theme,
    });
  }

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Harness, { activeFamilies: families, activeParentKey: p2.key }));
  });
  t.after(() => act(() => renderer.unmount()));

  const makeNode = (relY, height = 28) => ({
    measureLayout: (_container, onOk, onFail) => {
      if (useFallback) return onFail();
      onOk(0, relY, 260, height);
    },
    measureInWindow: (cb) => cb(0, 100 + relY, 260, height),
    querySelector: () => ({ focus: (opts) => focusCalls.push(opts) }),
  });

  // Family 1 spans [20..188], Family 2 spans [100..228] -> overlapping spans get separate lanes (0 & 1).
  await act(async () => {
    hookApi.onViewportHeight(300);
    hookApi.onScroll(0);
    hookApi.register(p1.key, makeNode(80));
    hookApi.register(c1Above.key, makeNode(20));
    hookApi.register(c1Below.key, makeNode(160));
    hookApi.register(p2.key, makeNode(100));
    hookApi.register(c2.key, makeNode(200));
    await new Promise((r) => setTimeout(r, 15));
  });

  assert.equal(hookApi.rails.length, 2);
  assert.equal(hookApi.laneCount, 2, "overlapping families get separate vertical lanes");
  assert.equal(hookApi.gutterExtra, 2 * LANE_STEP);
  assert.notEqual(hookApi.rails[0].lane, hookApi.rails[1].lane);

  // Stability check: repeated refreshes with identical layout produce ZERO extra renders.
  const settledRenders = renders;
  await act(async () => {
    hookApi.refresh();
    await new Promise((r) => setTimeout(r, 15));
    hookApi.refresh();
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(renders, settledRenders, "identical measurements must not trigger re-renders");

  // Non-overlapping families share lane 0 with 1 dedicated lane gutter (keeps lane outside row capsules).
  await act(async () => {
    hookApi.register(p2.key, makeNode(240));
    hookApi.register(c2.key, makeNode(300));
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(hookApi.laneCount, 1, "non-overlapping families share a single lane");
  assert.equal(hookApi.gutterExtra, LANE_STEP);

  // Already-visible target in viewport [0, 300]: focus with preventScroll, NO scrollTo!
  await act(async () => {
    hookApi.revealAgent(c1Below.key, { focus: true });
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(scrolled.length, 0, "target already inside viewport must not scroll");
  assert.equal(focusCalls.length, 1);
  assert.equal(focusCalls[0].preventScroll, true);

  // Target below viewport [0, 300] (y=420, bottom=448): minimal scroll via measureInWindow fallback to 156.
  useFallback = true;
  await act(async () => {
    hookApi.register(c1Below.key, makeNode(420));
    hookApi.revealAgent(c1Below.key, { focus: true });
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(scrolled.length, 1);
  assert.equal(scrolled[0].y, 156);
  assert.equal(scrolled[0].animated, false);

  // Target above viewport [200, 500] (y=20): minimal scroll to 20 - 8 = 12.
  await act(async () => {
    hookApi.onScroll(200);
    hookApi.revealAgent(c1Above.key, { focus: true });
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(scrolled.length, 2);
  assert.equal(scrolled[1].y, 12);

  // Zero-height (hidden/collapsed) children exclude that family while keeping the visible family.
  await act(async () => {
    hookApi.register(c1Above.key, makeNode(20, 0));
    hookApi.register(c1Below.key, makeNode(420, 0));
    await new Promise((r) => setTimeout(r, 15));
  });
  assert.equal(hookApi.rails.length, 1);
  assert.equal(hookApi.rails[0].parentKey, p2.key);
});
