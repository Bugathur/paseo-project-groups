const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, theme, plain } = require('./helpers/plugin.cjs');
const reference = { kind: 'workspace', hostId: 'remote', id: 'w', key: '["remote","w"]' };
const project = { kind: 'project', hostId: 'remote', id: 'p', key: '["remote","p"]' };
const text = node => typeof node === 'string' ? node : (node?.children ?? []).map(text).join(' ');
function deferred() { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; }

function menu(initial = {}, actions = {}, catalog = null) {
  const workspace = { name: 'Task', title: null, project, directory: '/remote/task',
    branch: 'feature/task', labels: ['Review'], kind: 'worktree', status: 'done', pinnedAt: null, ...initial };
  const calls = [], errors = [], notices = [], copied = [], refreshed = [];
  let closed = 0, archived = 0;
  const handle = {
    setPinned: async value => calls.push(['pin', value]),
    archive: async () => calls.push(['archive']),
    setLabel: async (name, value) => calls.push(['label', name, plain(value)]),
    ...actions,
  };
  const load = createLoader({
    '@getpaseo/plugin/client': {
      useWorkspace: (_, select) => select(workspace),
      useProject: (_, select) => select({ displayName: 'Project' }),
      useWorkspaces: () => [{ key: 'review', items: [] }, { key: 'Seen elsewhere', items: [] }],
      usePaseo: () => ({ workspaces: { ref: ref => { assert.equal(ref, reference); return handle; } } }),
      useRpc: () => async input => { calls.push(['mark', plain(input)]); return actions.markResult ?? { done: true }; },
    },
    '@getpaseo/plugin/client/ui': {
      copyText: async value => copied.push(value),
      useToast: () => ({ show: value => notices.push(value), error: value => errors.push(value) }),
    },
    '@tanstack/react-query': {
      useQuery: () => ({ data: catalog ? { labels: catalog } : undefined }),
      useQueryClient: () => ({ invalidateQueries: async input => refreshed.push(plain(input)) }),
    },
  });
  const { WorkspaceMenuDialog } = load('client/dialogs.tsx');
  let tree;
  act(() => { tree = create(React.createElement(WorkspaceMenuDialog, {
    reference, theme, onClose: () => closed++, onArchived: () => archived++, onDecorate() {}, onOpenProject() {},
  })); });
  return {
    tree, calls, errors, notices, copied, refreshed,
    closed: () => closed, archived: () => archived,
    button: label => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label),
    async press(label) { await act(async () => { const button = this.button(label); assert.ok(button, label); await button.props.onPress(); }); },
    close() { act(() => tree.unmount()); },
  };
}

test('pin and unpin target the owning workspace and close only after success', async () => {
  for (const [pinnedAt, label, expected] of [[null, 'Pin', true], ['2026-01-01', 'Unpin', false]]) {
    const pending = deferred();
    const h = menu({ pinnedAt }, { setPinned: value => { assert.equal(value, expected); return pending.promise; } });
    await h.press(label);
    assert.equal(h.button(label).props.disabled, true);
    assert.equal(h.closed(), 0);
    await act(async () => pending.resolve());
    assert.equal(h.closed(), 1);
    assert.equal(h.notices.length, 1);
    h.close();
  }
});

test('failed pin leaves the menu open and enables retry', async () => {
  const h = menu({}, { setPinned: async () => { throw new Error('offline'); } });
  await h.press('Pin');
  assert.equal(h.closed(), 0);
  assert.equal(h.button('Pin').props.disabled, false);
  assert.match(h.errors[0], /offline/);
  assert.deepEqual(h.notices, []);
  h.close();
});

test('read/unread uses host-qualified RPC and rejects an unhandled host', async () => {
  for (const [status, label, read] of [['done', 'Mark as unread', false], ['attention', 'Mark as read', true], ['failed', 'Mark as read', true]]) {
    const h = menu({ status });
    await h.press(label);
    assert.deepEqual(h.calls, [['mark', { hostId: 'remote', workspaceId: 'w', read }]]);
    assert.equal(h.closed(), 1);
    h.close();
  }
  const h = menu({}, { markResult: { done: false } });
  await h.press('Mark as unread');
  assert.equal(h.closed(), 0);
  assert.equal(h.errors.length, 1);
  h.close();
});

test('worktree archive requires confirmation, disables controls while pending, then reports completion', async () => {
  const pending = deferred();
  const h = menu({}, { archive: () => pending.promise });
  await h.press('Archive workspace…');
  assert.match(text(h.tree.toJSON()), /uncommitted/i);
  assert.equal(h.archived(), 0);
  await h.press('Archive workspace…');
  assert.equal(h.button('Cancel').props.disabled, true);
  assert.equal(h.closed(), 0);
  await act(async () => pending.resolve());
  assert.equal(h.archived(), 1);
  assert.equal(h.closed(), 1);
  h.close();
});

test('archive failure preserves the confirmation and does not announce an archived workspace', async () => {
  const h = menu({}, { archive: async () => { throw new Error('daemon rejected'); } });
  await h.press('Archive workspace…'); await h.press('Archive workspace…');
  assert.equal(h.archived(), 0);
  assert.equal(h.closed(), 0);
  assert.equal(h.button('Archive workspace…').props.disabled, false);
  assert.match(h.errors[0], /daemon rejected/);
  h.close();
});

test('copy path and branch use workspace values, not the owning project root', async () => {
  for (const [label, expected] of [['Copy workspace path', '/remote/task'], ['Copy branch name', 'feature/task']]) {
    const h = menu(); await h.press(label);
    assert.deepEqual(h.copied, [expected]);
    assert.equal(h.closed(), 1);
    h.close();
  }
});

test('labels merge catalog and assigned names without case duplicates, toggle and normalize new labels', async () => {
  const h = menu({}, {}, [{ name: 'Review', color: 'blue' }, { name: 'Bug', color: 'red' }]);
  await h.press('Labels');
  const checkboxes = () => h.tree.root.findAllByType('Pressable').filter(n => n.props.accessibilityRole === 'checkbox');
  assert.deepEqual(checkboxes().map(n => n.props.accessibilityLabel).sort(), ['Bug', 'Review', 'Seen elsewhere']);
  const review = checkboxes().find(n => n.props.accessibilityLabel === 'Review');
  assert.equal(review.props.accessibilityState.checked, true);
  await act(async () => review.props.onPress());
  assert.deepEqual(h.calls[0], ['label', 'Review', { assigned: false }]);
  const input = h.tree.root.findAllByType('TextInput').find(n => n.props.accessibilityLabel === 'New label');
  act(() => input.props.onChangeText('  New   label  '));
  await h.press('Add');
  assert.deepEqual(h.calls[1], ['label', 'New label', { assigned: true }]);
  assert.deepEqual(h.refreshed[0], { queryKey: ['project-groups', 'labels', 'remote'] });
  assert.equal(h.closed(), 0);
  await h.press('Done');
  assert.equal(h.closed(), 1);
  h.close();
});

test('label failure keeps the label chooser open and releases busy controls', async () => {
  const h = menu({}, { setLabel: async () => { throw new Error('label failure'); } });
  await h.press('Labels');
  const checkbox = h.tree.root.findAllByType('Pressable').find(n => n.props.accessibilityRole === 'checkbox');
  await act(async () => checkbox.props.onPress());
  assert.equal(h.closed(), 0);
  assert.equal(checkbox.props.disabled, false);
  assert.match(h.errors[0], /label failure/);
  h.close();
});
