const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, plain } = require('./helpers/plugin.cjs');
const ref = id => ({ key: id, hostId: 'host', id });
const families = [{ parent: ref('parent'), children: [ref('child')] }];

async function harness() {
  const frames = new Map(), scrolled = [];
  let frameId = 0, api;
  const load = createLoader({ 'react-native': { Platform: { OS: 'ios' } } }, {
    requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const { useRelationshipRail } = load('client/relationship-rail.tsx');
  const content = { current: { measureInWindow: callback => callback(0, 100, 300, 1000) } };
  const scroll = { current: { scrollTo: value => scrolled.push(plain(value)) } };
  function Hook() { api = useRelationshipRail(families, content, scroll); return null; }
  let tree;
  await act(async () => { tree = create(React.createElement(Hook)); });
  return {
    get api() { return api; }, scrolled, pendingFrames: () => frames.size,
    node(y, height = 20) { return { measureLayout: (_, done) => done(0, y, 200, height) }; },
    async register(parent, child) { await act(async () => { api.register('parent', parent); api.register('child', child); }); },
    async frame() {
      await act(async () => {
        const pending = [...frames.values()]; frames.clear();
        pending.forEach(callback => callback());
      });
    },
    async close() { await act(async () => tree.unmount()); },
  };
}

test('native measurement falls back from failed measureLayout to window-relative coordinates', async () => {
  const h = await harness();
  const node = y => ({
    measureLayout: (_, done, fail) => fail(),
    measureInWindow: done => done(0, 100 + y, 200, 20),
  });
  await h.register(node(20), node(220));
  await h.frame();
  assert.equal(h.api.rails.length, 1);
  assert.equal(h.api.rails[0].parent, 30);
  assert.equal(h.api.rails[0].children[0].y, 230);
  act(() => { h.api.onViewportHeight(100); h.api.revealAgent('child'); });
  await h.frame();
  assert.deepEqual(h.scrolled, [{ y: 148, animated: false }]);
  await h.close();
});

test('a late native measurement cannot overwrite a newer layout', async () => {
  const h = await harness(), late = [];
  const old = { measureLayout: (_, done) => late.push(done) };
  await h.register(h.node(20), old);
  await h.frame();
  assert.equal(late.length, 1);
  await h.register(h.node(20), h.node(300));
  await h.frame();
  assert.equal(h.api.rails[0].children[0].y, 310);
  await act(async () => late[0](0, 50, 200, 20));
  assert.equal(h.api.rails[0].children[0].y, 310);
  await h.close();
});

test('unmount releases a queued frame and late reveal measurements cannot scroll', async () => {
  const h = await harness(), late = [];
  await h.register(h.node(20), { measureLayout: (_, done) => late.push(done) });
  act(() => { h.api.onViewportHeight(100); h.api.revealAgent('child'); });
  await h.frame();
  assert.ok(late.length > 0);
  act(() => h.api.refresh());
  assert.equal(h.pendingFrames(), 1);
  await h.close();
  assert.equal(h.pendingFrames(), 0);
  await act(async () => { for (const done of late) done(0, 500, 200, 20); });
  assert.deepEqual(h.scrolled, []);
  await h.frame();
  assert.deepEqual(h.scrolled, []);
});

test('lane assignment caps overlapping families at three lanes and reuses a lane for disjoint spans', () => {
  const { assignLanes, MAX_LANES } = createLoader()('client/relationship-rail.tsx');
  const candidates = Array.from({ length: 5 }, (_, i) => ({
    parentKey: `p${i}`, parent: i * 10, children: [{ key: `c${i}`, y: 200 - i * 10 }],
    top: i * 10, bottom: 200 - i * 10,
  }));
  const result = assignLanes([...candidates, { parentKey: 'apart', parent: 300,
    children: [{ key: 'apart-child', y: 400 }], top: 300, bottom: 400 }]);
  assert.equal(result.laneCount, MAX_LANES);
  assert.equal(result.laneCount, 3);
  assert.equal(result.rails.length, 6);
  assert.ok(result.rails.every(rail => rail.lane >= 0 && rail.lane < 3));
  const aside = result.rails.find(rail => rail.parentKey === 'apart');
  assert.equal(aside.lane, 0);
  assert.deepEqual(plain(result), plain(assignLanes([...candidates].reverse().concat({
    parentKey: 'apart', parent: 300, children: [{ key: 'apart-child', y: 400 }], top: 300, bottom: 400,
  }))));
});
