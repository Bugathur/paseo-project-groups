const assert = require("node:assert/strict");

const { test } = require("node:test");

const React = require("react");

const { act, create } = require("react-test-renderer");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const theme = {
  colors: {
    surface0: "#ffffff",
    foregroundMuted: "#666666",
    accent: "#008800",
    statusWarning: "#cc8800",
    statusDanger: "#cc0000",
    statusSuccess: "#00aa00",
    border: "#cccccc",
  },
};

const noop = () => {};

function load(file, modules) {
  return require('./plugin.cjs').createClientLoader({
    ...modules, './navigation-data': modules['@getpaseo/plugin/client'],
  })(file);
}

const model = load("model.ts", {});

function render(name, props, { showFoldedStatus, statuses, workspaces = [] }) {
  const queries = [];
  const rows = load("rows.tsx", {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { View: "View", Text: "Text", Pressable: "Pressable" },
    "@getpaseo/plugin/client": {
      useProject: (_ref, selector) => selector({ displayName: "Project" }),
      useWorkspaces: (query) => {
        queries.push(query);
        if (!query.groupBy) return workspaces.filter(query.where).map((item) => item.ref);
        return statuses.map((key) => ({ key, title: null, color: null, items: [] }));
      },
    },
    "@getpaseo/plugin/client/ui": { Icon: "Icon", TextInput: "Input" },
    "./chat-title": { useChatTitle: () => null },
    "./new-chat": { NewChatButton: () => null },
    "./provider-refresh": { ProviderRefreshButton: () => null },
    "./workspace-tooltip": { useActionTooltip: (_label, onHoverIn) => ({ onHoverIn }), useWorkspacePathHover: () => ({ ref: null, onHoverIn() {}, onHoverOut() {} }) },
    "./i18n": { useT: () => (key) => key },
    "./model": model,
    "./project-icon": { ProjectIcon: "ProjectIcon" },
    "./running-spinner": { RunningSpinner: "RunningSpinner" },
    "./labels": { LabelChip: "LabelChip", labelKey: (name) => name.toLowerCase(), useLabelCatalog: () => ({ labels: null, refresh() {} }) },
    "./look": { useLook: () => ({ icon: 13, showFoldedStatus, showPinned: true }) },
    "./drag": {
      useDrag: () => ({ recentlyDropped: () => false }),
      useDragSlot: () => null,
      useDragHandle: () => ({}),
    },
    "./decor": {
      DecorIcon: "DecorIcon",
      useDecorations: () => ({ get: () => ({ color: null, icon: null }) }),
    },
    "./web": { sidebarNavProps: () => ({}) },
  });
  let renderer;
  act(() => {
    renderer = create(React.createElement(rows[name], props));
  });
  const badges = renderer.root.findAll((node) =>
    String(node.props.accessibilityLabel ?? "").startsWith("status."),
  );
  const slots = renderer.root.findAll(
    (node) =>
      node.type === "View" &&
      !node.props.accessibilityLabel &&
      node.props.style?.width === 12 &&
      node.props.style?.height === 12,
  );
  const fills = renderer.root.findAll(
    (node) => node.type === "View" && node.props.pointerEvents === "none" && node.props.style?.opacity === 0.5,
  );
  return { badges, slots, fills, queries, renderer };
}

function groupHeader({ collapsed, showFoldedStatus, statuses, active = null, workspaces }) {
  const props = {
    group: { id: "group", name: "Work", projects: ["p1"] },
    statusKeys: ["p1", "p1-sub"],
    count: 1,
    collapsed,
    renaming: false,
    dragging: false,
    view: { theme, layout: { compact: true }, active: { workspace: active } },
    onToggle: noop,
    onStartRename: noop,
    onRename: noop,
    onCancelRename: noop,
    onDelete: noop,
  };
  return render("GroupHeader", props, { showFoldedStatus, statuses, workspaces });
}

const listed = { pinnedAt: null, background: false, archivingAt: null };

const openSub = { ...listed, ref: { key: "w1" }, project: { key: "p1-sub" } };

// The model runs in its own VM context; compare plain copies of its objects.
const plain = (value) => JSON.parse(JSON.stringify(value));

const layoutOf = (groups, parents, order) => {
  const layout = model.sidebarLayout(groups, parents, order);
  return plain({
    groups: Object.fromEntries(layout.groups),
    ungrouped: layout.ungrouped,
    children: Object.fromEntries(layout.children),
    missingParents: layout.missingParents,
  });
};
module.exports = { assert, test, React, act, create, theme, noop, load, model, render, groupHeader, listed, openSub, plain, layoutOf };
