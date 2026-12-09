const { assert, test, textOf, makeHarness, sampleCrossProjectData } = require('./helpers/sidebar.cjs');

test('native sidebar renders SDK projects and workspaces even before the separate host summary is available', t => {
  const data = sampleCrossProjectData();
  const h = makeHarness({ ...data, hosts: [], platform: 'ios', locale: 'en',
    appearance: { groupByHost: false, compactProjects: false } });
  const tree = h.mount();
  t.after(() => h.unmount());
  const rows = tree.root.findAllByType(h.load('client/rows.tsx').ProjectBlock);
  assert.equal(rows.length, data.projects.length);
  const content = textOf(tree.toJSON());
  for (const workspace of data.workspaces) assert.ok(content.includes(workspace.title), workspace.title);
  assert.doesNotMatch(content, /Drag projects here/);
});

test('native sidebar does not discard another host catalog when the host summary is incomplete', t => {
  const data = sampleCrossProjectData();
  const h = makeHarness({ ...data, hosts: [{ serverId: 'host-a', label: 'MacBook', status: 'online' }],
    platform: 'ios', locale: 'en', appearance: { groupByHost: true, compactProjects: true } });
  const tree = h.mount();
  t.after(() => h.unmount());
  const rows = tree.root.findAllByType(h.load('client/rows.tsx').ProjectBlock);
  assert.equal(rows.length, data.projects.length);
  assert.ok(textOf(tree.toJSON()).includes('MOM 权限工作台'));
});
