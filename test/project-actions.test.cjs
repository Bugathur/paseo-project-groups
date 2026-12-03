const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");
function load(shared = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client/project-actions.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, globalThis: shared, setTimeout, clearTimeout, require: () => ({}) });
  return exports;
}

test("project renaming resolves the owning host across independently loaded installations without waiting for offline peers", async () => {
  const shared = {};
  const a = load(shared).getProjectActionRouter(), b = load(shared).getProjectActionRouter();
  assert.equal(a, b);
  a.register({ identity: () => new Promise(() => {}), rename: () => assert.fail("offline peer") });
  a.register({ identity: async () => ({ serverId: "local" }), rename: () => assert.fail("wrong host, same project ID") });
  const received = [];
  b.register({ identity: async () => ({ serverId: "remote" }), rename: async input => { received.push(input); return { customName: input.customName }; } });
  const result = await a.rename({ hostId: "remote", id: "same-id" }, "Renamed");
  assert.equal(result.customName, "Renamed");
  assert.deepEqual(JSON.parse(JSON.stringify(received)), [{ hostId: "remote", projectId: "same-id", customName: "Renamed" }]);
});

test("unregistered adapters cannot handle late identity responses and missing hosts fail without mutating another host", async () => {
  const { createProjectActionRouter } = load();
  const router = createProjectActionRouter();
  let resolve;
  const remove = router.register({ identity: () => new Promise(done => { resolve = done; }), rename: () => assert.fail("unregistered adapter") });
  const rename = router.rename({ hostId: "remote", id: "project" }, null);
  remove(); resolve({ serverId: "remote" });
  await assert.rejects(rename, /host is unavailable/);
  await assert.rejects(router.rename({ hostId: "remote", id: "project" }, "Name"), /host is unavailable/);
});

test("removal routes to the owning host even when project IDs coincide", async () => {
  const shared = {};
  const a = load(shared).getProjectActionRouter(), b = load(shared).getProjectActionRouter();
  const received = [];
  for (const hostId of ["giga", "debian"]) {
    a.register({
      identity: async () => ({ serverId: hostId }),
      remove: async input => { received.push([hostId, input]); return { removedWorkspaceIds: [`${hostId}-workspace`] }; },
    });
  }
  for (const hostId of ["debian", "giga"]) {
    const result = await b.remove({ hostId, id: "same-id" });
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { removedWorkspaceIds: [`${hostId}-workspace`] });
  }
  assert.deepEqual(JSON.parse(JSON.stringify(received)), [
    ["debian", { hostId: "debian", projectId: "same-id" }],
    ["giga", { hostId: "giga", projectId: "same-id" }],
  ]);
});

test("removal rejects unavailable, old and unregistered endpoints", async () => {
  const router = load().createProjectActionRouter(10);
  router.register({ identity: () => new Promise(() => {}), remove: () => assert.fail("offline") });
  router.register({ identity: async () => ({ serverId: "debian" }), rename: () => assert.fail("old adapter") });
  let resolve;
  const unregister = router.register({
    identity: () => new Promise(done => { resolve = done; }),
    remove: () => assert.fail("unregistered"),
  });
  const removal = router.remove({ hostId: "debian", id: "project" });
  unregister(); resolve({ serverId: "debian" });
  await assert.rejects(removal, /host is unavailable/);
});

test("new bundles do not reuse an old shared router without removal", () => {
  const old = { rename() {} };
  const router = load({ [Symbol.for("paseo.project-groups.project-actions.v1")]: old }).getProjectActionRouter();
  assert.notEqual(router, old);
  assert.equal(typeof router.remove, "function");
});

test("removal propagates daemon errors without falling back to another host", async () => {
  const router = load().createProjectActionRouter();
  router.register({ identity: async () => ({ serverId: "giga" }), remove: () => assert.fail("wrong host") });
  router.register({ identity: async () => ({ serverId: "debian" }), remove: async () => { throw new Error("daemon rejected removal"); } });
  await assert.rejects(router.remove({ hostId: "debian", id: "project" }), /daemon rejected removal/);
});
