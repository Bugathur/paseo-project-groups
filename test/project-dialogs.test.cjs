const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme } = require('./helpers/plugin.cjs');
const reference = { hostId: 'host', id: 'p', key: '["host","p"]' };
const text = node => typeof node === 'string' ? node : (node?.children ?? []).map(text).join(' ');
const button = (tree, label) => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);

test('project removal counts all owned active workspaces, warns about worktrees and submits exact keys', () => {
  const workspaces = [
    { ref: { key: 'main' }, project: reference, kind: 'directory' },
    { ref: { key: 'hidden' }, project: reference, kind: 'worktree', background: true, pinnedAt: 'pinned' },
    { ref: { key: 'archiving' }, project: reference, kind: 'worktree', archivingAt: 'now' },
    { ref: { key: 'foreign' }, project: { key: '["other","p"]' }, kind: 'worktree' },
  ];
  const load = createLoader({ '@getpaseo/plugin/client': {
    useProject: (_, select) => select({ displayName: 'Project' }),
    useWorkspaces: query => {
      const groups = new Map();
      for (const item of workspaces.filter(query.where)) {
        const key = query.groupBy(item);
        if (!groups.has(key)) groups.set(key, { key, items: [] });
        groups.get(key).items.push(item.ref);
      }
      return [...groups.values()];
    },
  } });
  const { RemoveProjectDialog } = load('client/dialogs.tsx');
  let tree, confirmed, closed = 0;
  const render = busy => React.createElement(RemoveProjectDialog, { reference, theme, busy,
    onConfirm: keys => { confirmed = [...keys]; }, onClose: () => closed++ });
  act(() => { tree = create(render(false)); });
  assert.match(text(tree.toJSON()), /archives its 2 workspaces/);
  assert.match(text(tree.toJSON()), /1 worktree workspace/);
  act(() => button(tree, 'Remove').props.onPress());
  assert.deepEqual(confirmed.sort(), ['hidden', 'main']);
  act(() => tree.update(render(true)));
  assert.equal(button(tree, 'Removing…').props.disabled, true);
  assert.equal(button(tree, 'Cancel').props.disabled, true);
  const modal = tree.root.findByType(load('client/dialogs.tsx').RemoveProjectDialog)
    .findAll(n => n.props.open === true && typeof n.props.onOpenChange === 'function')[0];
  act(() => modal.props.onOpenChange(false));
  assert.equal(closed, 0);
  act(() => tree.update(render(false)));
  act(() => button(tree, 'Cancel').props.onPress());
  assert.equal(closed, 1);
  act(() => tree.unmount());
});

test('project menu dispatches new workspace, decoration, settings and copy without confusing project paths', async () => {
  const copied = [], calls = [];
  const load = createLoader({
    '@getpaseo/plugin/client': { useProject: (_, select) => select({ displayName: 'Project', rootPath: '/project-root' }) },
    '@getpaseo/plugin/client/ui': { copyText: async path => copied.push(path) },
  });
  const { ProjectMenuDialog } = load('client/dialogs.tsx');
  let tree;
  act(() => { tree = create(React.createElement(ProjectMenuDialog, {
    reference, theme, groups: [], parents: {}, parentChoices: [],
    onNewWorkspace: () => calls.push('new'), onOpenSettings: () => calls.push('settings'),
    onDecorate: name => calls.push(name), onRemove: () => calls.push('remove'), onClose: () => calls.push('close'),
  })); });
  for (const label of ['New workspace', 'Project settings', 'Project icon and color…', 'Copy project root path', 'Remove project from Paseo…']) {
    await act(async () => button(tree, label).props.onPress());
  }
  assert.deepEqual(calls, ['new', 'settings', 'Project', 'close', 'remove']);
  assert.deepEqual(copied, ['/project-root']);
  act(() => tree.unmount());
});
