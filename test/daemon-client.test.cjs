const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createLoader, plain } = require('./helpers/plugin.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('icons, workspace actions, project rename and sync identity share one connection and dispose it once', async () => {
  const load = createLoader();
  let created = 0, closed = 0;
  const daemon = {
    connect: async () => {}, close: async () => { closed++; }, getLastServerInfoMessage: () => ({ serverId: 'host' }),
    listProjects: async () => ({ projects: [{ projectId: 'p' }] }), getProjectIcon: async () => ({ icon: null }),
    listWorkspaceLabels: async () => ({ labels: [{ name: 'review', color: 'blue' }] }),
    renameProject: async (_id, customName) => ({ customName }), markWorkspaceUnread: async () => {},
  };
  const connection = load('server/daemon.ts').createDaemonConnection(() => { created++; return daemon; });
  const icons = load('server/project-icon.ts').createProjectIconReader(connection);
  const workspaces = load('server/workspace-actions.ts').createWorkspaceActions(connection);
  const projects = load('server/remove-project.ts').createProjectActions(connection);
  const handlers = new Map();
  const { groupsDocument, decorationsDocument } = load('shared/settings.ts');
  const settings = doc => ({ read: async () => ({ status: 'ready', revision: 'r1', values: doc.schema.parse({}) }) });
  load('server/sync.ts').registerSync({ registerSettings: settings, handle: (rpc, handler) => handlers.set(rpc.name, handler) },
    settings(groupsDocument), settings(decorationsDocument), connection);
  await Promise.all([
    icons.read({ hostId: 'host', projectId: 'p' }), workspaces.labels({ hostId: 'host' }),
    workspaces.mark({ hostId: 'host', workspaceId: 'w', read: false }),
    projects.renameProject({ hostId: 'host', projectId: 'p', customName: 'New name' }), handlers.get('sync.read')(),
  ]);
  assert.equal(created, 1);
  assert.deepEqual(plain(await workspaces.labels({ hostId: 'foreign' })), { labels: null });
  assert.deepEqual(plain(await workspaces.mark({ hostId: 'foreign', workspaceId: 'w', read: false })), { done: false });
  await connection.close(); await connection.close(); assert.equal(closed, 1);
});

test('a late connection cannot send a mark after timeout and its eventual client is closed', async () => {
  const pending = deferred(); let closed = 0, marked = 0;
  const load = createLoader();
  const base = load('server/daemon.ts').createDaemonConnection(() => pending.promise);
  const actions = load('server/workspace-actions.ts').createWorkspaceActions({ run: operation => base.run(operation, { timeoutMs: 10 }) });
  await assert.rejects(actions.mark({ hostId: 'host', workspaceId: 'w', read: false }), /timed out/);
  pending.resolve({ connect: async () => {}, close: async () => { closed++; },
    getLastServerInfoMessage: () => ({ serverId: 'host' }), markWorkspaceUnread: async () => { marked++; } });
  await tick(); await base.close();
  assert.equal(marked, 0); assert.equal(closed, 1);
});

test('timeout between validation and a write blocks the write, and a fresh generation can reconnect', async () => {
  const validation = deferred(); let writes = 0, created = 0, closed = 0;
  const load = createLoader();
  const connection = load('server/daemon.ts').createDaemonConnection(() => {
    created++; return { connect: async () => {}, close: async () => { closed++; } };
  });
  const operation = connection.run(async (_daemon, call) => {
    await call(() => validation.promise);
    return call(async () => { writes++; return 'written'; });
  }, { timeoutMs: 10 });
  await assert.rejects(operation, /timed out/);
  assert.equal(await connection.run(async () => 'fresh'), 'fresh');
  validation.resolve(); await tick();
  assert.equal(writes, 0); assert.equal(created, 2);
  await connection.close(); assert.equal(closed, 2);
});

test('transport failure retires a generation without retrying its write; application errors keep the connection', async () => {
  let created = 0, closed = 0, calls = 0;
  const connection = createLoader()('server/daemon.ts').createDaemonConnection(() => {
    created++; return { connect: async () => {}, close: async () => { closed++; } };
  });
  await assert.rejects(connection.run(async () => { throw new Error('Rejected'); }), /Rejected/);
  assert.equal(await connection.run(async () => 'okay'), 'okay'); assert.equal(created, 1);
  await assert.rejects(connection.run(async (_daemon, call) => call(async () => {
    calls++; throw Object.assign(new Error('Lost'), { code: 'DAEMON_CONNECTION_LOST' });
  })), /Lost/);
  assert.equal(await connection.run(async () => 'reconnected'), 'reconnected');
  assert.equal(calls, 1); assert.equal(created, 2);
  await connection.close(); assert.equal(closed, 2);
});

test('disposing while connecting rejects pending requests and prevents all later sends', async () => {
  const ready = deferred(); let closed = 0, sent = 0;
  const connection = createLoader()('server/daemon.ts').createDaemonConnection(() => ({
    connect: () => ready.promise, close: async () => { closed++; },
  }));
  const pending = assert.rejects(connection.run(async () => { sent++; }), /closed/);
  await tick(); await connection.close(); ready.resolve(); await pending; await tick();
  await assert.rejects(connection.run(async () => {}), /closed/);
  assert.equal(sent, 0); assert.equal(closed, 1);
});
