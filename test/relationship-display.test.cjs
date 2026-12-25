const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme } = require('./helpers/plugin.cjs');
const ref = (hostId, id) => ({ hostId, id, key: JSON.stringify([hostId, id]) });
const textOf = node => typeof node === 'string' ? node : (node?.children ?? []).map(textOf).join(' ');

test('relation rows honor branch/chat titles, metadata, color, timestamp and host while preserving agent titles for multiple roots', async t => {
  const workspace = ref('remote', 'w'), agent = ref('remote', 'a'), other = ref('remote', 'b');
  const load = createLoader({
    'client/chat-title.tsx': { useChatTitle: () => 'Working chat' },
    '@getpaseo/plugin/client': {
      useWorkspaces: () => [workspace], useAgents: () => [agent, other],
      useAgent: (ref, select) => select({ title: ref.id === 'a' ? 'Agent title' : 'Other agent', workspace, indicator: 'done' }),
      useWorkspace: (_, select) => select({ name: 'Workspace', title: 'Workspace title', branch: 'feature/test',
        projectDisplayName: 'Project', directory: '/remote/project', labels: ['review'], indicator: 'done',
        statusEnteredAt: new Date().toISOString(), indicatorLabel: 'Ready' }),
    },
  });
  const { LookContext, lookFrom, DEFAULT_APPEARANCE } = load('client/look.tsx');
  const { DecorationsContext } = load('client/decor.tsx');
  const { RelationshipsList } = load('client/relationships.tsx');
  let appearance = { ...DEFAULT_APPEARANCE, workspaceTitle: 'branch', showLabels: true, showBranch: true, rowTrailing: 'timestamp' };
  const model = load('client/relationship-model.ts').agentRelationships([{ key: 'w:' + workspace.key, items: [agent] }]);
  const sidebar = { model, view: { theme, layout: { compact: false }, active: {} }, highlighted: new Set(), register() {}, refresh() {}, hover() {} };
  const render = () => React.createElement(LookContext.Provider, { value: lookFrom(appearance) },
    React.createElement(DecorationsContext.Provider, { value: { get: () => ({ color: '#123456', icon: null }) } },
      React.createElement(RelationshipsList, { sidebar, hostLabel: () => 'Remote host' })));
  let renderer;
  await act(async () => { renderer = create(render()); });
  t.after(() => act(() => renderer.unmount()));
  assert.match(textOf(renderer.toJSON()), /feature\/test/);
  assert.match(textOf(renderer.toJSON()), /review/);
  assert.match(textOf(renderer.toJSON()), /Remote host/);
  assert.equal(renderer.root.findAllByType('Text').some(n => n.props.children === 'Agent title'), false);
  assert.ok(renderer.root.findAllByType('Text').some(n => n.props.children === 'feature/test' &&
    n.props.style.flat(Infinity).some(s => s?.color === '#123456')));
  assert.equal(renderer.root.findAllByType(load('client/rows.tsx').TimeAgo).length, 1);
  appearance = { ...appearance, workspaceTitle: 'chat' };
  await act(async () => renderer.update(render()));
  assert.match(textOf(renderer.toJSON()), /Working chat/);
  assert.match(textOf(renderer.toJSON()), /feature\/test/);
  model.byWorkspace.set(workspace.key, [agent, other]);
  model.agents.set(other.key, other); model.workspaces.set(other.key, workspace.key); model.rootOf.set(other.key, other);
  await act(async () => renderer.update(render()));
  assert.match(textOf(renderer.toJSON()), /Agent title/);
  assert.match(textOf(renderer.toJSON()), /Other agent/);
  assert.doesNotMatch(textOf(renderer.toJSON()), /Working chat/);
});

test('visibility accounts for nested groups, host folds, subprojects and pinned rows', () => {
  const load = createLoader();
  const { relationshipWorkspaceVisible: visible } = load('client/relationship-visibility.ts');
  const { sidebarLayout } = load('client/model.ts');
  const project = ref('remote', 'p'), child = ref('remote', 'child'), workspace = ref('remote', 'w');
  const groups = [{ id: 'root', name: 'Root', projects: [] }, { id: 'nested', name: 'Nested', parentId: 'root', projects: [project.key] }];
  const parents = { [child.key]: project.key };
  const input = { pinned: new Set(), workspaceProjects: new Map([[workspace.key, child.key]]), collapsed: new Set(),
    layout: sidebarLayout(groups, parents, [project.key, child.key]), parents, groups, groupByHost: true, ungroupedKeyOf: () => 'u:remote' };
  assert.equal(visible(workspace.key, input), true);
  for (const fold of ['g:root', 'g:nested', 'h:["nested","remote"]', `p:${project.key}`, `p:${child.key}`]) {
    input.collapsed = new Set([fold]); assert.equal(visible(workspace.key, input), false, fold);
    input.pinned.add(workspace.key); assert.equal(visible(workspace.key, input), true, 'pinned overrides ' + fold); input.pinned.clear();
  }
  input.collapsed = new Set(['h:["nested","remote"]']);
  groups[1].groupByHost = false;
  assert.equal(visible(workspace.key, input), true, 'flat group ignores saved host folds');
  groups[1].groupByHost = true;
  assert.equal(visible(workspace.key, { ...input, groupByHost: false }), false, 'local grouping honors host folds');
});

test('rail gutter is measured synchronously, retained while hidden and restored on remount', async () => {
  const load = createLoader({ 'react-native': { Platform: { OS: 'web' } } });
  const { useRelationshipRail, clearLaneCountCache } = load('client/relationship-rail.tsx');
  clearLaneCountCache();
  const families = [{ parent: ref('h', 'a'), children: [ref('h', 'b')] }, { parent: ref('h', 'c'), children: [ref('h', 'd')] }];
  let height = 300, api;
  const content = { current: { getBoundingClientRect: () => ({ top: 0, width: 300, height }) } }, scroll = { current: null };
  const nodes = [20, 200, 80, 260].map(top => ({ getBoundingClientRect: () => ({ top, width: 200, height: 24 }) }));
  const keys = families.flatMap(f => [f.parent.key, f.children[0].key]);
  const gutters = [];
  function Hook() {
    api = useRelationshipRail(families, content, scroll, { layoutKey: 'nested-host-layout', hasVisibleFamily: true });
    gutters.push(api.gutterExtra);
    React.useLayoutEffect(() => { keys.forEach((key, index) => api.register(key, nodes[index])); api.refreshSync(); }, []);
    return null;
  }
  let renderer;
  await act(async () => { renderer = create(React.createElement(Hook)); });
  assert.ok(gutters.every(width => width > 0));
  const measured = api.gutterExtra; assert.equal(api.laneCount, 2);
  await act(async () => { height = 0; api.onContentLayout(0, 0); api.refreshSync(); });
  assert.equal(api.gutterExtra, measured);
  await act(async () => renderer.unmount());
  gutters.length = 0; height = 300;
  await act(async () => { renderer = create(React.createElement(Hook)); });
  assert.equal(gutters[0], measured);
  await act(async () => renderer.unmount());
});
