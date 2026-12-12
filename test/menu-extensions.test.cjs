const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme, plain } = require('./helpers/plugin.cjs');
const key = Symbol.for('paseo.project-groups.menu.v1');
const example = readFileSync(require.resolve('../MENU_EXTENSIONS.md'), 'utf8').split('```ts')[1].split('```')[0];
function bundle(globalName, input) {
  return buildSync({ globalName, ...input, format: 'iife', bundle: true, write: false }).outputFiles[0].text;
}
const plugin = bundle('plugin', { stdin: { contents: example, loader: 'ts' } });
const groups = bundle('groups', { entryPoints: [require.resolve('../client/menu-registry.ts')] });
const ctx = { target: 'project', hostId: 'a', projectId: 'selected', projectKind: 'git' };
const base = { target: 'project', hostId: 'a', pluginId: 'test', id: 'one', label: 'One', run() {} };

for (const first of ['plugin', 'groups']) test(`independent bundles: ${first} first, replacement and teardown`, () => {
  const env = vm.createContext({});
  if (first === 'plugin') vm.runInContext(plugin + '\nvar remove = plugin.install("a")', env);
  vm.runInContext(groups + '\nvar store = groups.createMenuStore()', env);
  const registry = env.store.registry;
  registry.listeners.add(() => { throw Error('bad subscriber'); });
  let changes = 0;
  env.store.subscribe(() => changes++);
  if (first === 'groups') vm.runInContext(plugin + '\nvar remove = plugin.install("a")', env);
  assert.equal(vm.runInContext('globalThis[Symbol.for("paseo.project-groups.menu.v1")]', env), registry);
  const rows = kind => env.groups.menuItems(registry, { ...ctx, projectKind: kind });
  assert.equal(rows('git')[0].label, 'Repositories');
  assert.equal(rows('directory').length, 0);
  const latest = env.plugin.install('a');
  env.remove();
  assert.equal(registry.revision, 2);
  assert.equal(changes, first === 'groups' ? 2 : 1);
  env.store.dispose();
  assert.equal(registry.listeners.size, 1);
  assert.equal(registry.items.size, 1);
  latest();
  assert.equal(registry.revision, 3);
  assert.equal(registry.items.size, 0);
});

test('incompatible registry is left untouched; invalid entries and throwing predicates are skipped', () => {
  const bad = { items: [], listeners: new Set(), revision: 1 };
  const env = vm.createContext({});
  vm.runInContext(groups, env);
  env.bad = bad;
  vm.runInContext('globalThis[Symbol.for("paseo.project-groups.menu.v1")] = bad', env);
  assert.equal(env.groups.getMenuRegistry(), null);
  assert.equal(vm.runInContext('globalThis[Symbol.for("paseo.project-groups.menu.v1")]', env), bad);
  const items = new Map([['bad', null], ['wrong-key', base]]);
  let calls = 0;
  for (const [i, patch] of [{ label: '' }, { order: NaN }, { run: null }, { when() { throw Error(); } },
    { hostId: 'b', when() { calls++; } }, { target: 'workspace', when() { calls++; } },
    { id: 'z' }, { id: 'a' }, { id: 'x', order: -1 }].entries()) {
    const item = { ...base, id: String(i), ...patch };
    items.set(JSON.stringify([item.hostId, item.target, item.pluginId, item.id]), item);
  }
  assert.deepEqual(plain(env.groups.menuItems({ items }, ctx).map(row => row.item.id)), ['x', 'a', 'z']);
  assert.equal(calls, 0);
});

test('open project and workspace menus track registrations, use selected IDs and isolate failures', async () => {
  const events = [], errors = [];
  const shared = {};
  const env = vm.createContext({ globalThis: shared, Map, Set, console: { log: (...args) => events.push(args) } });
  vm.runInContext(plugin, env);
  const project = { hostId: 'a', id: 'selected', key: '["a","selected"]' };
  const workspace = { hostId: 'a', id: 'w', key: '["a","w"]' };
  const load = createLoader({
    '@getpaseo/plugin/client': {
      useProject: (_, select) => select({ displayName: 'Selected', kind: 'git', rootPath: '/private' }),
      useWorkspace: (_, select) => select({ project, projectKind: 'git', kind: 'worktree', name: 'Work', labels: [] }),
      usePaseo: () => ({ activeWorkspace: { id: 'other', projectId: 'other-project' } }),
    },
    '@getpaseo/plugin/client/ui': { useToast: () => ({ error: message => errors.push(message) }) },
  }, { globalThis: shared, Map, Set });
  const { ProjectMenuDialog, WorkspaceMenuDialog } = load('client/dialogs.tsx');
  const render = (Component, reference) => React.createElement(Component, { reference, theme,
    groups: [], parents: {}, parentChoices: [], onClose: () => events.push('close') });
  let tree, remove;
  act(() => { tree = create(render(ProjectMenuDialog, project)); });
  const button = label => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);
  assert.ok(button('New workspace'));
  assert.equal(button('Repositories'), undefined);
  act(() => { remove = env.plugin.install('a'); });
  const stale = button('Repositories').props.onPress;
  act(() => { remove(); });
  assert.equal(button('Repositories'), undefined);
  await stale();
  assert.equal(events.length, 0);
  act(() => { env.plugin.install('a'); });
  await button('Repositories').props.onPress();
  assert.deepEqual(events, ['close', ['a', 'selected']]);
  act(() => tree.update(render(ProjectMenuDialog, { ...project, hostId: 'b', key: '["b","selected"]' })));
  assert.equal(button('Repositories'), undefined);
  act(() => tree.update(render(WorkspaceMenuDialog, workspace)));
  assert.equal(button('Repositories'), undefined);
  const action = { ...base, target: 'workspace', icon: 'NoSuchIcon' };
  act(() => { env.plugin.register({ ...action, run: value => events.push(value) }); });
  assert.equal(button('One').findByType('Icon').props.name, 'Puzzle');
  await button('One').props.onPress();
  assert.deepEqual(plain(events.at(-1)), { ...ctx, target: 'workspace', workspaceId: 'w' });
  assert.ok(Object.isFrozen(events.at(-1)));
  for (const run of [() => { throw Error(); }, () => Promise.reject(Error())]) {
    act(() => { env.plugin.register({ ...action, run }); });
    await button('One').props.onPress();
  }
  assert.deepEqual(errors, Array(2).fill('Could not run “One”.'));
  act(() => tree.unmount());
  assert.equal(shared[key].listeners.size, 0);
});
