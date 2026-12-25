const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme, ready, plain } = require('./helpers/plugin.cjs');
const ref = (kind, id) => ({ kind, hostId: 'host', id, key: JSON.stringify(['host', id]) });
const text = node => typeof node === 'string' ? node : (node?.children ?? []).map(text).join(' ');
const project = ref('project', 'p'), workspace = ref('workspace', 'w');

test('host grouping toggles independently, remembers folded hosts and resets to the device default', async t => {
  const groups = [{ id: 'a', name: 'First', projects: [], groupByHost: true },
    { id: 'b', name: 'Second', parentId: 'a', projects: [project.key] }];
  const h = await sidebar(t, { groups });
  await h.press('Second: flat list (default). Group by host.');
  assert.equal(h.config().groups.groups[1].groupByHost, true);
  await h.press('Host');
  assert.doesNotMatch(text(h.renderer.toJSON()), /Workspace/);
  await h.press('Second: grouped by host (override). Switch to a flat list.');
  assert.match(text(h.renderer.toJSON()), /Workspace/);
  assert.equal(h.config().groups.groups[1].groupByHost, false);
  await h.press('Second: flat list (override). Group by host.');
  assert.doesNotMatch(text(h.renderer.toJSON()), /Workspace/);
  await h.press('Actions for Second');
  await h.press('Use default host grouping');
  assert.deepEqual(h.config().groups.groups, groups);
  assert.match(text(h.renderer.toJSON()), /Workspace/);
});

async function sidebar(t, { groups = [], parents = {}, status = 'ready', projectIds } = {}) {
  let config = { groups: { groups, parents }, decorations: { groups: {}, projects: {}, workspaces: {} } };
  let collapsed = [], configRevision = 0, layoutRevision = 0, currentStatus = status, renderer;
  let reloads = 0, resets = 0, rpcCalls = 0, responder;
  const savedLayouts = [], savedConfigurations = [], scrolls = [], opened = [], timers = new Map();
  const projects = [{ ref: project, hostId: 'host', displayName: 'Project', rootPath: '/project' }];
  const workspaces = [{ ref: workspace, hostId: 'host', project, name: 'Workspace', title: 'Workspace',
    indicator: 'done', status: 'done', labels: [], pinnedAt: null, background: false, archivingAt: null }];
  const query = (items, q = {}) => {
    const filtered = items.filter(q.where ?? (() => true));
    if (!q.groupBy) return filtered.map(item => item.ref);
    const result = new Map();
    for (const item of filtered) {
      const grouping = q.groupBy(item);
      for (const key of typeof grouping === 'string' ? [grouping] : grouping) {
        if (!result.has(key)) result.set(key, { key, items: [] });
        result.get(key).items.push(item.ref);
      }
    }
    return [...result.values()];
  };
  let load;
  const render = () => React.createElement(load('client/view.tsx').GroupsView, {
    theme, layout: { compact: true, platform: 'ios' }, active: {}, dismiss() {},
    navigation: { openWorkspace: r => opened.push(r), openProject: r => opened.push(r), openAgent() {} },
  });
  const rerender = () => renderer?.update(render());
  const configurationState = () => currentStatus === 'ready' ? ready(String(configRevision), config, {
    save: async next => { config = plain(next); configRevision++; savedConfigurations.push(config); rerender(); return true; },
  }) : { status: currentStatus, error: 'Bad configuration', reload: async () => { reloads++; }, reset: async () => { resets++; } };
  load = createLoader({
    'react-native': { PanResponder: { create: handlers => { responder = handlers; return { panHandlers: handlers }; } } },
    'client/sync-settings.tsx': {
      SyncCache: () => null,
      useSyncedConfiguration: () => ({ configState: configurationState(),
        groupsState: { ...configurationState(), values: config.groups },
        decorationsState: { ...configurationState(), values: config.decorations } }),
    },
    '@getpaseo/plugin/client': {
      useSettings: doc => doc.id === 'layout' ? ready(String(layoutRevision), { collapsed }, {
        save: async next => { collapsed = [...next.collapsed]; layoutRevision++; savedLayouts.push(collapsed); rerender(); return true; },
      }) : ready('appearance', doc.schema.parse(doc.id === 'appearance' ? { groupByHost: false, compactProjects: false } : {})),
      useHosts: () => [{ serverId: 'host', label: 'Host', status: 'online' }],
      useProjects: q => query(projects, q), useWorkspaces: q => query(workspaces, q),
      useProject: (r, select) => { const p = projects.find(p => p.ref.key === r.key); return p ? select(p) : null; },
      useWorkspace: (r, select) => { const w = workspaces.find(w => w.ref.key === r.key); return w ? select(w) : null; },
      useRpc: () => async () => { rpcCalls++; return projectIds ? projectIds() : { serverId: 'host', projectIds: ['p'] }; },
    },
  }, {
    setTimeout: (callback, delay) => {
      if (delay !== 3000 && delay !== 30000) return setTimeout(callback, delay);
      const id = {}; timers.set(id, { callback, delay }); return id;
    },
    clearTimeout: id => { if (!timers.delete(id)) clearTimeout(id); },
  });
  const labelOf = element => {
    if (!element || typeof element !== 'object') return '';
    if (element.props?.accessibilityLabel) return element.props.accessibilityLabel;
    return React.Children.toArray(element.props?.children).map(labelOf).find(Boolean) ?? '';
  };
  await act(async () => { renderer = create(render(), {
    createNodeMock: element => {
      if (element.type === 'ScrollView') return { scrollTo: value => scrolls.push(plain(value)) };
      const label = labelOf(element);
      const y = label === 'Collapse First' ? 100 : label === 'Collapse Second' ? 300 : label === 'Collapse Project' ? 140 : 900;
      const viewport = element.props.onPanResponderGrant || element.props.collapsable === false;
      return { measureInWindow: done => done(0, viewport ? 0 : y, 300, viewport ? 600 : 32) };
    },
  }); });
  t.after(() => act(() => renderer.unmount()));
  return {
    renderer, savedLayouts, savedConfigurations, scrolls, opened,
    config: () => config, collapsed: () => collapsed,
    reloads: () => reloads, resets: () => resets, rpcCalls: () => rpcCalls,
    async press(label) {
      await act(async () => {
        const button = renderer.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);
        assert.ok(button, label); await button.props.onPress();
      });
    },
    async status(next) { currentStatus = next; await act(async () => rerender()); },
    async drag(label, y) {
      await act(async () => {
        responder.onStartShouldSetPanResponderCapture();
        const row = renderer.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);
        assert.ok(row, label);
        let parent = row.parent;
        while (parent && !parent.props.onStartShouldSetResponderCapture) parent = parent.parent;
        assert.ok(parent, 'draggable row capture');
        parent.props.onStartShouldSetResponderCapture(); row.props.onLongPress();
        const gesture = { dx: 0, dy: 20, moveY: y };
        assert.equal(responder.onMoveShouldSetPanResponderCapture({}, gesture), true);
        responder.onPanResponderGrant({}, gesture);
      });
    },
    async release(commit = true) {
      await act(async () => commit ? responder.onPanResponderRelease() : responder.onPanResponderTerminate());
    },
    async fire(delay) {
      await act(async () => { for (const [id, timer] of [...timers]) if (timer.delay === delay) {
        timers.delete(id); await timer.callback();
      } });
    },
  };
}

test('sidebar renders loading, error and invalid configuration states with reload/reset recovery', async t => {
  const h = await sidebar(t, { status: 'loading' });
  assert.match(text(h.renderer.toJSON()), /Loading groups/);
  await h.status('error');
  assert.match(text(h.renderer.toJSON()), /Bad configuration/);
  await h.press('Reload'); assert.equal(h.reloads(), 1);
  await h.status('invalid');
  await h.press('Reset groups'); assert.equal(h.resets(), 1);
  await h.status('ready');
  assert.match(text(h.renderer.toJSON()), /Workspace/);
});

test('toolbar collapse/expand persists folds; switching project/relation mode resets scroll and restores rows', async t => {
  const h = await sidebar(t, { groups: [{ id: 'g', name: 'Group', projects: [project.key] }] });
  await h.press('Collapse all');
  assert.ok(h.collapsed().includes('g:g'));
  assert.ok(h.collapsed().includes(`p:${project.key}`));
  assert.doesNotMatch(text(h.renderer.toJSON()), /Workspace/);
  await h.press('Expand all');
  assert.deepEqual(h.collapsed(), []);
  assert.match(text(h.renderer.toJSON()), /Workspace/);
  await h.press('By relation');
  assert.match(text(h.renderer.toJSON()), /No agents to display/);
  assert.deepEqual(h.scrolls.at(-1), { y: 0, animated: false });
  await h.press('By project');
  assert.match(text(h.renderer.toJSON()), /Workspace/);
  assert.equal(h.savedLayouts.length, 2);
});

test('project menu moves a project through the rendered group chooser and reveals its destination', async t => {
  const h = await sidebar(t, { groups: [
    { id: 'one', name: 'First', projects: [project.key] }, { id: 'two', name: 'Second', projects: [] },
  ] });
  await h.press('Actions for Project');
  await h.press('Move to group');
  await h.press('Second');
  assert.deepEqual(h.config().groups.groups.find(g => g.id === 'one').projects, []);
  assert.deepEqual(h.config().groups.groups.find(g => g.id === 'two').projects, [project.key]);
  assert.ok(!h.collapsed().includes('g:two'));
  assert.match(text(h.renderer.toJSON()), /Workspace/);
});

test('group menu moves a nested group to top level without changing project membership', async t => {
  const h = await sidebar(t, { groups: [
    { id: 'parent', name: 'Parent', projects: [] },
    { id: 'child', name: 'Child', projects: [project.key], parentId: 'parent' },
  ] });
  await h.press('Actions for Child');
  await h.press('Move to top level');
  const child = h.config().groups.groups.find(g => g.id === 'child');
  assert.equal(child.parentId, null);
  assert.deepEqual(child.projects, [project.key]);
});

test('missing parent is removed only after the owning daemon confirms absence', async t => {
  const missing = ref('project', 'missing');
  const h = await sidebar(t, { groups: [{ id: 'g', name: 'Group', projects: [missing.key] }],
    parents: { [project.key]: missing.key } });
  assert.equal(h.rpcCalls(), 0);
  assert.equal(h.config().groups.parents[project.key], missing.key);
  await h.fire(3000);
  assert.equal(h.rpcCalls(), 1);
  assert.equal(h.config().groups.parents[project.key], undefined);
  assert.ok(h.config().groups.groups[0].projects.includes(project.key));
});

test('failed or foreign-host parent verification preserves nesting and retries after a failure', async t => {
  const missing = ref('project', 'missing');
  let attempt = 0;
  const h = await sidebar(t, { groups: [{ id: 'g', name: 'Group', projects: [missing.key] }],
    parents: { [project.key]: missing.key }, projectIds: () => {
      if (attempt++ === 0) throw new Error('offline');
      return { serverId: 'different-host', projectIds: [] };
    } });
  await h.fire(3000);
  assert.equal(h.config().groups.parents[project.key], missing.key);
  assert.equal(h.savedConfigurations.length, 0);
  await h.fire(30000); await h.fire(3000);
  assert.equal(h.rpcCalls(), 2);
  assert.equal(h.config().groups.parents[project.key], missing.key);
});

test('dragging a project renders its ghost and destination box, locks scrolling and commits the group move', async t => {
  const h = await sidebar(t, { groups: [
    { id: 'one', name: 'First', projects: [project.key] }, { id: 'two', name: 'Second', projects: [] },
  ] });
  await h.drag('Collapse Project', 316);
  assert.equal(h.renderer.root.findByType('ScrollView').props.scrollEnabled, false);
  const ghost = h.renderer.root.findByType('AnimatedView');
  assert.match(text(ghost), /Project/);
  const box = h.renderer.root.findAllByType('View').find(n => n.props.style?.borderWidth === 1.5);
  assert.ok(box);
  assert.equal(box.props.style.top, 300);
  assert.equal(box.props.style.height, 32);
  await h.release();
  assert.deepEqual(h.config().groups.groups.find(g => g.id === 'one').projects, []);
  assert.deepEqual(h.config().groups.groups.find(g => g.id === 'two').projects, [project.key]);
  assert.equal(h.renderer.root.findAllByType('AnimatedView').length, 0);
  assert.equal(h.renderer.root.findByType('ScrollView').props.scrollEnabled, true);
});

test('group drag renders the insertion line and cancellation removes overlays without saving', async t => {
  const h = await sidebar(t, { groups: [
    { id: 'one', name: 'First', projects: [project.key] }, { id: 'two', name: 'Second', projects: [] },
  ] });
  await h.drag('Collapse First', 330);
  const line = h.renderer.root.findAllByType('View').find(n => n.props.style?.height === 2 && n.props.style?.position === 'absolute');
  assert.ok(line);
  assert.equal(line.props.style.top, 331);
  assert.match(text(h.renderer.root.findByType('AnimatedView')), /First/);
  await h.release(false);
  assert.equal(h.savedConfigurations.length, 0);
  assert.deepEqual(h.config().groups.groups.map(g => g.id), ['one', 'two']);
  assert.equal(h.renderer.root.findAllByType('AnimatedView').length, 0);
  assert.equal(h.renderer.root.findByType('ScrollView').props.scrollEnabled, true);
});
