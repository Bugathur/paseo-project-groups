const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader } = require('./helpers/plugin.cjs');

const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const w1 = ref('workspace', 'one', 'same');
const w2 = ref('workspace', 'two', 'same');
function agent(workspace, id, lastActivityAt, extra = {}) {
  return {
    ref: ref('agent', workspace.hostId, id), workspace, title: id, status: 'idle',
    background: false, parentAgent: null, createdAt: '2026-01-01T00:00:00Z', lastActivityAt,
    ...extra,
  };
}

function harness(initial, workspaces = [w1, w2]) {
  let agents = initial;
  const load = createLoader({
    '@getpaseo/plugin/client': {
      useAgents: query => {
        const items = agents.filter(query.where).sort(query.orderBy);
        const groups = new Map();
        for (const item of items) {
          const grouping = query.groupBy(item);
          for (const key of typeof grouping === 'string' ? [grouping] : grouping) {
            if (!groups.has(key)) groups.set(key, { key, items: [] });
            groups.get(key).items.push(item.ref);
          }
        }
        return [...groups.values()];
      },
      useAgent: (reference, select) => {
        const found = agents.find(item => item.ref.key === reference.key);
        return found ? select(found) : null;
      },
    },
  });
  const { ChatTitles, useChatTitle } = load('client/chat-title.tsx');
  function Read({ workspace }) {
    return React.createElement('title', { workspace: workspace.key, value: useChatTitle(workspace.key) });
  }
  const render = () => React.createElement(ChatTitles, null,
    ...workspaces.map(workspace => React.createElement(Read, { key: workspace.key, workspace })));
  let tree;
  act(() => { tree = create(render()); });
  return {
    title: workspace => tree.root.findByProps({ workspace: workspace.key }).props.value,
    update(next) { agents = next; act(() => tree.update(render())); },
    remount() { act(() => tree.unmount()); act(() => { tree = create(render()); }); },
    close() { act(() => tree.unmount()); },
  };
}

test('completed work is named on first load in every workspace without opening its chat', () => {
  const old = agent(w1, 'Old task', '2026-12-01T10:00:00Z');
  const recent = agent(w1, 'iPad task', '2026-12-02T10:00:00Z');
  const remote = agent(w2, 'Desktop task', '2026-12-03T10:00:00Z');
  const h = harness([recent, old, remote]);
  assert.equal(h.title(w1), 'iPad task');
  assert.equal(h.title(w2), 'Desktop task');
  h.close();
});

test('separate clients choose the same last active chat regardless of directory order and remounts', () => {
  const old = agent(w1, 'Old task', '2026-12-01T10:00:00Z');
  const recent = agent(w1, 'New task', '2026-12-02T10:00:00Z');
  const ipad = harness([old, recent]);
  const desktop = harness([recent, old]);
  assert.equal(ipad.title(w1), 'New task');
  assert.equal(desktop.title(w1), 'New task');
  desktop.remount();
  assert.equal(desktop.title(w1), 'New task');
  ipad.close(); desktop.close();
});

test('remote activity replaces the title even when the previous agent is still running', () => {
  const old = agent(w1, 'Old task', '2026-12-01T10:00:00Z', { status: 'running' });
  const next = agent(w1, 'Other device', '2026-12-01T09:00:00Z');
  const h = harness([old, next]);
  assert.equal(h.title(w1), 'Old task');
  const updated = { ...next, lastActivityAt: '2026-12-02T10:00:00Z' };
  h.update([old, updated]);
  assert.equal(h.title(w1), 'Other device');
  h.close();
});

test('renames follow the chosen chat, and deleting it selects the next most recent chat', () => {
  const old = agent(w1, 'Old task', '2026-12-01T10:00:00Z');
  const recent = agent(w1, 'New task', '2026-12-02T10:00:00Z');
  const h = harness([old, recent]);
  h.update([old, { ...recent, title: 'Renamed' }]);
  assert.equal(h.title(w1), 'Renamed');
  h.update([old]);
  assert.equal(h.title(w1), 'Old task');
  h.update([]);
  assert.equal(h.title(w1), null);
  h.close();
});

test('background and same-workspace helpers do not override visible chats; cross-workspace children can name their workspace', () => {
  const root = agent(w1, 'Root task', '2026-12-01T10:00:00Z');
  const hidden = agent(w1, 'Hidden helper', '2026-12-03T10:00:00Z', { parentAgent: root.ref });
  const background = agent(w1, 'Background helper', '2026-12-04T10:00:00Z', { background: true });
  const child = agent(w2, 'Separate work', '2026-12-05T10:00:00Z', { parentAgent: hidden.ref });
  const h = harness([root, hidden, background, child]);
  assert.equal(h.title(w1), 'Root task');
  assert.equal(h.title(w2), 'Separate work');
  h.close();
});

test('identical workspace and agent IDs on different hosts have independent titles', () => {
  const local = agent(w1, 'same-agent', '2026-12-01T10:00:00Z', { title: 'Host one' });
  const remote = agent(w2, 'same-agent', '2026-12-02T10:00:00Z', { title: 'Host two' });
  const h = harness([local, remote]);
  assert.equal(h.title(w1), 'Host one');
  assert.equal(h.title(w2), 'Host two');
  h.update([local, { ...remote, title: 'Renamed remote' }]);
  assert.equal(h.title(w1), 'Host one');
  assert.equal(h.title(w2), 'Renamed remote');
  h.close();
});

test('equal activity timestamps have deterministic creation-time and ID tie breakers', () => {
  const first = agent(w1, 'a', '2026-12-02T10:00:00Z');
  const second = agent(w1, 'b', '2026-12-02T10:00:00Z');
  const h = harness([second, first]);
  assert.equal(h.title(w1), 'a');
  h.update([first, second]);
  assert.equal(h.title(w1), 'a');
  h.update([first, { ...second, createdAt: '2026-12-01T10:00:00Z' }]);
  assert.equal(h.title(w1), 'b');
  h.close();
});

test('an untitled most recent chat falls back to the workspace title rather than an older task', () => {
  const old = agent(w1, 'Old task', '2026-12-01T10:00:00Z');
  const recent = agent(w1, 'New task', '2026-12-02T10:00:00Z', { title: '  ' });
  const h = harness([old, recent]);
  assert.equal(h.title(w1), null);
  h.update([old, { ...recent, title: 'Generated title' }]);
  assert.equal(h.title(w1), 'Generated title');
  h.close();
});
