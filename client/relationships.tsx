import {
  type AgentRef,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { useAgent, useAgents, useWorkspace, useWorkspaces } from "./navigation-data";
import { effectiveIndicator, type Indicator } from "./model";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useT } from "./i18n";
import { useLook } from "./look";
import { compareWorkspaceTimes } from "./model";
import { relationshipRows, type AgentRelationships } from "./relationship-model";
import { familyColor, withAlpha } from "./relationship-rail";
import { agentIndicator } from "./model";
import { MetaLine, StatusDot, TimeAgo, WorkspaceRow, indicatorColor, useRowStyles } from "./rows";
import { sidebarNavProps } from "./web";
import { useWorkspacePathHover } from "./workspace-tooltip";
import { useDecorations } from "./decor";
import { useChatTitle } from "./chat-title";

export interface RelationshipActions {
  externalRows?: ReadonlyMap<string, import("./external-relations").ExternalRow>;
  hoveredWorkspace?: string | null;
  hoverWorkspace?(key: string | null): void;
  view: PluginSidebarViewProps;
  model: AgentRelationships;
  highlighted: ReadonlySet<string>;
  open(agent: AgentRef): void;
  hover(key: string | null): void;
  register(key: string, node: View | null): void;
  refresh(): void;
  refreshSync?(): void;
}

function isAgentSelected(sidebar: RelationshipActions, agent: AgentRef, singleWorkspace?: WorkspaceRef): boolean {
  const activeAgent = sidebar.view.active.agent;
  if (activeAgent) {
    const root = sidebar.model.rootOf.get(activeAgent.key);
    if (root && sidebar.model.agents.has(root.key)) return root.key === agent.key;
  }
  return !!singleWorkspace && sidebar.view.active.workspace?.key === singleWorkspace.key;
}

/** Quiet, non-expanding badge on parent rows echoing the family rail color. */
function ChildBadge({
  count,
  familyHex,
  highlighted,
  theme,
}: {
  count: number;
  familyHex: string;
  highlighted: boolean;
  theme: PluginSidebarViewProps["theme"];
}) {
  const t = useT();
  const look = useLook();
  const styles = useRowStyles(theme);
  const iconColor = highlighted ? familyHex : withAlpha(familyHex, 0.85);
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("relation.children", { count })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        flexShrink: 0,
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: highlighted ? withAlpha(familyHex, 0.55) : withAlpha(familyHex, 0.3),
        backgroundColor: highlighted ? withAlpha(familyHex, 0.12) : undefined,
      }}
    >
      <Icon name="GitFork" size={Math.max(9, look.small - 1)} color={iconColor} />
      <Text selectable={false} numberOfLines={1} style={[styles.detail, highlighted ? { color: familyHex } : null]}>
        {t("relation.count", { count })}
      </Text>
    </View>
  );
}

function RelationAnchor({
  agentKeys,
  rowIndex,
  sidebar,
  children,
}: {
  agentKeys: readonly string[];
  rowIndex?: number;
  sidebar: RelationshipActions;
  children: ReactNode;
}) {
  const register = sidebar.register;
  const nodeRef = useRef<View | null>(null);
  const keysRef = useRef(agentKeys);
  const nextKeys = useRef(agentKeys);
  nextKeys.current = agentKeys;
  const signature = JSON.stringify(agentKeys);
  const ref = useCallback((node: View | null) => {
    nodeRef.current = node;
    for (const key of keysRef.current) register(key, node);
  }, [register]);
  useLayoutEffect(() => {
    for (const key of keysRef.current) if (!nextKeys.current.includes(key)) register(key, null);
    keysRef.current = nextKeys.current;
    if (nodeRef.current) for (const key of keysRef.current) register(key, nodeRef.current);
  }, [signature, register]);
  const previousIndex = useRef(rowIndex);
  useLayoutEffect(() => {
    if (previousIndex.current !== rowIndex) {
      previousIndex.current = rowIndex;
      (sidebar.refreshSync ?? sidebar.refresh)();
    }
  }, [rowIndex, sidebar.refreshSync, sidebar.refresh]);
  return (
    <View ref={ref} collapsable={false} onLayout={event => {
      const rect = event?.nativeEvent?.layout;
      if (!rect || (rect.width > 0 && rect.height > 0)) sidebar.refresh();
    }}>
      {children}
    </View>
  );
}

function TreeGuides({
  depth,
  last,
  guides,
  step,
  baseIndent,
  color,
}: {
  depth: number;
  last: boolean;
  guides: readonly boolean[];
  step: number;
  baseIndent: number;
  color: string;
}) {
  if (depth <= 0) return null;
  const visibleDepth = Math.min(4, depth);
  const elbowX = baseIndent + (visibleDepth - 1) * step + 3;
  return (
    <>
      {guides.slice(0, visibleDepth - 1).map((active, level) =>
        active ? (
          <View
            key={level}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: baseIndent + level * step + 3,
              top: 0,
              bottom: 0,
              width: 1,
              backgroundColor: color,
            }}
          />
        ) : null,
      )}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: elbowX,
          top: 0,
          height: last ? "50%" : "100%",
          width: 1,
          backgroundColor: color,
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: elbowX,
          top: "50%",
          width: Math.max(6, step - 5),
          height: 1,
          backgroundColor: color,
        }}
      />
    </>
  );
}

function AgentRowContent({
  agent,
  workspaceRef,
  title: agentTitle,
  indicator: agentStatus,
  indent,
  sidebar,
  last,
  branchDepth,
  guides,
  treeStep,
  treeBase,
  hostLabel,
}: {
  agent: AgentRef;
  workspaceRef: WorkspaceRef;
  title: string | null;
  indicator: Indicator;
  indent: number;
  sidebar: RelationshipActions;
  last: boolean;
  branchDepth: number;
  guides: readonly boolean[];
  treeStep: number;
  treeBase: number;
  hostLabel?: string | null;
}) {
  const look = useLook();
  const chatTitle = useChatTitle(workspaceRef.key);
  const nameColor = useDecorations().get("workspaces", workspaceRef.key).color;
  const workspace = useWorkspace(workspaceRef, (item) => ({
    title: (look.workspaceTitle === "branch" ? item.branch : null) ?? item.title ?? item.name,
    project: item.projectDisplayName,
    additions: item.diffStat?.additions ?? 0,
    deletions: item.diffStat?.deletions ?? 0,
    indicator: effectiveIndicator(item),
    directory: item.directory,
    branch: item.branch,
    labels: item.labels,
    enteredAt: item.statusEnteredAt,
    indicatorLabel: item.indicatorLabel,
  }));
  const [hovered, setHovered] = useState(false);
  const { view, model } = sidebar;
  const theme = view.theme;
  const t = useT();
  const styles = useRowStyles(theme);

  const singleRoot = (model.byWorkspace.get(workspaceRef.key)?.length ?? 0) === 1;
  const configuredTitle = singleRoot
    ? look.workspaceTitle === "branch" ? workspace?.branch : look.workspaceTitle === "chat" ? chatTitle : null
    : null;
  const title = configuredTitle ?? agentTitle ?? workspace?.title ?? agent.id;
  const branch = look.showBranch && workspace?.branch && workspace.branch !== title ? workspace.branch : null;
  const labels = look.showLabels ? workspace?.labels ?? [] : [];
  const meta = !!branch || labels.length > 0;
  const active = isAgentSelected(sidebar, agent, singleRoot ? workspaceRef : undefined);
  // A workspace's only agent shows the workspace status, as By project does, which also counts
  // subagents working in that workspace's tabs.
  const status = singleRoot && workspace ? workspace.indicator : agentStatus;
  const running = status === "running" || status === "waiting";
  const indicator = indicatorColor(status, theme);
  const showDiff = look.trailing === "diff" && ((workspace?.additions ?? 0) > 0 || (workspace?.deletions ?? 0) > 0);
  const statusLabel = status === "waiting" ? t("status.waiting") : singleRoot ? workspace?.indicatorLabel : null;
  const pathHover = useWorkspacePathHover(status === "waiting" ? [statusLabel, workspace?.directory].filter(Boolean).join("\n") : workspace?.directory);
  const lineColor = sidebar.highlighted.has(agent.key) ? theme.colors.accent : theme.colors.border;

  return (
    <RelationAnchor agentKeys={[agent.key]} sidebar={sidebar}>
      <View
        style={[
          styles.rounded,
          active
            ? styles.selected
            : sidebar.highlighted.has(agent.key)
              ? { backgroundColor: theme.colors.surface1 }
              : null,
          {
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: indent,
            paddingRight: 8,
            gap: 5,
          },
        ]}
      >
        <TreeGuides
          depth={branchDepth}
          last={last}
          guides={guides}
          step={treeStep}
          baseIndent={treeBase}
          color={lineColor}
        />
        <Pressable
          {...sidebarNavProps({ pgNav: "", pgAgent: agent.key })}
          ref={pathHover.ref}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
          accessibilityLabel={statusLabel ? t("workspace.openWithStatus", { name: title, status: statusLabel }) : t("workspace.open", { name: title })}
          onPress={() => sidebar.open(agent)}
          onHoverIn={() => {
            pathHover.onHoverIn();
            setHovered(true);
            sidebar.hover(agent.key);
          }}
          onHoverOut={() => {
            pathHover.onHoverOut();
            setHovered(false);
            sidebar.hover(null);
          }}
          style={{
            flex: 1,
            flexDirection: "row",
            minWidth: 0,
            alignItems: "center",
            minHeight: look.row,
            paddingVertical: workspace?.project || meta ? 3 : 0,
            gap: 5,
          }}
        >
          {look.showStatusDots ? <StatusDot color={indicator} running={running} /> : null}
          <View style={{ flex: 1, minWidth: 0, gap: workspace?.project || meta ? 1 : 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text
                selectable={false}
                numberOfLines={1}
                style={[
                  styles.workspaceName,
                  singleRoot && nameColor ? { color: nameColor } : null,
                  active ? { opacity: 1, fontWeight: "600" } : hovered ? { opacity: 1 } : null,
                ]}
              >
                {title}
              </Text>
              {showDiff && workspace ? (
                <Text selectable={false} numberOfLines={1} style={[styles.detail, { flexShrink: 0 }]}>
                  <Text style={{ color: theme.colors.statusSuccess }}>+{workspace.additions}</Text>{" "}
                  <Text style={{ color: theme.colors.statusDanger }}>−{workspace.deletions}</Text>
                </Text>
              ) : look.trailing === "timestamp" && workspace?.enteredAt ? (
                <TimeAgo iso={workspace.enteredAt} style={[styles.detail, { flexShrink: 0 }]} />
              ) : null}
            </View>
            {workspace?.project ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
                <Icon name="Folder" size={Math.max(9, look.small - 1)} color={theme.colors.foregroundMuted} />
                <Text selectable={false} numberOfLines={2} style={[styles.detail, { flexShrink: 1, minWidth: 0 }]}>
                  {workspace.project}
                </Text>
                {hostLabel ? <Text selectable={false} numberOfLines={1} style={[styles.detail, {
                  flexShrink: 0, maxWidth: 96, paddingHorizontal: 5, borderWidth: 1,
                  borderRadius: 4, borderColor: theme.colors.border,
                }]}>{hostLabel}</Text> : null}
              </View>
            ) : null}
            {meta ? <MetaLine hostId={workspaceRef.hostId} branch={branch} labels={labels} theme={theme} /> : null}
          </View>
        </Pressable>
      </View>
    </RelationAnchor>
  );
}

function AgentRow({
  agent,
  indent,
  sidebar,
  last,
  branchDepth,
  guides,
  treeStep,
  treeBase,
  hostLabel,
}: {
  agent: AgentRef;
  indent: number;
  sidebar: RelationshipActions;
  last: boolean;
  branchDepth: number;
  guides: readonly boolean[];
  treeStep: number;
  treeBase: number;
  hostLabel?: (hostId: string) => string;
}) {
  const info = useAgent(agent, (item) => ({
    title: item.title,
    workspace: item.workspace,
    indicator: agentIndicator(item),
  }));
  if (!info) return null;
  return (
    <AgentRowContent
      agent={agent}
      workspaceRef={info.workspace}
      title={info.title}
      indicator={info.indicator}
      indent={indent}
      sidebar={sidebar}
      last={last}
      branchDepth={branchDepth}
      guides={guides}
      treeStep={treeStep}
      treeBase={treeBase}
      hostLabel={hostLabel ? hostLabel(info.workspace.hostId) : null}
    />
  );
}

export function RelationshipWorkspace({
  reference,
  indent,
  sidebar,
  onMenu,
  projectPrefix,
  rowIndex,
  onCreateWorkspace,
}: {
  reference: WorkspaceRef;
  indent: number;
  sidebar: RelationshipActions;
  onMenu: (ref: WorkspaceRef) => void;
  projectPrefix?: string;
  rowIndex?: number;
  onCreateWorkspace?: React.ComponentProps<typeof WorkspaceRow>["onCreateWorkspace"];
}) {
  const { model, view } = sidebar;
  const agents = model.byWorkspace.get(reference.key) ?? [];
  const related = agents.filter((agent) => model.parents.has(agent.key) || model.children.has(agent.key));
  const external = sidebar.externalRows?.get(reference.key);
  const keys = related.map(item => item.key);
  if (external) keys.push(external.key);
  const link = external && {
    label: [...external.labels].slice(0, 3).join(" · ").slice(0, 160),
    highlighted: sidebar.hoveredWorkspace === reference.key || external.neighbors.has(sidebar.hoveredWorkspace ?? ""),
    hover: (on: boolean) => sidebar.hoverWorkspace?.(on ? reference.key : null),
  };
  if (!related.length && external) {
    return <RelationAnchor agentKeys={keys} rowIndex={rowIndex} sidebar={sidebar}>
      <WorkspaceRow reference={reference} indent={indent} view={view} onMenu={onMenu} external={link}
        onCreateWorkspace={onCreateWorkspace} projectPrefix={projectPrefix} />
    </RelationAnchor>;
  }
  if (!related.length) {
    return <WorkspaceRow reference={reference} indent={indent} view={view} onMenu={onMenu} onCreateWorkspace={onCreateWorkspace} projectPrefix={projectPrefix} />;
  }
  const singleRoot = agents.length === 1;
  const activeKey = view.active.agent ? model.rootOf.get(view.active.agent.key)?.key ?? view.active.agent.key : null;
  const agent = related.find(item => item.key === activeKey && sidebar.highlighted.has(item.key)) ??
    related.find(item => sidebar.highlighted.has(item.key)) ?? related.find(item => item.key === activeKey) ?? related[0];
  const count = model.children.get(agent.key)?.length ?? 0;
  const highlighted = sidebar.highlighted.has(agent.key);

  return (
    <RelationAnchor agentKeys={keys} rowIndex={rowIndex} sidebar={sidebar}>
      <WorkspaceRow
        reference={reference}
        projectPrefix={projectPrefix}
        onCreateWorkspace={onCreateWorkspace}
        indent={indent}
        view={view}
        onMenu={onMenu}
        external={link}
        relation={{
          key: agent.key,
          highlighted,
          open: singleRoot ? () => sidebar.open(agent) : () => view.navigation.openWorkspace(reference),
          onHover: (hover) => sidebar.hover(hover ? agent.key : null),
          trailing:
            count > 0 ? (
              <ChildBadge
                count={count}
                familyHex={familyColor(agent.key)}
                highlighted={highlighted}
                theme={view.theme}
              />
            ) : null,
        }}
      />
    </RelationAnchor>
  );
}

/**
 * Row order for By relation, from the Sort setting. Name: by the agent's title, untitled agents
 * last. Created and Last prompt: by the agent's workspace in By project order, newest agent first.
 */
function useRelationOrder(model: AgentRelationships): (left: AgentRef, right: AgentRef) => number {
  const look = useLook();
  const sort = look.workspaceSort;
  const workspaces = useWorkspaces({ orderBy: compareWorkspaceTimes(sort === "name" ? "created" : sort) });
  const agents = useAgents({
    orderBy: sort === "name" ? compareAgentTitles : ["createdAt", "desc"],
  });
  return useMemo(() => {
    const workspaceRank = new Map(workspaces.map((ref, index) => [ref.key, index]));
    const agentRank = new Map(agents.map((ref, index) => [ref.key, index]));
    const rank = (ranks: ReadonlyMap<string, number>, key: string | undefined) =>
      (key === undefined ? undefined : ranks.get(key)) ?? Number.MAX_SAFE_INTEGER;
    const byWorkspace = (left: AgentRef, right: AgentRef) =>
      sort === "name" ? 0 : rank(workspaceRank, model.workspaces.get(left.key)) - rank(workspaceRank, model.workspaces.get(right.key));
    return (left, right) => byWorkspace(left, right) || rank(agentRank, left.key) - rank(agentRank, right.key);
  }, [agents, model, sort, workspaces]);
}

function compareAgentTitles(left: PluginAgentSnapshot, right: PluginAgentSnapshot): number {
  if (!left.title || !right.title) return Number(!left.title) - Number(!right.title);
  return left.title.localeCompare(right.title);
}

export function RelationshipsList({ sidebar, hostLabel }: { sidebar: RelationshipActions; hostLabel?: (hostId: string) => string }) {
  const { theme, layout } = sidebar.view;
  const styles = useRowStyles(theme);
  const t = useT();
  const order = useRelationOrder(sidebar.model);
  const nodes = useMemo(() => relationshipRows(sidebar.model, order), [sidebar.model, order]);
  if (!nodes.length) return <Text style={[styles.detail, { padding: 12 }]}>{t("relation.empty")}</Text>;
  const base = layout.compact ? 10 : 12;
  const step = layout.compact ? 12 : 14;
  return (
    <View style={{ paddingTop: 4, gap: 2 }}>
      {nodes.map(({ agent, depth, last, guides }) => (
        <AgentRow
          key={agent.key}
          agent={agent}
          sidebar={sidebar}
          indent={base + Math.min(4, depth) * step}
          last={last}
          branchDepth={depth}
          guides={guides}
          treeStep={step}
          treeBase={base}
          hostLabel={hostLabel}
        />
      ))}
    </View>
  );
}
