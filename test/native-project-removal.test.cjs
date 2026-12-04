const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

function load(shared) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path.join(__dirname, "../client/remove-project.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, globalThis: shared, require: () => assert.fail("Removal must not import plugin RPCs") });
  return exports.removeProject;
}

test("native removal selects the project's host without any plugin installation registry", async () => {
  const calls = [];
  const clients = new Map(["host-a", "host-b"].map(hostId => [hostId, {
    async removeProject(id) {
      assert.equal(this, clients.get(hostId));
      calls.push([hostId, id]);
      return { removedWorkspaceIds: [`${hostId}-workspace`] };
    },
  }]));
  const runtime = {
    getClient(hostId) { assert.equal(this, runtime); return clients.get(hostId) ?? null; },
  };
  const remove = load({ __paseoHostRuntimeStore: runtime });
  for (const hostId of ["host-b", "host-a"]) {
    const result = await remove({ hostId, id: "same-project-id" });
    assert.deepEqual(result, { removedWorkspaceIds: [`${hostId}-workspace`] });
  }
  assert.deepEqual(calls, [["host-b", "same-project-id"], ["host-a", "same-project-id"]]);
});

test("reconnect and runtime replacement use the current native connection", async () => {
  const shared = {};
  const remove = load(shared);
  let connection = { removeProject: async () => ({ removedWorkspaceIds: ["old"] }) };
  shared.__paseoHostRuntimeStore = { getClient: () => connection };
  assert.deepEqual(await remove({ hostId: "remote", id: "project" }), { removedWorkspaceIds: ["old"] });
  connection = { removeProject: async () => ({ removedWorkspaceIds: ["new"] }) };
  assert.deepEqual(await remove({ hostId: "remote", id: "project" }), { removedWorkspaceIds: ["new"] });
  shared.__paseoHostRuntimeStore = { getClient: () => null };
  await assert.rejects(remove({ hostId: "remote", id: "project" }), /host is disconnected/);
});

test("missing runtime and unsupported native clients fail explicitly", async () => {
  const remove = load({});
  await assert.rejects(remove({ hostId: "remote", id: "project" }), /native project removal is unavailable/);
  await assert.rejects(remove({ hostId: "remote", id: "project" }, { getClient: () => ({}) }), /native project removal is unavailable/);
});

test("daemon rejection is preserved without retrying on another host", async () => {
  const failure = new Error("removeProject rejected");
  const hosts = [];
  const remove = load({ __paseoHostRuntimeStore: {
    getClient(hostId) {
      hosts.push(hostId);
      return { removeProject: async () => { throw failure; } };
    },
  } });
  await assert.rejects(remove({ hostId: "remote", id: "project" }), error => error === failure);
  assert.deepEqual(hosts, ["remote"]);
});
