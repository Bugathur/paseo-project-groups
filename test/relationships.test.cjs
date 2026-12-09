const { assert, test, act, createLoader, ref, plain, textOf, makeHarness, sampleCrossProjectData } = require("./helpers/sidebar.cjs");

test("Ungrouped is hidden when empty and appears when projects are outside groups", (t) => {
  const data = sampleCrossProjectData();
  const grouped = makeHarness({ ...data, activeAgent: null, activeWorkspace: null });
  const groupedTree = grouped.mount();
  t.after(() => grouped.unmount());
  const headerTexts = tree => tree.root.findAll(node => node.type === "Text" &&
    typeof node.props.children === "string" && node.props.children.startsWith("未分组"));
  assert.equal(headerTexts(groupedTree).length, 0);
  const ungrouped = makeHarness({ ...data, groups: [], activeAgent: null, activeWorkspace: null });
  const ungroupedTree = ungrouped.mount();
  t.after(() => ungrouped.unmount());
  assert.ok(headerTexts(ungroupedTree).length > 0);
});

test("nested groups render recursively and collapsed parents hide their descendants", (t) => {
  const data = sampleCrossProjectData();
  const groups = [{ id: "root", name: "Root", projects: [] }, ...data.groups.map(group => ({ ...group, parentId: "root" }))];
  const h = makeHarness({ ...data, groups }); const renderer = h.mount();
  t.after(() => h.unmount());
  assert.ok(textOf(renderer.toJSON()).includes("MOM"));
  const button = renderer.root.findByProps({ accessibilityLabel: "收起Root", accessibilityRole: "button" });
  act(() => button.props.onPress());
  assert.equal(textOf(renderer.toJSON()).includes("MOM"), false);
});

test("fresh appearance defaults enable host sections and compact rows while preserving saved opt-outs", (t) => {
  const load = createLoader({ "@getpaseo/plugin": { defineSettings: (definition) => definition } });
  const schema = load("shared/settings.ts").appearanceDocument.schema;
  const defaults = schema.parse({});
  assert.equal(defaults.groupByHost, true);
  assert.equal(defaults.compactProjects, true);
  const saved = schema.parse({ groupByHost: false, compactProjects: false });
  assert.equal(saved.groupByHost, false);
  assert.equal(saved.compactProjects, false);
  const data = sampleCrossProjectData();
  const h = makeHarness({ ...data, appearance: defaults });
  const renderer = h.mount(); t.after(() => h.unmount());
  const text = textOf(renderer.toJSON());
  assert.ok(text.includes("MacBook")); assert.ok(text.includes("Linux Box"));
  assert.ok(text.includes("mom_cli: "));
  const row = renderer.root.findAll(node => node.type === "Pressable" &&
    node.props.accessibilityLabel?.includes("MOM CLI") && node.props.accessibilityLabel?.startsWith("打开"))[0];
  assert.ok(row); act(() => row.props.onPress());
  assert.ok(h.openedAgents.length + h.openedWorkspaces.length > 0);
});

test("relationship-model keeps the model order without a comparator and tracks multi-level guides", () => {
  const load = createLoader();
  const model = load("client/relationship-model.ts");
  const solo = ref("agent", "h1", "solo");
  const root = ref("agent", "h1", "root");
  const c1 = ref("agent", "h1", "c1");
  const c2 = ref("agent", "h1", "c2");
  const g1 = ref("agent", "h2", "g1");

  const rel = model.agentRelationships([
    { key: "w:h1:w-solo", items: [solo] },
    { key: "w:h1:w-root", items: [root] },
    { key: "w:h1:w-c1", items: [c1] },
    { key: "w:h1:w-c2", items: [c2] },
    { key: "w:h2:w-g1", items: [g1] },
    { key: `a:${root.key}`, items: [c1, c2] },
    { key: `a:${c1.key}`, items: [g1] },
  ]);

  const rows = plain(model.relationshipRows(rel));
  assert.deepEqual(rows.map((r) => r.agent.id), ["solo", "root", "c1", "g1", "c2"]);
  assert.deepEqual(rows.map((r) => r.depth), [0, 0, 1, 2, 1]);
  assert.deepEqual(rows.map((r) => r.last), [true, true, false, true, true]);
  assert.deepEqual(rows[3].guides, [true], "grandchild under non-last child keeps ancestor vertical guide");
  assert.equal(model.activeFamily(rel, c1.key).parent.key, root.key);
  assert.equal(model.activeFamily(rel, solo.key), null);
});

test("relationship-model sorts roots and each family's children with the same comparator", () => {
  const load = createLoader();
  const model = load("client/relationship-model.ts");
  const names = { a: "À", b: "B", c: "c", d: "d", e: "e" };
  const agent = (id) => ref("agent", "h1", id);
  const [a, b, c, d, e] = ["a", "b", "c", "d", "e"].map(agent);

  // Listed in the reverse order; c and e are subagents of a, in other workspaces.
  const rel = model.agentRelationships([
    { key: "w:h1:w-e", items: [e] },
    { key: "w:h1:w-d", items: [d] },
    { key: "w:h1:w-c", items: [c] },
    { key: "w:h1:w-b", items: [b] },
    { key: "w:h1:w-a", items: [a] },
    { key: `a:${a.key}`, items: [e, c] },
  ]);
  const byName = (left, right) => names[left.id].localeCompare(names[right.id]);

  const rows = plain(model.relationshipRows(rel, byName));
  assert.deepEqual(rows.map((r) => r.agent.id), ["a", "c", "e", "b", "d"]);
  assert.deepEqual(rows.map((r) => r.depth), [0, 1, 1, 0, 0]);
  assert.deepEqual(rows.map((r) => r.last), [true, false, true, true, true]);
});
