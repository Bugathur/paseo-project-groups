const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

const root = path.join(__dirname, "..");
const plugin = {
  defineRpc: x => x, defineSubscription: x => x, defineSettings: x => x,
};
const modules = new Map();
function compiled(file) {
  return ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const exports = {};
  const factory = vm.runInThisContext(`(function(require,exports){${compiled(file)}\n})`);
  factory(name => {
    if (name === "@getpaseo/plugin") return plugin;
    if (name === "./project-icon") return { connectLocalDaemon() { throw new Error("Unexpected daemon connection"); } };
    if (name.startsWith(".")) return load(path.normalize(path.join(path.dirname(file), name + ".ts")));
    return require(name);
  }, exports);
  modules.set(file, exports);
  return exports;
}
const sync = load("shared/sync.ts");
const { createSyncService, registerSync } = load("server/sync.ts");
const { createSyncCoordinator, maximalSnapshots } = load("client/sync-coordinator.ts");
const clone = x => JSON.parse(JSON.stringify(x));
const config = name => ({
  groups: { groups: name ? [{ id: "group", name, projects: ["giga:project"] }] : [], parents: {} },
  decorations: { groups: {}, projects: {}, workspaces: {} },
});

function server(serverId, initial = config()) {
  let state = { revision: "0", values: { snapshot: null, backups: [] } };
  const store = {
    serverId: async () => serverId,
    read: async () => clone(state),
    legacy: async () => clone(initial),
    write: async (revision, values) => {
      if (state.revision !== revision) return false;
      state = { revision: String(Number(revision) + 1), values: clone(values) };
      return true;
    },
  };
  const endpoint = createSyncService(store);
  return { endpoint, store, stored: () => clone(state) };
}
async function initialize(s) {
  return s.endpoint.initialize({ revision: (await s.endpoint.read()).revision, observed: [] });
}
async function edit(s, name) {
  return s.endpoint.edit({ revision: (await s.endpoint.read()).revision, groups: config(name).groups });
}

test("vector clocks identify later revisions, concurrent edits and corrupt equal IDs", () => {
  const snapshot = { protocol: 1, dataset: "d", id: "a", clock: { giga: 1 }, origin: "giga", updatedAt: "", config: config("A") };
  const later = { ...snapshot, id: "b", clock: { giga: 2 } };
  const branch = { ...snapshot, id: "c", clock: { giga: 1, debian: 1 } };
  assert.equal(sync.relation(snapshot, snapshot), "equal");
  assert.equal(sync.relation(later, snapshot), "newer");
  assert.equal(sync.relation(snapshot, later), "older");
  assert.equal(sync.relation(later, branch), "conflict");
  assert.equal(sync.relation(snapshot, { ...snapshot, config: config("tampered") }), "conflict");
  assert.equal(sync.relation(snapshot, { ...snapshot, id: "other" }), "conflict");
  assert.equal(sync.relation(snapshot, { ...snapshot, dataset: "other" }), "conflict");
  assert.deepEqual(clone(sync.nextClock("giga", [later, branch])), { giga: 3, debian: 1 });
});

test("independently evaluated client bundles share one coordinator and reach both own-host RPC adapters", async () => {
  const context = vm.createContext({});
  const evaluate = () => {
    const exports = {};
    const factory = vm.runInContext(`(function(require,exports){${compiled("client/sync-coordinator.ts")}\n})`, context);
    factory(() => sync, exports);
    return exports.getSyncCoordinator();
  };
  const first = evaluate();
  const second = evaluate();
  assert.equal(first, second);
  const giga = server("giga", config("Current"));
  const debian = server("debian");
  first.register(giga.endpoint);
  second.register(debian.endpoint);
  await first.useSource("giga");
  assert.deepEqual((await debian.endpoint.read()).config, config("Current"));
  assert.equal(first.getSnapshot().peers.length, 2);
});

test("initial source selection backs up existing settings and keeps one atomic snapshot", async () => {
  const coordinator = createSyncCoordinator();
  const giga = server("giga", config("Actual giga"));
  const debian = server("debian", config("Old Debian"));
  coordinator.register(giga.endpoint);
  coordinator.register(debian.endpoint);
  await coordinator.refresh();
  assert.equal(giga.stored().values.snapshot, null);
  assert.equal(debian.stored().values.snapshot, null);
  await coordinator.useSource("giga");
  assert.deepEqual((await debian.endpoint.read()).snapshot, (await giga.endpoint.read()).snapshot);
  assert.deepEqual(debian.stored().values.backups[0].config, config("Old Debian"));
  assert.deepEqual(giga.stored().values.backups[0].config, config("Actual giga"));
});

test("an initialized source automatically joins empty servers, but never replaces independent nonempty settings", async () => {
  const giga = server("giga", config("Source"));
  await initialize(giga);
  const empty = server("empty");
  const nonempty = server("nonempty", config("Keep me"));
  const coordinator = createSyncCoordinator();
  coordinator.register(giga.endpoint);
  coordinator.register(empty.endpoint);
  coordinator.register(nonempty.endpoint);
  await coordinator.refresh();
  assert.deepEqual((await empty.endpoint.read()).config, config("Source"));
  assert.equal(nonempty.stored().values.snapshot, null);
  assert.deepEqual((await nonempty.endpoint.read()).config, config("Keep me"));
});

test("normal edits propagate in either direction without generating echo revisions", async () => {
  const giga = server("giga", config("Original"));
  const debian = server("debian");
  const coordinator = createSyncCoordinator();
  coordinator.register(giga.endpoint); coordinator.register(debian.endpoint);
  await coordinator.useSource("giga");
  await edit(debian, "From iPad on Debian");
  await coordinator.refresh();
  assert.deepEqual((await giga.endpoint.read()).config, config("From iPad on Debian"));
  const revision = giga.stored().revision;
  await coordinator.refresh();
  assert.equal(giga.stored().revision, revision);
});

test("concurrent branches are retained, then explicitly resolved with a clock dominating both", async () => {
  const giga = server("giga", config("Original"));
  const debian = server("debian");
  const coordinator = createSyncCoordinator();
  coordinator.register(giga.endpoint); coordinator.register(debian.endpoint);
  await coordinator.useSource("giga");
  const a = await edit(giga, "A");
  const b = await edit(debian, "B");
  await coordinator.refresh();
  assert.equal(coordinator.getSnapshot().conflict, true);
  assert.deepEqual((await giga.endpoint.read()).config, config("A"));
  assert.deepEqual((await debian.endpoint.read()).config, config("B"));
  await coordinator.useSource("giga");
  const resolved = (await giga.endpoint.read()).snapshot;
  assert.equal(sync.relation(resolved, a.snapshot), "newer");
  assert.equal(sync.relation(resolved, b.snapshot), "newer");
  assert.equal(coordinator.getSnapshot().conflict, false);
  assert.deepEqual((await debian.endpoint.read()).config, config("A"));
});

test("independent initialized datasets pause delivery until explicit source selection", async () => {
  const a = server("a", config("A")); const b = server("b", config("B"));
  await initialize(a); await initialize(b);
  const coordinator = createSyncCoordinator();
  coordinator.register(a.endpoint); coordinator.register(b.endpoint);
  await coordinator.refresh();
  assert.equal(coordinator.getSnapshot().conflict, true);
  await coordinator.useSource("a");
  assert.equal(coordinator.getSnapshot().conflict, false);
  assert.deepEqual((await b.endpoint.read()).config, config("A"));
});

test("cached snapshots carry changes between non-overlapping server connections", async () => {
  const giga = server("giga", config("From giga"));
  const debian = server("debian");
  const firstClient = createSyncCoordinator();
  const disconnect = firstClient.register(giga.endpoint);
  await firstClient.useSource("giga");
  const persisted = clone(firstClient.getSnapshot().retained);
  disconnect();
  const nextClient = createSyncCoordinator();
  nextClient.ingest(persisted);
  nextClient.register(debian.endpoint);
  await nextClient.refresh();
  assert.deepEqual((await debian.endpoint.read()).config, config("From giga"));
});

test("offline servers catch up on reconnect and do not erase retained revisions", async () => {
  const giga = server("giga", config("Initial")); const debian = server("debian");
  let online = true;
  const coordinator = createSyncCoordinator();
  coordinator.register(giga.endpoint);
  coordinator.register({ ...debian.endpoint, read: () => {
    if (!online) throw new Error("offline");
    return debian.endpoint.read();
  } });
  await coordinator.useSource("giga");
  online = false;
  await edit(giga, "New");
  await coordinator.refresh();
  assert.deepEqual((await debian.endpoint.read()).config, config("Initial"));
  online = true;
  await coordinator.refresh();
  assert.deepEqual((await debian.endpoint.read()).config, config("New"));
});

test("CAS rejects concurrent clients even when each service has its own queue", async () => {
  const giga = server("giga", config("Initial"));
  const initial = await initialize(giga);
  const anotherClient = createSyncService(giga.store);
  const results = await Promise.allSettled([
    giga.endpoint.edit({ revision: initial.revision, groups: config("One").groups }),
    anotherClient.edit({ revision: initial.revision, groups: config("Two").groups }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
});

test("an edit between collection and forced delivery is rejected rather than overwritten", async () => {
  const giga = server("giga", config("Initial")); const debian = server("debian");
  const coordinator = createSyncCoordinator();
  coordinator.register(giga.endpoint); coordinator.register(debian.endpoint);
  await coordinator.useSource("giga");
  let intervene = true;
  const other = createSyncCoordinator();
  other.register(giga.endpoint);
  other.register({ ...debian.endpoint, apply: async input => {
    if (intervene) { intervene = false; await edit(debian, "Concurrent edit"); }
    return debian.endpoint.apply(input);
  } });
  await other.useSource("giga");
  assert.deepEqual((await debian.endpoint.read()).config, config("Concurrent edit"));
  assert.equal(other.getSnapshot().conflict, true);
});

test("backup recovery makes a new revision and preserves the replaced configuration", async () => {
  const giga = server("giga", config("Before"));
  const initial = await initialize(giga);
  const edited = await edit(giga, "After");
  const recovered = await giga.endpoint.restore({ revision: edited.revision, index: 0 });
  assert.deepEqual(recovered.config, config("Before"));
  assert.equal(sync.relation(recovered.snapshot, edited.snapshot), "newer");
  assert.notEqual(recovered.snapshot.id, initial.snapshot.id);
  assert.deepEqual(giga.stored().values.backups[0].config, config("After"));
});

test("queue survives a failed operation and unregister removes obsolete installations", async () => {
  const coordinator = createSyncCoordinator();
  await assert.rejects(coordinator.useSource("missing"));
  const giga = server("giga", config("Works"));
  const release = coordinator.register(giga.endpoint);
  await coordinator.useSource("giga");
  release();
  assert.equal(coordinator.getSnapshot().peers.length, 0);
  assert.equal(coordinator.getSnapshot().retained.length, 1);
});

test("an installation removed during a pending read cannot register late or receive delivery", async () => {
  const coordinator = createSyncCoordinator();
  const giga = server("giga", config("Giga"));
  let finish;
  let applies = 0;
  const release = coordinator.register({ ...giga.endpoint,
    read: () => new Promise(resolve => { finish = resolve; }),
    apply: async input => { applies++; return giga.endpoint.apply(input); },
  });
  const pending = coordinator.refresh();
  await new Promise(resolve => setImmediate(resolve));
  release();
  finish(await giga.endpoint.read());
  await pending;
  assert.equal(coordinator.getSnapshot().peers.length, 0);
  assert.equal(applies, 0);
});

test("subscription remains open after the initial notification and releases on abort", async () => {
  const controller = new AbortController();
  let handler;
  let listener;
  let released = 0;
  const settings = {
    read: async () => ({ status: "ready", revision: "r1", values: { snapshot: null, backups: [] } }),
    subscribe: callback => { listener = callback; return () => { released++; }; },
  };
  registerSync({
    registerSettings: () => settings,
    handle(contract, callback) { if (contract.name === "sync.changed") handler = callback; },
  }, settings, settings);
  const events = [];
  let closed = false;
  const pending = handler({}, { signal: controller.signal, push: async event => { events.push(event); } })
    .finally(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  await listener({ revision: "r2" });
  assert.deepEqual(events, [{ revision: "r1" }, { revision: "r2" }]);
  controller.abort();
  await pending;
  assert.equal(released, 1);
});

test("maximal snapshots retain conflicting branches, but discard causal ancestors", () => {
  const base = { protocol: 1, dataset: "d", id: "base", origin: "a", updatedAt: "", clock: { a: 1 }, config: config() };
  const left = { ...base, id: "left", clock: { a: 2 } };
  const right = { ...base, id: "right", clock: { a: 1, b: 1 } };
  assert.deepEqual(maximalSnapshots([base, left, right, base]).map(item => item.id), ["left", "right"]);
});
