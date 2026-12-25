const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./helpers/plugin.cjs');
const load = createLoader({}, { AbortSignal });
const { sessionReader } = load('server/opencode-activity.ts');
const { summarize } = load('server/agent-activity.ts');
const { NavigationCache } = load('client/navigation-cache.ts');
const { agentIndicator, effectiveIndicator, mostUrgent } = load('client/model.ts');
const idle = { id: 'a', hostId: 'h', ref: { key: 'a' }, provider: 'opencode', workspaceId: 'w', status: 'idle', runtimeInfo: { sessionId: 'root' } };
const other = { ...idle, id: 'b', ref: { key: 'b' }, workspaceId: 'v', runtimeInfo: { sessionId: 'other' } };

test('priority, permission, error, wakeup, fallback and background counters', () => {
  const waiting = { ...idle, waitingOn: 1 };
  assert.equal(agentIndicator(waiting), 'waiting');
  assert.equal(agentIndicator({ ...waiting, pendingPermissionCount: 1 }), 'needs_input');
  assert.equal(agentIndicator({ ...waiting, requiresAttention: true, attentionReason: 'error' }), 'failed');
  assert.equal(agentIndicator({ ...waiting, status: 'running' }), 'running');
  assert.equal(agentIndicator({ ...idle, provider: 'codex' }), 'done');
  assert.equal(agentIndicator({ ...idle, requiresAttention: true }), 'attention');
  assert.equal(summarize([idle, other]).length, 0);
  assert.equal(summarize([waiting, { ...waiting, archivedAt: 'today' }]).length, 1);
  const order = ['needs_input', 'failed', 'running', 'waiting', 'attention', 'done'];
  for (let i = 0; i < order.length; i++) assert.equal(mostUrgent(order.slice(i).reverse()), order[i]);
});

test('paged families, same directory, concurrent shells, restart and automatic continuation', async () => {
  const session = (id, parentID) => ({ id, parentID, location: { directory: '/shared' }, time: {} });
  const shell = sessionID => ({ status: 'running', metadata: { sessionID, callID: 'tool' }, time: { started: Date.now() } });
  let active = { child: {} }, shells = [], queued;
  const client = {
    session: {
      active: async () => active,
      list: async ({ cursor }) => cursor ? { data: [session('root'), session('other')], cursor: {} }
        : { data: [session('deep', 'child'), session('child', 'root')], cursor: { next: '2' } },
      inbox: { list: async ({ sessionID }) => sessionID === queued ? [{}] : [] },
    },
    shell: { list: async () => ({ data: shells }) },
  };
  let reader = sessionReader(client);
  async function check(expected) {
    const result = await reader.read(new Set(['root', 'other']), new AbortController().signal);
    const entries = summarize([idle, other], result);
    assert.equal(entries.length, expected ? 1 : 0);
    assert.equal(entries[0]?.state, expected);
    if (expected) assert.equal(entries[0].id, idle.id);
  }
  await check('waiting');
  active = {};
  shells = [shell('child'), shell('deep')];
  await check('waiting');
  shells[0].status = 'exited';
  reader = sessionReader(client);
  await check('waiting');
  shells[1].status = 'exited';
  await check();
  queued = 'deep';
  await check('waiting');
  queued = undefined;
  active = { root: {} };
  await check('running');
  active = {};
  shells = [shell('unrelated'), shell('deep')];
  shells[1].time.started = 1;
  await check();
});

test('shared jobs reveal nested work from another process and clear on completion', async () => {
  const session = (id, parentID) => ({ id, parentID, time: {}, location: { directory: '/shared' } });
  const job = { kind: 'shell', sessionID: 'deep', status: 'running', time: { started: Date.now() } };
  let jobs = [job], active = {}, shells = [];
  const reader = sessionReader({
    session: {
      list: async () => ({ data: [session('root'), session('child', 'root'), session('deep', 'child')], cursor: {} }),
      active: async () => active, inbox: { list: async () => [] },
    },
    shell: { list: async () => ({ data: shells }) },
    runningJobs: async () => { if (!jobs) throw Error('unsupported'); return jobs; },
  });
  const states = async () => Array.from(summarize([idle, other], await reader.read(
    new Set(['root', 'other']), new AbortController().signal,
  )), a => `${a.id}:${a.state}`);
  assert.deepEqual(await states(), ['a:waiting']);
  active = { root: {} };
  assert.deepEqual(await states(), ['a:running']);
  active = {};
  jobs = [{ ...job, status: 'completed' }, { ...job, time: { started: 1 } }, { ...job, sessionID: 'unknown' }];
  assert.deepEqual(await states(), []);
  jobs = [{ ...job, kind: 'subagent', sessionID: 'other' }];
  assert.deepEqual(await states(), ['b:waiting']);
  jobs = null;
  shells = [{ ...job, metadata: { sessionID: 'child', callID: 'tool' } }];
  assert.deepEqual(await states(), ['a:waiting']);
});

test('jobs resolve before a long history scan finishes and pagination resumes', async () => {
  const pages = [];
  const reader = sessionReader({
    session: {
      list: async ({ cursor = '1' }) => {
        pages.push(cursor);
        return { data: [], cursor: { next: cursor === '7' ? undefined : String(Number(cursor) + 1) } };
      },
      get: async ({ sessionID: id }) => ({ id, parentID: id === 'deep' ? 'child' : 'root', time: {}, location: { directory: '/old' } }),
      active: async () => ({}), inbox: { list: async () => [] },
    },
    shell: { list: async () => ({ data: [] }) },
    runningJobs: async () => [{ kind: 'subagent', status: 'running', sessionID: 'deep' }],
  });
  const read = () => reader.read(new Set(['root']), new AbortController().signal);
  assert.ok((await read()).waiting.has('root'));
  assert.deepEqual(pages, ['1', '2', '3', '4', '5']);
  assert.ok((await read()).waiting.has('root'));
  assert.deepEqual(pages.slice(5), ['1', '6', '7']);
});

test('host and workspace isolation; legacy running, simultaneous Codex turn and clearing', () => {
  const cache = new NavigationCache();
  const workspace = { hostId: 'h', id: 'w', ref: { key: 'w' }, indicator: 'running' };
  cache.put('workspaces', workspace);
  cache.put('workspaces', { ...workspace, hostId: 'remote', ref: { key: 'remote' }, indicator: 'done' });
  cache.put('agents', idle);
  const statuses = () => Array.from(cache.values('workspaces'), effectiveIndicator);
  cache.setActivity(new Map([['h', [{ id: 'a', workspaceId: 'w', state: 'waiting' }]]]));
  assert.deepEqual(statuses(), ['waiting', 'done']);
  assert.equal(agentIndicator(cache.values('agents')[0]), 'waiting');
  cache.put('agents', { ...other, workspaceId: 'w', provider: 'codex', status: 'running' });
  assert.deepEqual(statuses(), ['running', 'done']);
  cache.put('agents', other);
  cache.put('workspaces', { ...workspace, indicator: 'attention' });
  assert.deepEqual(statuses(), ['waiting', 'done']);
  cache.setActivity(new Map());
  assert.deepEqual(statuses(), ['attention', 'done']);
});

test('service outage keeps Paseo counters; event prioritizes a cold directory; old services expire', async () => {
  const agent = { ...idle, backgroundWork: { count: 1 }, waitingOn: 1 };
  assert.equal(summarize([agent])[0].state, 'waiting');
  const sessions = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, parentID: 'root', location: { directory: `d${i}` }, time: {} }));
  const reads = [];
  const reader = sessionReader({
    session: {
      active: async () => ({}), list: async () => ({ data: sessions, cursor: {} }),
      inbox: { list: async () => [] },
    },
    shell: { list: async ({ location }) => {
      reads.push(location.directory);
      return { data: location.directory === 'd17' ? [{ status: 'running', metadata: { sessionID: 's17', callID: 'c' }, time: { started: Date.now() } }] : [] };
    } },
  });
  const read = () => reader.read(new Set(['root']), new AbortController().signal);
  assert.equal((await read()).waiting.size, 0);
  assert.equal(reads.length, 5);
  reader.invalidate({ type: 'shell.created', location: { directory: 'd17' } });
  assert.ok((await read()).waiting.has('root'));
  assert.ok((await read()).waiting.has('root'));
  const expired = { active: new Set(), waiting: new Set(), expired: new Map([['root', 1]]) };
  assert.equal(summarize([agent], expired)[0].state, 'expired');
  assert.equal(summarize([{ ...agent, waitingOn: 2 }], expired)[0].state, 'waiting');
  assert.equal(summarize([{ ...agent, pendingPermissions: [{}] }], expired)[0].state, 'needs_input');
});

test('subscription renews after silence, ignores retired callbacks and cleans up timers', () => {
  const timers = new Set(), handlers = [];
  let releases = 0;
  const { registerActivity } = createLoader({}, {
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
  })('client/activity.ts');
  const cache = new NavigationCache();
  cache.put('agents', idle);
  const stop = registerActivity({ subscribe(_, input, receive) {
    handlers.push(receive);
    return Object.assign(() => releases++, { ready: Promise.resolve() });
  } }, cache);
  const status = () => agentIndicator(cache.values('agents')[0]);
  const snapshot = { serverId: 'h', agents: [{ id: 'a', workspaceId: 'w', state: 'waiting' }] };
  handlers[0](snapshot);
  assert.equal(status(), 'waiting');
  [...timers][0]();
  handlers[0](snapshot);
  assert.equal(status(), 'done');
  handlers[1](snapshot);
  assert.equal(status(), 'waiting');
  stop();
  assert.equal(releases, 2);
  assert.equal(timers.size, 0);
});
