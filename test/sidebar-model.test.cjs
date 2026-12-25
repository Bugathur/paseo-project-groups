const { assert, test, React, load, model, plain, layoutOf } = require("./helpers/folded-rows.cjs");

test("mostUrgent follows Paseo's order and ignores unknown values", () => {
  assert.equal(model.mostUrgent([]), "done");
  assert.equal(model.mostUrgent(["attention", "running"]), "running");
  assert.equal(model.mostUrgent(["running", "failed", "attention"]), "failed");
  assert.equal(model.mostUrgent(["done", "needs_input", "failed"]), "needs_input");
  assert.equal(model.mostUrgent(["something-new", "attention"]), "attention");
});

test("agentIndicator derives an agent's status the way Paseo does", () => {
  const agent = (fields) => ({ status: "idle", backgroundWork: { count: 0 }, requiresAttention: false, attentionReason: null, ...fields });
  assert.equal(model.agentIndicator(agent({})), "done");
  assert.equal(model.agentIndicator(agent({ requiresAttention: true, attentionReason: "finished" })), "attention");
  assert.equal(model.agentIndicator(agent({ status: "running" })), "running");
  assert.equal(model.agentIndicator(agent({ backgroundWork: { count: 1 } })), "waiting", "a background shell keeps the agent waiting");
  assert.equal(model.agentIndicator(agent({ status: "error", requiresAttention: true, attentionReason: "error" })), "failed");
  assert.equal(model.agentIndicator(agent({ status: "error" })), "done", "a seen error no longer shows as failed");
  assert.equal(model.agentIndicator(agent({ status: "running", requiresAttention: true, attentionReason: "permission" })), "needs_input");
});

test("subProjects keeps one level and ignores links to missing projects", () => {
  const order = ["a", "b", "c", "d", "e"];
  const tree = model.subProjects(order, { b: "a", c: "a", d: "b", e: "gone" });
  assert.deepEqual(plain([...tree.entries()]), [["a", ["b", "c"]]]);
});

test("nestProject takes the project out of its group and refuses deeper nesting", () => {
  const groups = [{ id: "g", name: "G", projects: ["a", "b"] }];
  const placed = model.nestProject(groups, {}, "b", "a");
  assert.deepEqual(plain(placed), { groups: [{ id: "g", name: "G", projects: ["a"] }], parents: { b: "a" } });
  assert.equal(model.nestProject(placed.groups, placed.parents, "b", "a"), null, "already there");
  assert.equal(model.nestProject(groups, {}, "a", "a"), null, "not under itself");
  assert.equal(model.nestProject(groups, { b: "a" }, "c", "b"), null, "parent is a sub-project");
  assert.equal(model.nestProject(groups, { b: "a" }, "a", "c"), null, "project has sub-projects");
});

test("placeProject pulls a sub-project out to a group or Ungrouped", () => {
  const groups = [{ id: "g", name: "G", projects: ["a"] }];
  assert.deepEqual(plain(model.placeProject(groups, { b: "a" }, "b", { kind: "into-group", groupId: "g" })), {
    groups: [{ id: "g", name: "G", projects: ["a", "b"] }],
    parents: {},
  });
  assert.deepEqual(plain(model.placeProject(groups, { b: "a" }, "b", { kind: "ungroup" })), { groups, parents: {} });
  assert.equal(model.placeProject(groups, {}, "b", { kind: "ungroup" }), null);
  const after = model.placeProject([{ id: "g", name: "G", projects: ["a", "c"] }], { b: "a" }, "b", {
    kind: "project-after",
    groupId: "g",
    projectKey: "a",
  });
  assert.deepEqual(plain(after), { groups: [{ id: "g", name: "G", projects: ["a", "b", "c"] }], parents: {} });
});

test("a sub-project shows under its parent and nowhere else", () => {
  const groups = [{ id: "g", name: "G", projects: ["a", "c"] }];
  assert.deepEqual(layoutOf(groups, { b: "a" }, ["a", "b", "c", "d"]), {
    groups: { g: ["a", "c"] },
    ungrouped: ["d"],
    children: { a: ["b"] },
    missingParents: [],
  });
});

test("while the parent is missing, the sub-project shows where the parent was and keeps its link", () => {
  const groups = [{ id: "g", name: "G", projects: ["a", "c"] }];
  // "a" is still loading: its sub-project stands in its place in the group, not in Ungrouped.
  assert.deepEqual(layoutOf(groups, { b: "a" }, ["b", "c"]), {
    groups: { g: ["b", "c"] },
    ungrouped: [],
    children: {},
    missingParents: ["a"],
  });
  // "a" loads again: "b" is back under it, nothing was saved in between.
  assert.deepEqual(layoutOf(groups, { b: "a" }, ["a", "b", "c"]).children, { a: ["b"] });
  // A missing parent that was in no group leaves its sub-project in Ungrouped.
  assert.deepEqual(layoutOf([], { b: "a" }, ["b"]).ungrouped, ["b"]);
});

test("saving a group change while a parent is missing keeps the link and the parent's place", () => {
  const groups = [{ id: "g", name: "G", projects: ["a", "c"] }];
  const moved = model.placeProject(groups, { b: "a" }, "c", { kind: "project-before", groupId: "g", projectKey: "a" });
  assert.deepEqual(plain(moved), { groups: [{ id: "g", name: "G", projects: ["c", "a"] }], parents: { b: "a" } });
});

test("removing a parent puts its sub-projects in its place and deletes the links", () => {
  const groups = [{ id: "g", name: "G", projects: ["x", "a", "y"] }];
  const order = ["a", "b", "c", "x", "y"];
  assert.deepEqual(plain(model.dropProjects(groups, { c: "a", b: "a", z: "q" }, ["a"], order)), {
    groups: [{ id: "g", name: "G", projects: ["x", "b", "c", "y"] }],
    parents: { z: "q" },
  });
  // A parent in no group: its sub-projects go to Ungrouped.
  assert.deepEqual(plain(model.dropProjects([], { b: "a" }, ["a"], order)), { groups: [], parents: {} });
  // Removing a sub-project only drops its own link.
  assert.deepEqual(plain(model.dropProjects(groups, { b: "a" }, ["b"], order)), { groups, parents: {} });
  assert.equal(model.dropProjects(groups, { b: "a" }, ["nothing"], order), null);
});

test("project keys split into host and project ids", () => {
  assert.deepEqual(plain(model.parseProjectKey('["srv_1","prj_2"]')), { hostId: "srv_1", projectId: "prj_2" });
  assert.equal(model.parseProjectKey("prj_2"), null);
  assert.equal(model.parseProjectKey('["srv_1"]'), null);
});

test("sectionOf finds a sub-project's section through its parent", () => {
  const layout = model.sidebarLayout([{ id: "g", name: "G", projects: ["a"] }], { b: "a" }, ["a", "b", "d"]);
  assert.equal(model.sectionOf(layout, "b"), "g");
  assert.equal(model.sectionOf(layout, "d"), null);
  assert.equal(model.sectionOf(layout, "zzz"), undefined);
});

test("project settings path matches the app's route", () => {
  assert.equal(
    model.projectSettingsPath({ hostId: "srv_a b", id: "prj/1" }),
    "/settings/hosts/srv_a%20b/projects/prj%2F1",
  );
});

test("time sorts put the newest workspace first", () => {
  const item = (key, createdAt, lastPromptAt = null) => ({ ref: { key }, createdAt, lastPromptAt });
  const a = item("a", "2026-11-01T00:00:00Z", "2026-11-10T00:00:00Z");
  const b = item("b", "2026-11-05T00:00:00Z");
  const c = item("c", null);
  const keys = (sort) => [c, a, b].sort(model.compareWorkspaceTimes(sort)).map((w) => w.ref.key);
  assert.deepEqual(keys("created"), ["b", "a", "c"]);
  // Last prompt falls back to creation time.
  assert.deepEqual(keys("lastPrompt"), ["a", "b", "c"]);
});

test("compact ages match the app's", () => {
  const now = Date.parse("2026-11-19T12:00:00Z");
  const ago = (ms) => model.compactTimeAgo(new Date(now - ms).toISOString(), now);
  assert.equal(ago(20_000), "now");
  assert.equal(ago(5 * 60_000), "5m");
  assert.equal(ago(2 * 3_600_000), "2h");
  assert.equal(ago(3 * 86_400_000), "3d");
  assert.equal(model.compactTimeAgo("not a date", now), "");
});

test("relationship lines are on by default, and old saved settings keep them on", () => {
  const settings = load("../shared/settings.ts", {
    "@getpaseo/plugin": { defineSettings: (definition) => definition },
    zod: require("zod"),
  });
  const look = load("look.tsx", { react: React, "../shared/settings": settings });
  // A device that saved its appearance before this setting existed has no `showRelations` key.
  const saved = settings.appearanceDocument.schema.parse({ textSize: 13, showPinned: false });
  assert.equal(saved.showRelations, true);
  assert.equal(look.lookFrom(saved).showRelations, true);
  const off = settings.appearanceDocument.schema.parse({ showRelations: false });
  assert.equal(look.lookFrom(off).showRelations, false);
});
