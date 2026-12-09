const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, plain } = require('./helpers/plugin.cjs');

function harness() {
  let state = { hosts: [], projects: [], workspaces: [], agents: [] };
  // Match Paseo's connected-host collection filter, while individual lookups
  // continue reading the retained session regardless of connection status.
  const listed = kind => state[kind].filter(item => state.hosts.some(host =>
    host.serverId === item.hostId && host.status === 'online')).map(item => item.ref);
  const read = (kind, ref, select) => {
    const item = state[kind].find(item => item.ref.key === ref.key) ?? null;
    return item && select ? select(item) : item;
  };
  const sdk = {
    useHosts: () => state.hosts,
    useProjects: () => listed('projects'),
    useWorkspaces: () => listed('workspaces'),
    useAgents: () => listed('agents'),
    useProject: (ref, select) => read('projects', ref, select),
    useWorkspace: (ref, select) => read('workspaces', ref, select),
    useAgent: (ref, select) => read('agents', ref, select),
  };
  const load = createLoader({ '@getpaseo/plugin/client': sdk });
  const { NavigationCache } = load('client/navigation-cache.ts');
  const data = load('client/navigation-data.tsx');
  const cache = new NavigationCache();
  let output;
  let workspaceQuery = {};
  function Read() {
    const projects = data.useProjects({ orderBy: 'displayName' });
    const workspaces = data.useWorkspaces({ groupBy: item => item.project.key, orderBy: 'title', ...workspaceQuery });
    const agents = data.useAgents();
    output = {
      projects: projects.map(ref => ref.key),
      workspaces: plain(workspaces),
      agents: agents.map(ref => ref.key),
    };
    return React.createElement(React.Fragment, null,
      ...projects.map(ref => React.createElement(Project, { key: ref.key, reference: ref })),
      ...workspaces.flatMap(group => group.items.map(ref => React.createElement(Workspace, { key: ref.key, reference: ref }))),
      ...agents.map(ref => React.createElement(Agent, { key: ref.key, reference: ref })),
    );
  }
  function Project({ reference }) { return React.createElement('project', null, data.useProject(reference, item => item.displayName)); }
  function Workspace({ reference }) { return React.createElement('workspace', null, data.useWorkspace(reference, item => item.title)); }
  function Agent({ reference }) { return React.createElement('agent', null, data.useAgent(reference, item => item.title)); }
  const view = () => React.createElement(data.NavigationData, { cache }, React.createElement(Read));
  let tree;
  return {
    cache,
    update(next) { state = { ...state, ...next }; act(() => { if (tree) tree.update(view()); else tree = create(view()); }); },
    query(next) { workspaceQuery = next; act(() => tree.update(view())); },
    source: sdk,
    remount() { act(() => tree.unmount()); act(() => { tree = create(view()); }); },
    text: () => JSON.stringify(tree.toJSON()),
    output: () => plain(output),
    close() { act(() => tree.unmount()); },
  };
}
const host = (serverId, status = 'online') => ({ serverId, status, label: serverId });
function entity(kind, hostId, id, fields = {}) {
  return { hostId, ref: { kind, hostId, id, key: JSON.stringify([hostId, id]) }, ...fields };
}
const p = entity('project', 'a', 'p', { displayName: 'Project A' });
const w = entity('workspace', 'a', 'w', { title: 'Workspace A', project: p.ref });
const a = entity('agent', 'a', 'chat', { title: 'Chat A', workspace: w.ref });

test('offline retains full project/workspace/chat data, query results and remounted sidebar', () => {
  const h = harness();
  h.update({ hosts: [host('a')], projects: [p], workspaces: [w], agents: [a] });
  const before = h.text();
  const lists = h.output();
  h.update({ hosts: [host('a', 'offline')] });
  assert.deepEqual(h.source.useProjects(), []);
  assert.deepEqual(h.source.useWorkspaces(), []);
  assert.deepEqual(h.source.useAgents(), []);
  assert.equal(h.source.useProject(p.ref), p);
  assert.equal(h.source.useWorkspace(w.ref), w);
  assert.equal(h.source.useAgent(a.ref), a);
  assert.equal(h.text(), before);
  assert.deepEqual(h.output(), lists);
  h.remount();
  assert.equal(h.text(), before);
  h.close();
});

test('reconnect exposes the retained session, then applies committed renames and deletions immediately', () => {
  const h = harness();
  h.update({ hosts: [host('a')], projects: [p], workspaces: [w], agents: [a] });
  const before = h.text();
  h.update({ hosts: [host('a', 'offline')] });
  h.update({ hosts: [host('a', 'connecting')] });
  h.update({ hosts: [host('a')] });
  assert.equal(h.text(), before);
  const renamed = { ...p, displayName: 'Renamed project' };
  h.update({ projects: [renamed], workspaces: [{ ...w, title: 'Renamed workspace' }], agents: [] });
  assert.match(h.text(), /Renamed project/);
  assert.doesNotMatch(h.text(), /Chat A/);
  assert.match(h.text(), /Renamed workspace/);
  h.update({ projects: [], workspaces: [] });
  assert.deepEqual(h.output().projects, []);
  assert.deepEqual(h.output().workspaces, []);
  h.close();
});

test('online host keeps updating while another is offline; removing a host clears its cache', () => {
  const h = harness();
  const pb = entity('project', 'b', 'p', { displayName: 'Project B' });
  h.update({ hosts: [host('a'), host('b')], projects: [p, pb], workspaces: [w] });
  h.update({ hosts: [host('a', 'offline'), host('b')], projects: [p, { ...pb, displayName: 'Updated B' }] });
  assert.match(h.text(), /Project A/);
  assert.match(h.text(), /Workspace A/);
  assert.match(h.text(), /Updated B/);
  h.update({ projects: [p] });
  assert.doesNotMatch(h.text(), /Updated B/);
  assert.match(h.text(), /Project A/);
  h.update({ hosts: [host('b')] });
  assert.doesNotMatch(h.text(), /Project A|Workspace A/);
  h.close();
});

test('a fresh installation starts empty; clearing the cache releases all entity data', () => {
  const h = harness();
  h.update({ hosts: [host('a', 'offline')] });
  assert.deepEqual(h.output().projects, []);
  h.update({ hosts: [host('a')], projects: [p], workspaces: [w], agents: [a] });
  act(() => h.cache.clear());
  assert.deepEqual(h.output().projects, []);
  assert.deepEqual(h.output().agents, []);
  assert.deepEqual(h.output().workspaces, []);
  h.close();
});

test('offline queries still filter, sort and regroup cached snapshots, with host-qualified IDs', () => {
  const h = harness();
  const pb = entity('project', 'b', 'p', { displayName: 'Project B' });
  const wb = entity('workspace', 'b', 'w', { title: 'B workspace', project: pb.ref, pinnedAt: '2026-01-01' });
  const wa = { ...w, title: 'A workspace', pinnedAt: null };
  h.update({ hosts: [host('a'), host('b')], projects: [p, pb], workspaces: [wb, wa] });
  h.update({ hosts: [host('a', 'offline'), host('b', 'offline')] });
  h.query({ hosts: ['b'], where: item => !!item.pinnedAt });
  assert.equal(h.output().workspaces.length, 1);
  assert.deepEqual(h.output().workspaces[0].items, [wb.ref]);
  assert.doesNotMatch(h.text(), /A workspace/);
  h.query({ groupBy: () => ['all', 'all'], orderBy: ['title', 'desc'] });
  assert.equal(h.output().workspaces.length, 1);
  assert.deepEqual(h.output().workspaces[0].items, [wb.ref, wa.ref]);
  assert.match(h.text(), /A workspace/);
  h.close();
});

test('an empty online directory clears offline rows immediately and cannot resurrect them on disconnect', () => {
  const h = harness();
  h.update({ hosts: [host('a')], projects: [p], workspaces: [w], agents: [a] });
  h.update({ hosts: [host('a', 'offline')] });
  h.update({ hosts: [host('a')], projects: [], workspaces: [], agents: [] });
  const empty = { projects: [], workspaces: [], agents: [] };
  assert.deepEqual(h.output(), empty);
  h.update({ hosts: [host('a', 'offline')] });
  h.remount();
  assert.deepEqual(h.output(), empty);
  h.close();
});
