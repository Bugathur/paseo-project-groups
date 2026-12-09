const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { build } = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const reference = (kind, id) => ({ kind, hostId: 'host-0', id, key: JSON.stringify(['host-0', id]) });

function program(code) {
  const fixtures = {
    hosts: Array.from({ length: 4 }, (_, i) => ({ serverId: `host-${i}`, status: 'online' })),
    projects: Array.from({ length: 2 }, (_, i) => ({ ref: reference('project', `p${i}`), hostId: 'host-0', displayName: `Project ${i}` })),
    workspaces: Array.from({ length: 3 }, (_, i) => ({ ref: reference('workspace', `w${i}`), hostId: 'host-0', title: `Workspace ${i}` })),
    agents: Array.from({ length: 5 }, (_, i) => ({ ref: reference('agent', `a${i}`), hostId: 'host-0', title: `Agent ${i}` })),
  };
  // This small hook harness exercises compiled SDK bindings and cache writes,
  // not native layout. The same program also runs in a real Hermes executable.
  return `
    var fixtures = ${JSON.stringify(fixtures)};
    var React = {
      createContext: function(value) { return { value: value, Provider: 'Provider' }; },
      useContext: function(context) { return context.value; },
      useLayoutEffect: function(effect) { effect(); },
      useMemo: function(read) { return read(); },
      useRef: function(value) { return { current: value }; },
      useSyncExternalStore: function(subscribe, read) { return read(); }
    };
    function entity(kind, ref, select) {
      var found = fixtures[kind].find(function(item) { return item.ref.key === ref.key; });
      return found ? (select ? select(found) : found) : null;
    }
    var sdk = {
      useProject: function(ref, select) { return entity('projects', ref, select); },
      useWorkspace: function(ref, select) { return entity('workspaces', ref, select); },
      useAgent: function(ref, select) { return entity('agents', ref, select); },
      useProjects: function() { return fixtures.projects.map(function(item) { return item.ref; }); },
      useWorkspaces: function() { return fixtures.workspaces.map(function(item) { return item.ref; }); },
      useAgents: function() { return fixtures.agents.map(function(item) { return item.ref; }); },
      useHosts: function() { return fixtures.hosts; }
    };
    function jsx(type, props) { return { type: type, props: props }; }
    function require(name) {
      if (name === '@getpaseo/plugin/client') return sdk;
      if (name === 'react') return React;
      if (name === 'react/jsx-runtime') return { jsx: jsx, jsxs: jsx };
      throw new Error('Unexpected compiled dependency: ' + name);
    }
    var factory = Function('require', ${JSON.stringify(`var module = { exports: {} };\n${code}\nreturn module.exports.default;`)});
    var api = factory(require);
    var maps = { projects: new Map(), workspaces: new Map(), agents: new Map() };
    var cache = {
      put: function(kind, snapshot) { maps[kind].set(snapshot.ref.key, snapshot); },
      retainHosts: function() {}, reconcile: function() {},
      values: function(kind) { return Array.from(maps[kind].values()); },
      subscribe: function() { return function() {}; }, getVersion: function() { return 0; }
    };
    function render(node) {
      if (!node) return;
      if (Array.isArray(node)) { node.forEach(render); return; }
      if (typeof node.type === 'function') { render(node.type(node.props)); return; }
      render(node.props.children);
    }
    render(api.NavigationData({ cache: cache, children: null }));
    print(JSON.stringify({
      projects: api.useProjects().map(function(ref) { return ref.key; }),
      workspaces: api.useWorkspaces().map(function(ref) { return ref.key; }),
      agents: api.useAgents().map(function(ref) { return ref.key; }),
      projectName: api.useProject(fixtures.projects[0].ref, function(item) { return item.displayName; }),
      workspaceTitle: api.useWorkspace(fixtures.workspaces[0].ref, function(item) { return item.title; }),
      agentTitle: api.useAgent(fixtures.agents[0].ref, function(item) { return item.title; }),
      cache: [cache.values('projects').length, cache.values('workspaces').length, cache.values('agents').length]
    }));
  `;
}

test('bundled SDK hooks retain distinct identities under Hermes dynamic-eval getter semantics', async () => {
  const result = await build({
    stdin: {
      contents: `
        import { NavigationData, useProjects, useWorkspaces, useAgents, useProject, useWorkspace, useAgent } from './client/navigation-data';
        export default { NavigationData, useProjects, useWorkspaces, useAgents, useProject, useWorkspace, useAgent };
      `,
      resolveDir: ROOT, sourcefile: 'sdk-interop-entry.ts', loader: 'ts',
    },
    bundle: true, write: false, format: 'cjs', platform: 'neutral', target: 'es2020',
    jsx: 'automatic', external: ['react', 'react/jsx-runtime', '@getpaseo/plugin/client'],
  });
  const code = result.outputFiles[0].text;
  // Hermes dynamic eval captures the final esbuild interop loop binding. Model
  // that closure semantics in Node so the regression runs without a native SDK.
  const compatible = code.replace(/for \(let ([\w$]+) of (__getOwnPropNames\([^)]*\))\)/g, 'for (var $1 of $2)');
  let nodeOutput;
  vm.runInNewContext(program(compatible), { print: value => { nodeOutput = JSON.parse(value); } }, { timeout: 5000 });
  const verify = output => {
    assert.deepEqual(output.cache, [2, 3, 5]);
    assert.equal(output.projects.length, 2);
    assert.equal(output.workspaces.length, 3);
    assert.equal(output.agents.length, 5);
    assert.equal(output.projectName, 'Project 0');
    assert.equal(output.workspaceTitle, 'Workspace 0');
    assert.equal(output.agentTitle, 'Agent 0');
    assert.equal(output.agents[0], reference('agent', 'a0').key);
  };
  verify(nodeOutput);
  if (process.env.HERMES_BINARY) {
    const native = spawnSync(process.env.HERMES_BINARY, ['-'], { input: program(code), encoding: 'utf8', timeout: 10000 });
    assert.equal(native.status, 0, native.stderr || String(native.error));
    verify(JSON.parse(native.stdout));
  }
});
