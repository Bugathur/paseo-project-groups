const assert = require("node:assert/strict");

const { existsSync, readFileSync } = require("node:fs");

const path = require("node:path");

const { test } = require("node:test");

const vm = require("node:vm");

const React = require("react");

const { act, create } = require("react-test-renderer");

const ts = require("typescript");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.join(__dirname, "../..");

const theme = {
  colors: {
    surface0: "#ffffff",
    surface1: "#f3f5f8",
    surface2: "#e6eaf0",
    border: "#d0d7de",
    foreground: "#1c2128",
    foregroundMuted: "#57606a",
    accent: "#2563eb",
    accentForeground: "#ffffff",
    statusSuccess: "#1a7f37",
    statusWarning: "#bf8700",
    statusDanger: "#cf222e",
  },
};

function resolveTs(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, base]) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Cannot resolve ${specifier} from ${fromFile}`);
}

/**
 * Loads real plugin TypeScript modules in an isolated VM graph, substituting only
 * React Native primitives and the Paseo SDK hooks/UI.
 */
function createLoader(overrides = {}, globals = {}) {
  const cache = new Map();
  const load = (relPath) => {
    const abs = path.resolve(ROOT, relPath);
    if (cache.has(abs)) return cache.get(abs);
    const source = readFileSync(abs, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const module = { exports: {} };
    cache.set(abs, module.exports);
    const context = {
      exports: module.exports,
      module,
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      ...globals,
      require(name) {
        if (name in overrides) return overrides[name];
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return require("react/jsx-runtime");
        if (name === "zod") return require("zod");
        if (name.startsWith(".")) return load(resolveTs(abs, name));
        throw new Error(`Unexpected import: ${name} (from ${relPath})`);
      },
    };
    vm.runInNewContext(outputText, context);
    cache.set(abs, module.exports);
    return module.exports;
  };
  return load;
}

const ref = (kind, hostId, id) => ({ kind, hostId, id, key: `${hostId}:${id}` });

const plain = (value) => JSON.parse(JSON.stringify(value));

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  return (node.children ?? []).map(textOf).join("");
}

function flattenStyle(style) {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style;
}

function makeHarness({
  platform = "web",
  compact = false,
  locale = "zh-CN",
  projects = [],
  workspaces = [],
  agents = [],
  groups = [],
  parents = {},
  collapsed = [],
  appearance = {},
  activeAgent = null,
  activeWorkspace = null,
  hosts = [
    { serverId: "host-a", label: "MacBook", status: "online" },
    { serverId: "host-b", label: "Linux Box", status: "online" },
  ],
} = {}) {
  const workspaceRefCalls = [];
  const openedAgents = [];
  const openedWorkspaces = [];
  const savedLayouts = [];
  const scrollCalls = [];
  const keyListeners = [];

  let currentCollapsed = [...collapsed];
  let layoutRevision = 1;
  let listener = null;

  const projectMap = new Map(projects.map((p) => [p.ref.key, p]));
  const workspaceMap = new Map(workspaces.map((w) => [w.ref.key, w]));
  const agentMap = new Map(agents.map((a) => [a.ref.key, a]));

  function queryItems(list, query = {}) {
    let filtered = query.where ? list.filter(query.where) : [...list];
    if (query.orderBy) {
      if (typeof query.orderBy === "function") {
        filtered.sort(query.orderBy);
      } else if (Array.isArray(query.orderBy)) {
        const [field, dir] = query.orderBy;
        filtered.sort((a, b) => {
          const cmp = String(a[field] ?? "").localeCompare(String(b[field] ?? ""));
          return dir === "desc" ? -cmp : cmp;
        });
      } else {
        const field = query.orderBy;
        filtered.sort((a, b) => String(a[field] ?? "").localeCompare(String(b[field] ?? "")));
      }
    }
    if (!query.groupBy) return filtered.map((item) => item.ref);
    const grouped = new Map();
    for (const item of filtered) {
      const raw = query.groupBy(item);
      const keys = Array.isArray(raw) ? raw : [raw];
      for (const entry of keys) {
        const key = typeof entry === "string" ? entry : entry.key;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(item.ref);
      }
    }
    return [...grouped.entries()].map(([key, items]) => ({ key, title: null, color: null, items }));
  }

  const rn = {
    Platform: { OS: platform },
    View: "View",
    Text: "Text",
    Pressable: "Pressable",
    TextInput: "TextInput",
    Image: "Image",
    ScrollView: "ScrollView",
    Easing: { linear: (v) => v },
    Animated: {
      View: "AnimatedView",
      Value: class {
        constructor(v) { this.value = v; }
        interpolate() { return "0deg"; }
        setValue(v) { this.value = v; }
      },
      timing: () => ({ start() {}, stop() {} }),
      loop: () => ({ start() {}, stop() {} }),
    },
    PanResponder: { create: () => ({ panHandlers: {} }) },
  };

  const sdkClient = {
    defineTranslations: (config) => ({
      ...config,
      message: (key) => ({ key }),
    }),
    useTranslation: () => ({ locale }),
    useSettings: (doc) => {
      if (doc.id === "groups") {
        return {
          status: "ready",
          revision: "g1",
          values: { groups, parents },
          saving: false,
          saveError: null,
          save: async () => true,
          reset: async () => true,
          reload: async () => {},
        };
      }
      if (doc.id === "layout") {
        return {
          status: "ready",
          revision: `l${layoutRevision}`,
          values: { collapsed: currentCollapsed },
          saving: false,
          saveError: null,
          save: async (next) => {
            savedLayouts.push(next.collapsed);
            currentCollapsed = [...next.collapsed];
            layoutRevision += 1;
            listener?.();
            return true;
          },
          reset: async () => true,
          reload: async () => {},
        };
      }
      if (doc.id === "decorations") {
        return {
          status: "ready",
          revision: "d1",
          values: { groups: {}, projects: {}, workspaces: {} },
          saving: false,
          saveError: null,
          save: async () => true,
          reset: async () => true,
          reload: async () => {},
        };
      }
      return {
        status: "ready",
        revision: "a1",
        // Most relationship tests intentionally exercise the traditional expanded project view.
        values: doc.schema.parse(doc.id === "appearance"
          ? { groupByHost: false, compactProjects: false, ...appearance } : {}),
        saving: false,
        saveError: null,
        save: async () => true,
        reset: async () => true,
        reload: async () => {},
      };
    },
    useHosts: () => hosts,
    useProjects: (query) => queryItems(projects, query),
    useWorkspaces: (query) => queryItems(workspaces, query),
    useAgents: (query) => queryItems(agents, query),
    useProject: (projectRef, selector) => {
      const snap = projectMap.get(projectRef.key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useWorkspace: (wsRef, selector) => {
      workspaceRefCalls.push(wsRef);
      const key = typeof wsRef === "string" ? wsRef : wsRef.key;
      const snap = workspaceMap.get(key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useAgent: (agentRef, selector) => {
      const key = typeof agentRef === "string" ? agentRef : agentRef.key;
      const snap = agentMap.get(key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useRpc: () => async () => ({ serverId: "host-a", projectIds: [] }),
    usePaseo: () => ({}),
  };

  const sdkUi = {
    Icon: "Icon",
    ScrollView: "ScrollView",
    TextInput: "TextInput",
    Modal: Object.assign(({ children }) => React.createElement("Modal", null, children), {
      Content: ({ children }) => React.createElement("ModalContent", null, children),
    }),
    SettingsAction: "SettingsAction",
    SettingsCard: "SettingsCard",
    SettingsSection: "SettingsSection",
    SettingsSelect: "SettingsSelect",
    SettingsSwitch: "SettingsSwitch",
    useToast: () => ({ show() {}, error() {} }),
  };

  const load = createLoader({
    "react-native": rn,
    "@getpaseo/plugin": {
      defineSettings: (config) => config,
      defineRpc: (config) => config,
      defineSubscription: (config) => config,
    },
    "./client/sync-installation": { registerSyncInstallation: () => () => {} },
    "./client/activity": { registerActivity: () => () => {} },
    "@getpaseo/plugin/client": sdkClient,
    "@getpaseo/plugin/client/ui": sdkUi,
    "@tanstack/react-query": {
      useQuery: () => ({ data: undefined, isLoading: false, refetch: async () => {} }),
    },
  });

  const entry = load("index.client.tsx").default;
  let SidebarComponent = null;
  const settingsScreens = [];
  entry({
    openSettings() {},
    addSettingsScreen(contribution) { settingsScreens.push(contribution.id); return () => {}; },
    addSidebarView(contribution) {
      SidebarComponent = contribution.Component;
      return () => {};
    },
  });
  assert.ok(SidebarComponent, "index.client.tsx should register the sidebar view");
  assert.deepEqual(settingsScreens, ["appearance", "synchronization"], "Appearance is the first/default settings screen");

  let viewProps = {
    theme,
    layout: { compact, platform },
    active: { workspace: activeWorkspace, agent: activeAgent },
    navigation: {
      openWorkspace: (r) => openedWorkspaces.push(r),
      openAgent: (r) => openedAgents.push(r),
      openTerminal: () => {},
      openProject: () => {},
    },
    dismiss: () => {},
  };

  let renderer;
  let viewCounter = 0;
  const createNodeMock = (element) => {
    if (element.type === "ScrollView") {
      return { scrollTo: (opts) => scrollCalls.push(opts) };
    }
    if (element.type === "View") {
      const y = (viewCounter++) * 32;
      return {
        measureLayout: (_relative, onSuccess) => onSuccess(0, y, 280, 28),
        addEventListener: (_type, fn) => keyListeners.push(fn),
        removeEventListener: (_type, fn) => {
          const idx = keyListeners.indexOf(fn);
          if (idx >= 0) keyListeners.splice(idx, 1);
        },
        querySelectorAll: () => [],
      };
    }
    return {};
  };

  const renderTree = () => React.createElement(SidebarComponent, viewProps);
  listener = () => {
    if (renderer) renderer.update(renderTree());
  };

  return {
    load,
    mount() {
      act(() => {
        renderer = create(renderTree(), { createNodeMock });
      });
      return renderer;
    },
    fireKeyOnAgent(agentKey, key) {
      const row = {
        getAttribute: (attr) => (attr === "data-pg-agent" ? agentKey : null),
        closest: (sel) => (sel === "[data-pg-nav]" ? row : null),
      };
      let prevented = false;
      for (const fn of [...keyListeners]) {
        fn({
          target: row,
          key,
          isComposing: false,
          defaultPrevented: false,
          altKey: false,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          preventDefault: () => { prevented = true; },
          stopPropagation: () => {},
        });
      }
      return prevented;
    },
    unmount() {
      act(() => renderer.unmount());
    },
    workspaceRefCalls,
    openedAgents,
    openedWorkspaces,
    savedLayouts,
    scrollCalls,
  };
}

function sampleCrossProjectData() {
  const pCli = ref("project", "host-a", "mom_cli");
  const pRep = ref("project", "host-a", "mom-reports");
  const pPerm = ref("project", "host-b", "mom-permission-workbench");
  const pGroups = ref("project", "host-a", "paseo-project-groups");

  const wCli = ref("workspace", "host-a", "ws-cli");
  const wRep = ref("workspace", "host-a", "ws-rep");
  const wPerm = ref("workspace", "host-b", "ws-perm");
  const wGroups = ref("workspace", "host-a", "ws-groups");

  const aCli = ref("agent", "host-a", "ag-cli");
  const aRep = ref("agent", "host-a", "ag-rep");
  const aPerm = ref("agent", "host-b", "ag-perm");
  const aGroups = ref("agent", "host-a", "ag-groups");

  const projects = [
    { ref: pCli, hostId: "host-a", displayName: "mom_cli", iconRevision: null },
    { ref: pRep, hostId: "host-a", displayName: "mom-reports", iconRevision: null },
    { ref: pPerm, hostId: "host-b", displayName: "mom-permission-workbench", iconRevision: null },
    { ref: pGroups, hostId: "host-a", displayName: "paseo-project-groups", iconRevision: null },
  ];

  const workspaces = [
    {
      ref: wCli, hostId: "host-a", project: pCli, pinnedAt: null, labels: [], background: false,
      branch: "main", createdAt: "2026-01-01T00:00:00Z", lastPromptAt: null, parentAgent: null,
      indicator: "done", indicatorLabel: null, id: "ws-cli", projectId: "mom_cli",
      projectDisplayName: "mom_cli", name: "MOM CLI", title: "MOM CLI", status: "done",
      statusEnteredAt: null, archivingAt: null, diffStat: null,
    },
    {
      ref: wRep, hostId: "host-a", project: pRep, pinnedAt: null, labels: [], background: false,
      branch: "feat/reports", createdAt: "2026-01-02T00:00:00Z", lastPromptAt: null, parentAgent: aCli,
      indicator: "done", indicatorLabel: null, id: "ws-rep", projectId: "mom-reports",
      projectDisplayName: "mom-reports", name: "MOM报表", title: "MOM报表", status: "done",
      statusEnteredAt: null, archivingAt: null, diffStat: { additions: 33537, deletions: 3767 },
    },
    {
      ref: wPerm, hostId: "host-b", project: pPerm, pinnedAt: null, labels: [], background: false,
      branch: "feat/perm", createdAt: "2026-01-03T00:00:00Z", lastPromptAt: null, parentAgent: aCli,
      indicator: "running", indicatorLabel: "运行中", id: "ws-perm", projectId: "mom-permission-workbench",
      projectDisplayName: "mom-permission-workbench", name: "MOM 权限工作台", title: "MOM 权限工作台",
      status: "running", statusEnteredAt: null, archivingAt: null, diffStat: null,
    },
    {
      ref: wGroups, hostId: "host-a", project: pGroups, pinnedAt: null, labels: [], background: false,
      branch: "main", createdAt: "2026-01-04T00:00:00Z", lastPromptAt: null, parentAgent: null,
      indicator: "done", indicatorLabel: null, id: "ws-groups", projectId: "paseo-project-groups",
      projectDisplayName: "paseo-project-groups", name: "项目分组插件", title: "项目分组插件",
      status: "done", statusEnteredAt: null, archivingAt: null, diffStat: { additions: 961, deletions: 63 },
    },
  ];

  const agents = [
    {
      ref: aCli, hostId: "host-a", workspace: wCli, parentAgent: null, id: "ag-cli", workspaceId: "ws-cli",
      status: "idle", background: false, createdAt: "2026-01-01T00:00:00Z", title: "MOM CLI",
      requiresAttention: false,
    },
    {
      ref: aRep, hostId: "host-a", workspace: wRep, parentAgent: aCli, id: "ag-rep", workspaceId: "ws-rep",
      status: "idle", background: false, createdAt: "2026-01-02T00:00:00Z", title: "MOM报表",
      requiresAttention: false,
    },
    {
      ref: aPerm, hostId: "host-b", workspace: wPerm, parentAgent: aCli, id: "ag-perm", workspaceId: "ws-perm",
      status: "running", background: false, createdAt: "2026-01-03T00:00:00Z", title: "MOM 权限工作台",
      requiresAttention: false,
    },
    {
      ref: aGroups, hostId: "host-a", workspace: wGroups, parentAgent: null, id: "ag-groups", workspaceId: "ws-groups",
      status: "idle", background: false, createdAt: "2026-01-04T00:00:00Z", title: "项目分组插件",
      requiresAttention: false,
    },
  ];

  const groups = [
    { id: "mom", name: "MOM", projects: [pCli.key, pRep.key, pPerm.key] },
    { id: "paseo", name: "paseo插件", projects: [pGroups.key] },
  ];

  return {
    refs: { pCli, pRep, pPerm, pGroups, wCli, wRep, wPerm, wGroups, aCli, aRep, aPerm, aGroups },
    projects, workspaces, agents, groups,
  };
}
module.exports = { assert, existsSync, readFileSync, path, test, vm, React, act, create, ts, ROOT, theme, resolveTs, createLoader, ref, plain, textOf, flattenStyle, makeHarness, sampleCrossProjectData };
