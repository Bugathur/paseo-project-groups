const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme } = require('./helpers/plugin.cjs');
const ref = (hostId, id) => ({ hostId, id, key: JSON.stringify([hostId, id]) });

test('children spawned from hidden same-workspace tabs attach to the visible root and selection resolves to it', () => {
  const { agentRelationships, activeFamily } = createLoader()('client/relationship-model.ts');
  const a = ref('one', 'a'), tab = ref('one', 'tab'), c = ref('two', 'child');
  const model = agentRelationships([
    { key: 'w:' + ref('one', 'same').key, items: [a, tab] },
    { key: 'w:' + ref('two', 'same').key, items: [c] },
    { key: 'a:' + a.key, items: [tab] }, { key: 'a:' + tab.key, items: [c] },
  ]);
  assert.equal(model.agents.has(tab.key), false);
  assert.equal(model.parents.get(c.key).key, a.key);
  assert.equal(activeFamily(model, tab.key).parent.key, a.key);
});

test('deep chains and cycles never overflow the stack or hide agents', () => {
  const { relationshipRows, agentRelationships } = createLoader()('client/relationship-model.ts');
  const agents = new Map(), parents = new Map(), children = new Map();
  for (let i = 0; i < 12000; i++) {
    const agent = ref('one', String(i)); agents.set(agent.key, agent);
    if (i) { const previous = ref('one', String(i - 1)); parents.set(agent.key, previous); children.set(previous.key, [agent]); }
  }
  const rows = relationshipRows({ agents, parents, children });
  assert.equal(rows.length, 12000);
  assert.ok(rows.every(row => row.guides.length <= 3));
  const a = ref('one', 'a'), b = ref('one', 'b');
  const cyclic = agentRelationships([{ key: 'w:w', items: [a, b] }, { key: 'a:' + a.key, items: [b] }, { key: 'a:' + b.key, items: [a] }]);
  assert.equal(relationshipRows(cyclic).length, 2);
});

test('a multi-root workspace registers both roots and removes stale root registrations', async t => {
  const registered = new Map();
  const load = createLoader({ 'client/rows.tsx': { WorkspaceRow: () => React.createElement('WorkspaceRow') } });
  const { RelationshipWorkspace } = load('client/relationships.tsx');
  const a = ref('host', 'a'), b = ref('host', 'b'), workspace = ref('host', 'workspace');
  const model = { byWorkspace: new Map([[workspace.key, [a, b]]]), parents: new Map(), children: new Map([[a.key, [b]], [b.key, [a]]]), rootOf: new Map() };
  const sidebar = { model, view: { active: {}, navigation: {}, theme }, highlighted: new Set(), refresh() {},
    register(key, node) { if (node) registered.set(key, node); else registered.delete(key); } };
  const render = () => React.createElement(RelationshipWorkspace, { reference: workspace, indent: 0, sidebar, onMenu() {} });
  let renderer;
  await act(async () => { renderer = create(render(), { createNodeMock: () => ({}) }); });
  t.after(() => act(() => renderer.unmount()));
  assert.deepEqual([...registered.keys()], [a.key, b.key]);
  model.byWorkspace.set(workspace.key, [b]);
  await act(async () => renderer.update(render()));
  assert.deepEqual([...registered.keys()], [b.key]);
});
