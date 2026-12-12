const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme } = require('./helpers/plugin.cjs');
const ref = { kind: 'workspace', hostId: 'remote', id: 'w', key: '["remote","w"]' };
const text = node => typeof node === 'string' ? node : (node?.children ?? []).map(text).join(' ');
const flatten = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean));

function harness(initial = {}, appearance = {}, globals = {}) {
  let workspace = { ref, name: 'Folder', title: 'Workspace title', branch: 'feature/test',
    labels: [], directory: '/remote/project', indicator: 'done', indicatorLabel: null,
    diffStat: { additions: 4, deletions: 2 }, statusEnteredAt: '2026-01-01T00:00:00Z', ...initial };
  let chatTitle = 'Remote chat';
  const opened = [], menus = [], relations = [], hovered = [];
  const load = createLoader({
    '@getpaseo/plugin/client': { useWorkspace: (_, select) => workspace && select(workspace) },
    'client/chat-title.tsx': { useChatTitle: () => chatTitle },
  }, globals);
  const { WorkspaceRow, TimeAgo } = load('client/rows.tsx');
  const { LookContext, lookFrom, DEFAULT_APPEARANCE } = load('client/look.tsx');
  const { DecorationsContext } = load('client/decor.tsx');
  const view = { theme, layout: { compact: false, platform: 'web' }, active: {},
    navigation: { openWorkspace: r => opened.push(r) } };
  let props = { reference: ref, indent: 24, view, onMenu: r => menus.push(r) };
  let look = { ...DEFAULT_APPEARANCE, ...appearance };
  const render = () => React.createElement(LookContext.Provider, { value: lookFrom(look) },
    React.createElement(DecorationsContext.Provider, { value: { get: () => ({ color: '#123456', icon: null }) } },
      React.createElement(WorkspaceRow, props)));
  let tree;
  act(() => { tree = create(render()); });
  return {
    tree, TimeAgo, opened, menus, relations, hovered,
    update({ item, settings, row, chat } = {}) {
      if (item !== undefined) workspace = item === null ? null : { ...workspace, ...item };
      if (settings) look = { ...look, ...settings };
      if (row) props = { ...props, ...row };
      if (chat !== undefined) chatTitle = chat;
      act(() => tree.update(render()));
    },
    root: () => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel?.startsWith('Open ')),
    close() { act(() => tree.unmount()); },
  };
}

test('workspace row switches title/branch/chat with fallbacks, prefix, diff and selection', () => {
  const h = harness({}, { showBranch: true, rowTrailing: 'diff' });
  assert.match(text(h.tree.toJSON()), /Workspace title/);
  assert.match(text(h.tree.toJSON()), /feature\/test/);
  assert.match(text(h.tree.toJSON()), /\+.*4.*−.*2/);
  h.update({ settings: { workspaceTitle: 'branch' } });
  assert.equal(h.tree.root.findAllByType('Text').filter(n => n.props.children === 'feature/test').length, 1);
  h.update({ item: { branch: null } });
  assert.match(text(h.tree.toJSON()), /Workspace title/);
  h.update({ settings: { workspaceTitle: 'chat' }, row: { projectPrefix: 'Project' } });
  assert.match(text(h.tree.toJSON()), /Project: Remote chat/);
  h.update({ chat: null });
  assert.match(text(h.tree.toJSON()), /Project: Workspace title/);
  h.update({ item: { title: null } });
  assert.match(text(h.tree.toJSON()), /Project: Folder/);
  h.update({ row: { view: { theme, layout: { compact: false, platform: 'web' }, active: { workspace: ref }, navigation: {} } } });
  assert.equal(h.root().props.accessibilityState.selected, true);
  assert.equal(flatten(h.root().props.style).backgroundColor, theme.colors.border);
  const name = h.tree.root.findAllByType('Text').find(n => n.props.children === 'Project: Folder');
  assert.equal(flatten(name.props.style).color, '#123456');
  h.close();
});

test('workspace row opens its own host-qualified workspace and menu, or delegates relation navigation', () => {
  const h = harness();
  act(() => h.root().props.onPress());
  assert.deepEqual(h.opened, [ref]);
  const menu = h.tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === 'Actions for Workspace title');
  act(() => menu.props.onPress());
  assert.deepEqual(h.menus, [ref]);
  h.update({ row: { relation: { key: 'agent', highlighted: true,
    open: () => h.relations.push('open'), onHover: value => h.hovered.push(value), trailing: null } } });
  act(() => { h.root().props.onPress(); h.root().props.onHoverIn(); h.root().props.onHoverOut(); });
  assert.deepEqual(h.relations, ['open']);
  assert.deepEqual(h.hovered, [true, false]);
  assert.equal(h.opened.length, 1);
  h.close();
});

test('compact creation opens the owning remote project without opening the workspace', () => {
  const project = { kind: 'project', hostId: 'remote', id: 'p', key: '["remote","p"]' };
  const h = harness({ project, projectDisplayName: 'Remote project' });
  const created = [];
  h.update({ row: { projectPrefix: 'Remote project', onCreateWorkspace: ref => created.push(ref) } });
  const button = h.tree.root.findAllByType('Pressable').find(n =>
    n.props.accessibilityLabel === 'New workspace in Remote project' &&
    n.findAllByType('Icon').some(icon => icon.props.name === 'FolderPlus'));
  assert.ok(button);
  assert.match(button.props.accessibilityLabel, /Remote project/);
  act(() => button.props.onPress());
  assert.deepEqual(created, [project]);
  assert.deepEqual(h.opened, []);
  h.update({ row: { projectPrefix: undefined } });
  assert.equal(h.tree.root.findAllByType('Icon').filter(icon => icon.props.name === 'FolderPlus').length, 0);
  h.close();
});

test('row action controls remain mounted on hover and stay visible on compact layouts', () => {
  const h = harness();
  const controls = () => h.tree.root.findAllByType('View').find(n => flatten(n.props.style).position === 'absolute' &&
    flatten(n.props.style).right === 0 && flatten(n.props.style).flexDirection === 'row');
  assert.equal(flatten(controls().props.style).opacity, 0);
  const menu = h.tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === 'Actions for Workspace title');
  act(() => h.root().props.onHoverIn());
  assert.equal(flatten(controls().props.style).opacity, 1);
  act(() => menu.props.onHoverIn());
  assert.equal(flatten(controls().props.style).opacity, 1);
  act(() => h.root().props.onHoverOut());
  assert.ok(h.tree.root.findAllByType('Pressable').includes(menu));
  h.update({ row: { view: { theme, layout: { compact: true, platform: 'web' }, active: {}, navigation: {} } } });
  assert.equal(flatten(controls().props.style).opacity, 1);
  h.close();
});

test('timestamp rendering updates its age and releases the refresh subscription on unmount', () => {
  let now = Date.parse('2026-01-01T00:02:00Z'), refresh, released = false;
  class Clock extends Date { static now() { return now; } }
  const h = harness({}, { rowTrailing: 'timestamp' }, {
    Date: Clock, setInterval: callback => { refresh = callback; return 42; },
    clearInterval: id => { assert.equal(id, 42); released = true; },
  });
  assert.equal(h.tree.root.findAllByType(h.TimeAgo).length, 1);
  assert.match(text(h.tree.toJSON()), /2m/);
  now += 60_000;
  act(() => refresh());
  assert.match(text(h.tree.toJSON()), /3m/);
  h.close();
  assert.equal(released, true);
});

test('compact project rows preserve workspace sorting, filtering, prefixes and nested child visibility', () => {
  const project = { kind: 'project', hostId: 'remote', id: 'p', key: '["remote","p"]' };
  const item = (id, name, extra = {}) => ({ ref: { ...ref, id, key: id }, project, name,
    pinnedAt: null, background: false, archivingAt: null, indicator: 'done', ...extra });
  const workspaces = [item('z', 'Zebra'), item('pinned', 'Pinned', { pinnedAt: 'now' }),
    item('a', 'Alpha'), item('background', 'Hidden', { background: true }), item('archived', 'Archived', { archivingAt: 'now' })];
  const load = createLoader({ '@getpaseo/plugin/client': {
    useProject: (_, select) => select({ displayName: 'Project' }),
    useWorkspaces: query => {
      const items = workspaces.filter(query.where);
      if (query.groupBy) return [];
      if (query.orderBy === 'name') items.sort((a, b) => a.name.localeCompare(b.name));
      return items.map(item => item.ref);
    },
  } });
  const { ProjectBlock } = load('client/rows.tsx');
  const { DragProvider } = load('client/drag.tsx');
  const drag = { register() {}, recentlyDropped: () => false };
  const { LookContext, lookFrom, DEFAULT_APPEARANCE } = load('client/look.tsx');
  let closed = false;
  const render = () => React.createElement(DragProvider, { value: drag }, React.createElement(LookContext.Provider, { value: lookFrom({ ...DEFAULT_APPEARANCE,
    compactProjects: true, showPinned: true, showBackground: false, workspaceSort: 'name' }) },
  React.createElement(ProjectBlock, {
    reference: project, groupId: 'g', nested: false, subProjects: ['nested'], collapsed: closed,
    view: { theme, active: {}, layout: { compact: false, platform: 'web' }, navigation: {} }, onToggle() {}, onMenu() {},
    renderWorkspace: (reference, indent, prefix, index) => React.createElement('workspace', { key: reference.key, reference, indent, prefix, index }),
  }, React.createElement('nested-project'))));
  let tree;
  act(() => { tree = create(render()); });
  const rows = tree.root.findAllByType('workspace');
  assert.deepEqual(rows.map(row => row.props.reference.id), ['a', 'z']);
  assert.deepEqual(rows.map(row => [row.props.indent, row.props.prefix, row.props.index]), [[0, 'Project', 0], [0, 'Project', 1]]);
  assert.equal(tree.root.findAllByType('nested-project').length, 1);
  closed = true;
  act(() => tree.update(render()));
  assert.equal(tree.root.findAllByType('workspace').length, 0);
  assert.equal(tree.root.findAllByType('nested-project').length, 0);
  act(() => tree.unmount());
});

test('workspace metadata uses the owning host label catalog and preserves uncatalogued labels', () => {
  const load = createLoader({ '@tanstack/react-query': {
    useQuery: options => {
      assert.deepEqual([...options.queryKey], ['project-groups', 'labels', 'remote']);
      return { data: { labels: [{ name: 'review', color: 'blue' }] } };
    },
  } });
  const { MetaLine } = load('client/rows.tsx');
  let tree;
  act(() => { tree = create(React.createElement(MetaLine, {
    hostId: 'remote', branch: 'feature/test', labels: ['Review', 'Unknown'], theme,
  })); });
  assert.match(text(tree.toJSON()), /feature\/test.*Review.*Unknown/);
  const labels = tree.root.findAllByType('Text');
  assert.equal(flatten(labels.find(n => n.props.children === 'Review').props.style).color, '#39649e');
  assert.equal(flatten(labels.find(n => n.props.children === 'Unknown').props.style).color, theme.colors.foregroundMuted);
  act(() => tree.unmount());
});
