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

test("rename lookup times out when a peer never responds", async () => {
  const router = load().createProjectActionRouter(10);
  router.register({ identity: () => new Promise(() => {}), rename: () => assert.fail("offline") });
  await assert.rejects(router.rename({ hostId: "remote", id: "project" }, "Name"), /host is unavailable/);
});

test("new bundles do not reuse an old shared router without bounded lookup", () => {
  const old = { rename() {} };
  const router = load({ [Symbol.for("paseo.project-groups.project-actions.v1")]: old }).getProjectActionRouter();
  assert.notEqual(router, old);
  assert.equal(typeof router.rename, "function");
});

test("clone start and status polling reach only the owning host", async () => {
  const router = load().createProjectActionRouter();
  const received = [];
  router.register({ identity: async () => ({ serverId: "local" }), clone: () => assert.fail("wrong host") });
  router.register({ identity: async () => ({ serverId: "remote" }), clone: async input => {
    received.push(input); return { status: "running" };
  } });
  const ref = { hostId: "remote", id: "source" };
  await router.clone(ref, { operationId: "job", start: { targetDirectory: "/copy", customName: "Copy" } });
  await router.clone(ref, { operationId: "job" });
  assert.deepEqual(JSON.parse(JSON.stringify(received)), [
    { hostId: "remote", projectId: "source", operationId: "job", start: { targetDirectory: "/copy", customName: "Copy" } },
    { hostId: "remote", projectId: "source", operationId: "job" },
  ]);
});
