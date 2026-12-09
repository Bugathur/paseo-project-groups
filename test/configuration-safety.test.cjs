const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme, plain, ready } = require('./helpers/plugin.cjs');
const ref = (hostId, id) => ({ hostId, id, key: JSON.stringify([hostId, id]) });
const group = (id, projects = []) => ({ id, name: id, projects });
const emptyDecor = () => ({ groups: {}, projects: {}, workspaces: {} });
const tick = () => new Promise(resolve => setImmediate(resolve));

async function sidebar(t, { groups = [], decorations = emptyDecor(), projects = [], workspaces = [] } = {}) {
  let state = { revision: '0', values: { snapshot: null, backups: [] } };
  let renderer, load, service, fail = false, finishRemove, intervention;
  const removal = new Promise(resolve => { finishRemove = resolve; });
  const errors = [], writes = [];
  const store = {
    serverId: async () => 'host', read: async () => plain(state),
    legacy: async () => ({ groups: { groups, parents: {} }, decorations }),
    write: async (revision, values) => {
      if (fail || revision !== state.revision) return false;
      state = { revision: String(Number(revision) + 1), values: plain(values) };
      writes.push(plain(values.snapshot.config)); return true;
    },
  };
  const render = () => React.createElement(load('client/view.tsx').GroupsView, {
    theme, layout: { compact: true, platform: 'ios' }, active: {}, navigation: {}, dismiss() {},
  });
  const reload = async () => { renderer?.update(render()); };
  load = createLoader({
    '@getpaseo/plugin/client/ui': { useToast: () => ({ show() {}, error(message) { errors.push(message); } }) },
    '@getpaseo/plugin/client': {
      useSettings(doc) {
        if (doc.id === 'sync') return ready(state.revision, state.values, { reload });
        return ready('other', doc.schema.parse(doc.id === 'groups' ? { groups } :
          doc.id === 'decorations' ? decorations : doc.id === 'appearance' ? { groupByHost: false, compactProjects: false } : {}), { reload });
      },
      useProjects: () => projects.map(p => p.ref),
      useProject: (r, select) => { const p = projects.find(p => p.ref.key === r.key); return p ? select(p) : null; },
      useWorkspaces(query = {}) {
        const items = workspaces.filter(query.where ?? (() => true));
        if (!query.groupBy) return items.map(w => w.ref);
        const grouped = new Map();
        for (const w of items) { const key = query.groupBy(w); if (!grouped.has(key)) grouped.set(key, []); grouped.get(key).push(w.ref); }
        return [...grouped].map(([key, items]) => ({ key, items }));
      },
      useRpc: rpc => rpc.name === 'sync.edit' ? async input => {
        if (intervention) {
          const patch = intervention; intervention = null;
          await service.edit({ revision: state.revision, ...patch }); await reload();
        }
        return service.edit(input);
      } : async () => ({ serverId: 'host', projectIds: [] }),
    },
  }, { __paseoHostRuntimeStore: { getClient: () => ({ removeProject: () => removal }) } });
  service = load('server/sync.ts').createSyncService(store);
  await service.initialize({ revision: '0', observed: [] }); writes.length = 0;
  await act(async () => { renderer = create(render()); });
  t.after(() => act(() => renderer.unmount()));
  return {
    config: () => plain(state.values.snapshot.config), writes, errors, renderer, load,
    failWrites: () => { fail = true; },
    intervene: patch => { intervention = patch; },
    async remote(patch) { await act(async () => { await service.edit({ revision: state.revision, ...patch }); await reload(); }); },
    async removeStart(project) {
      await act(async () => renderer.root.findByType(load('client/rows.tsx').ProjectBlock).props.onRemove(project));
      await act(async () => { renderer.root.findByType(load('client/dialogs.tsx').RemoveProjectDialog).props.onConfirm(workspaces.map(w => w.ref.key)); await tick(); });
    },
    async removeFinish(ids) { await act(async () => { finishRemove({ removedWorkspaceIds: ids }); await tick(); }); },
    async deleteGroup(id) {
      await act(async () => { renderer.root.findAllByType(load('client/rows.tsx').GroupHeader).find(n => n.props.group.id === id).props.onDelete(id); await tick(); });
    },
  };
}

test('native removal preserves a concurrently added group and cleans all returned host-qualified workspace IDs in one write', async t => {
  const p = ref('host', 'p'), hidden = ref('host', 'hidden'), foreign = ref('other', 'hidden');
  const tint = { color: '#2563eb', icon: null };
  const s = await sidebar(t, { groups: [group('original', [p.key])], projects: [{ ref: p, displayName: 'Project' }],
    decorations: { ...emptyDecor(), workspaces: { [hidden.key]: tint, [foreign.key]: tint } } });
  await s.removeStart(p);
  await s.remote({ groups: { groups: [group('original', [p.key]), group('from-phone')], parents: {} } });
  const before = s.writes.length;
  await s.removeFinish([hidden.id]);
  assert.deepEqual(s.config().groups.groups.map(g => g.id), ['original', 'from-phone']);
  assert.deepEqual(s.config().groups.groups[0].projects, []);
  assert.deepEqual(s.config().decorations.workspaces, { [foreign.key]: tint });
  assert.equal(s.writes.length - before, 1);
  assert.deepEqual(s.errors, []);
});

test('deleting a group commits placement and decoration atomically', async t => {
  const s = await sidebar(t, { groups: [group('empty')], decorations: { ...emptyDecor(), groups: { empty: { color: '#2563eb', icon: null } } } });
  await s.deleteGroup('empty');
  assert.deepEqual(s.config().groups.groups, []);
  assert.deepEqual(s.config().decorations.groups, {});
  assert.equal(s.writes.length, 1);
  assert.deepEqual(s.errors, []);
});

test('a failed group deletion keeps its decoration', async t => {
  const tint = { color: '#2563eb', icon: null };
  const s = await sidebar(t, { groups: [group('empty')], decorations: { ...emptyDecor(), groups: { empty: tint } } });
  s.failWrites(); await s.deleteGroup('empty');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)); });
  assert.equal(s.config().groups.groups.length, 1);
  assert.deepEqual(s.config().decorations.groups, { empty: tint });
  assert.equal(s.writes.length, 0);
  assert.equal(s.errors.length, 1);
});

test('a group with only offline projects requires confirmation and counts saved members', async t => {
  const s = await sidebar(t, { groups: [group('offline', [ref('offline', 'p').key])] });
  await s.deleteGroup('offline');
  const dialog = s.renderer.root.findByType(s.load('client/dialogs.tsx').DeleteGroupDialog);
  assert.equal(dialog.props.count, 1);
  assert.equal(s.writes.length, 0);
  await act(async () => { dialog.props.onConfirm(); await tick(); });
  assert.deepEqual(s.config().groups.groups, []);
});

test('a revision conflict rebases group removal and decoration cleanup together without dropping a concurrent edit', async t => {
  const tint = { color: '#2563eb', icon: null };
  const s = await sidebar(t, { groups: [group('empty')], decorations: { ...emptyDecor(), groups: { empty: tint } } });
  s.intervene({ groups: { groups: [group('empty'), group('phone')], parents: {} },
    decorations: { ...emptyDecor(), groups: { empty: tint, phone: tint } } });
  await s.deleteGroup('empty');
  await act(async () => { await tick(); });
  assert.deepEqual(s.config().groups.groups.map(g => g.id), ['phone']);
  assert.deepEqual(s.config().decorations.groups, { phone: tint });
  assert.deepEqual(s.errors, []);
});
