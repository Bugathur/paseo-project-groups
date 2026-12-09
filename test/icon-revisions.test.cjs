const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { createLoader } = require('./helpers/plugin.cjs');
const raster = data => ({ mimeType: 'image/png', data: Buffer.from(data).toString('base64') });
const revision = icon => 'automatic:' + createHash('sha256').update(icon.mimeType).update('\0').update(icon.data).digest('hex');

test('a changed revision refreshes the snapshot and bytes from a different revision are rejected', async () => {
  const load = createLoader();
  const old = raster('old'), next = raster('next');
  let current = old, served = old, lists = 0;
  const connection = load('server/daemon.ts').createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {}, getLastServerInfoMessage: () => ({ serverId: 'host' }),
    listProjects: async () => { lists++; return { projects: [{ projectId: 'p', projectIconRevision: revision(current) }] }; },
    getProjectIcon: async () => ({ icon: served }),
  }));
  const reader = load('server/project-icon.ts').createProjectIconReader(connection);
  await reader.read({ hostId: 'host', projectId: 'p', revision: revision(old) });
  current = next;
  await assert.rejects(reader.read({ hostId: 'host', projectId: 'p', revision: revision(next) }), /revision changed/);
  served = next;
  const read = await reader.read({ hostId: 'host', projectId: 'p', revision: revision(next) });
  assert.ok(read.icon.uri.endsWith(next.data)); assert.equal(lists, 2);
  await assert.rejects(reader.read({ hostId: 'host', projectId: 'p', revision: revision(old) }), /revision changed/);
  await connection.close();
});

test('same-revision icon reads reuse a recent project snapshot without merging different projects', async () => {
  const load = createLoader(); let lists = 0;
  const image = raster('icon');
  const connection = load('server/daemon.ts').createDaemonConnection(() => ({
    connect: async () => {}, close: async () => {}, getLastServerInfoMessage: () => ({ serverId: 'host' }),
    listProjects: async () => { lists++; return { projects: ['one', 'two'].map(projectId => ({ projectId, projectIconRevision: revision(image) })) }; },
    getProjectIcon: async () => ({ icon: image }),
  }));
  const reader = load('server/project-icon.ts').createProjectIconReader(connection);
  await Promise.all(['one', 'two'].map(projectId => reader.read({ hostId: 'host', projectId, revision: revision(image) })));
  await reader.read({ hostId: 'host', projectId: 'two', revision: revision(image) });
  assert.equal(lists, 1); await connection.close();
});

test('icon validation rejects malformed base64, excessive payloads and invalid SVG UTF-8', () => {
  const load = createLoader();
  const { renderableIcon } = load('server/project-icon.ts');
  const { MAX_ICON_BYTES, projectIconSchema } = load('shared/rpc.ts');
  for (const data of ['', 'not-base64', 'AA=A', 'AB==', 'AAA', '####']) assert.equal(renderableIcon({ mimeType: 'image/png', data }), null, data);
  assert.equal(renderableIcon(raster(Buffer.alloc(MAX_ICON_BYTES + 1))), null);
  assert.equal(renderableIcon({ mimeType: 'image/svg+xml', data: Buffer.from([0xff, 0xfe]).toString('base64') }), null);
  assert.equal(projectIconSchema.safeParse({ kind: 'image', uri: 'x'.repeat(MAX_ICON_BYTES * 2) }).success, false);
});
