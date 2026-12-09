import {
  useHosts,
  useRpc,
  useSettings,
  type AgentRef,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { useAgents, useProjects, useWorkspaces } from "./navigation-data";
import { Icon, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { projectIdsRpc } from "../shared/rpc";
import { removeProject } from "./remove-project";
import {
  appearanceDocument,
  layoutDocument,
  type Decoration,
  type DecorationKind,
  type DecorationsValues,
  type ProjectGroup,
} from "../shared/settings";
import {
  DecorateDialog,
  DecorationsContext,
  DecorIcon,
  EMPTY_DECORATION,
  isEmptyDecoration,
  useDecorations,
  type DecorateTarget,
  type Decorations,
} from "./decor";
import { DeleteGroupDialog, ProjectMenuDialog, RemoveProjectDialog, WorkspaceMenuDialog } from "./dialogs";
import { DragProvider, useDragController } from "./drag";
import type { Hit } from "./hit";
import { useT } from "./i18n";
import { DisplayMenuButton } from "./display-menu";
import { DEFAULT_APPEARANCE, LookContext, lookFrom, useLook } from "./look";
import { ProjectIcon } from "./project-icon";
import {
  addGroup,
  canNest,
  dropProjects,
  foldAllKeys,
  groupOfProject,
  moveGroup,
  nestProject,
  nextGroupName,
  placeProject,
  parseProjectKey,
  projectSettingsPath,
  removeGroup,
  renameGroup,
  sectionOf,
  sidebarLayout,
  type DragSubject,
  type DropTarget,
  type Parents,
  type Placement,
} from "./model";
import {
  EmptyGroupRow,
  GroupHeader,
  HostSection,
  ProjectBlock,
  SectionHeading,
  TextButton,
  UngroupedHeader,
  WorkspaceRow,
  useRowStyles,
} from "./rows";
import { useOptimisticSettings, type SettingsTransform } from "./save";
import { SyncCache, useSyncedConfiguration } from "./sync-settings";
import { activeFamily, agentRelationships, relationshipFamilies } from "./relationship-model";
import { RelationshipRail, useRelationshipRail } from "./relationship-rail";
import { relationshipWorkspaceVisible } from "./relationship-visibility";
import { RelationshipWorkspace, RelationshipsList, type RelationshipActions } from "./relationships";
import { bindSidebarKeys } from "./web";
import { ChatTitles } from "./chat-title";
import { groupAncestors, groupParent, groupPath, moveGroupInto } from "./group-tree";
import { WorkspaceTooltipProvider, useWorkspaceTooltip } from "./workspace-tooltip";
import { navigateTo } from "./navigation";
import { useGroupProjectCreation } from "./group-project-creation";
import { useRevealActiveWorkspace } from "./reveal-active-workspace";

const UNGROUPED_KEY = "u";
const WEB = Platform.OS === "web";

const EMPTY_GROUPS: readonly ProjectGroup[] = [];
const EMPTY_KEYS: readonly string[] = [];
const EMPTY_PARENTS: Parents = {};
/** Startup and reconnects settle before a missing parent is checked with the daemon. */
const PARENT_CHECK_DELAY_MS = 3000;
const PARENT_CHECK_RETRY_MS = 30_000;
const EMPTY_DECORATIONS: DecorationsValues = { groups: {}, projects: {}, workspaces: {} };

type Theme = PluginSidebarViewProps["theme"];

type Dialog =
  | { kind: "group-menu"; group: ProjectGroup }
  | { kind: "project"; reference: ProjectRef; workspace?: WorkspaceRef }
  | { kind: "remove-project"; reference: ProjectRef }
  | { kind: "workspace"; reference: WorkspaceRef }
  | { kind: "delete-group"; group: ProjectGroup }
  | { kind: "decorate"; target: DecorateTarget };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function DropIndicator({ hit, theme }: { hit: Hit; theme: Theme }) {
  const indicator = hit.indicator;
  if (indicator.kind === "line") {
    return (
      <View
        style={{
          position: "absolute",
          left: 8,
          right: 8,
          top: indicator.y - 1,
          height: 2,
          borderRadius: 1,
          backgroundColor: theme.colors.accent,
          pointerEvents: "none",
        }}
      />
    );
  }
  return (
    <View
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        top: indicator.y,
        height: indicator.height,
        borderRadius: 6,
        borderWidth: 1.5,
        borderColor: theme.colors.accent,
        pointerEvents: "none",
      }}
    />
  );
}

function Ghost({ subject, reference, y, theme }: {
  subject: DragSubject;
  reference?: ProjectRef;
  y: Animated.Value;
  theme: Theme;
}) {
  const look = useLook();
  const decoration = useDecorations().get(
    subject.kind === "group" ? "groups" : "projects",
    subject.kind === "group" ? subject.id : subject.key,
  );
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 20,
        right: 8,
        top: 0,
        minHeight: look.row,
        // Opaque with a shadow so rows underneath never show through the dragged row.
        shadowColor: "#000",
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 6,
        paddingHorizontal: 10,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.accent,
        backgroundColor: theme.colors.surface1,
        pointerEvents: "none",
        transform: [{ translateY: y }],
      }}
    >
      {reference ? (
        <ProjectIcon
          reference={reference}
          icon={decoration.icon}
          color={decoration.color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      ) : (
        <DecorIcon
          icon={decoration.icon}
          fallback={subject.kind === "group" ? "Layers" : "Folder"}
          color={decoration.color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      )}
      <Text
        numberOfLines={1}
        style={{
          color: decoration.color ?? theme.colors.foreground,
          fontSize: look.text,
          lineHeight: look.line,
        }}
      >
        {subject.label}
      </Text>
    </Animated.View>
  );
}

function StatusMessage({
  message,
  view,
  actions,
}: {
  message: string;
  view: PluginSidebarViewProps;
  actions?: { label: string; icon: string; onPress: () => void }[];
}) {
  const styles = useRowStyles(view.theme);
  return (
    <View style={{ padding: 12, gap: 4 }}>
      <Text style={styles.detail}>{message}</Text>
      {actions?.map((action) => (
        <TextButton
          key={action.label}
          icon={action.icon}
          label={action.label}
          view={view}
          onPress={action.onPress}
        />
      ))}
    </View>
  );
}

function ToolbarRow({
  view,
  allFolded,
  onCreateGroup,
  onFoldAll,
  byRelation,
  setByRelation,
}: {
  view: PluginSidebarViewProps;
  allFolded: boolean;
  onCreateGroup: () => void;
  onFoldAll: () => void;
  byRelation: boolean;
  setByRelation: (value: boolean) => void;
}) {
  const t = useT();
  const look = useLook();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingTop: 4,
        paddingBottom: 4,
        borderBottomWidth: 1,
        borderBottomColor: view.theme.colors.border,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <TextButton icon="FolderPlus" label={t("sidebar.newGroup")} view={view} onPress={onCreateGroup} />
      </View>
      <View
        style={{
          flexDirection: "row",
          flexShrink: 0,
          gap: 2,
          borderRadius: 6,
          padding: 2,
          borderWidth: 1,
          borderColor: view.theme.colors.border,
          backgroundColor: view.theme.colors.surface1,
        }}
      >
        {([false, true] as const).map((value) => {
          const selected = byRelation === value;
          const label = t(value ? "relation.relationships" : "relation.projects");
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              hitSlop={4}
              onPress={() => setByRelation(value)}
              style={{
                justifyContent: "center",
                minHeight: view.layout.compact ? 30 : 22,
                paddingHorizontal: 6,
                borderRadius: 4,
                backgroundColor: selected ? view.theme.colors.surface0 : undefined,
              }}
            >
              <Text
                selectable={false}
                numberOfLines={1}
                style={{
                  color: selected ? view.theme.colors.foreground : view.theme.colors.foregroundMuted,
                  fontSize: look.small,
                  lineHeight: look.smallLine,
                  fontWeight: selected ? "500" : "400",
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {/* Folds belong to the project view; the relation tree has none. */}
      {byRelation ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={allFolded ? t("sidebar.expandAll") : t("sidebar.collapseAll")}
          hitSlop={4}
          onPress={onFoldAll}
          style={{ padding: 6, borderRadius: 6 }}
        >
          <Icon
            name={allFolded ? "ChevronsUpDown" : "ChevronsDownUp"}
            size={look.icon}
            color={view.theme.colors.foregroundMuted}
          />
        </Pressable>
      )}
      <DisplayMenuButton view={view} />
    </View>
  );
}

export function GroupsView(view: PluginSidebarViewProps) {
  const appearance = useSettings(appearanceDocument);
  const look = useMemo(
    () => lookFrom(appearance.status === "ready" ? appearance.values : DEFAULT_APPEARANCE),
    [appearance],
  );
  return (
    <LookContext.Provider value={look}>
      <SyncCache />
      <WorkspaceTooltipProvider theme={view.theme}>
        <ChatTitles><GroupsList {...view} /></ChatTitles>
      </WorkspaceTooltipProvider>
    </LookContext.Provider>
  );
}

function GroupsList(view: PluginSidebarViewProps) {
  const { hide: hideTooltip } = useWorkspaceTooltip();
  const { groupsState, decorationsState, configState } = useSyncedConfiguration();
  const configRef = useRef(configState);
  configRef.current = configState;
  const layoutState = useSettings(layoutDocument);
  const projectIdsCall = useRpc(projectIdsRpc);
  const toast = useToast();
  const t = useT();
  const look = useLook();
  const styles = useRowStyles(view.theme);

  const { values: configuration, save: saveConfiguration } = useOptimisticSettings(configState);
  const { values: layoutValues, save: saveLayout } = useOptimisticSettings(layoutState);
  const decorationValues = configuration?.decorations ?? EMPTY_DECORATIONS;
  const groups = configuration?.groups.groups ?? EMPTY_GROUPS;
  const parents = configuration?.groups.parents ?? EMPTY_PARENTS;
  const collapsedList = layoutValues?.collapsed ?? EMPTY_KEYS;
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList]);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const renamingRef = useRef<string | null>(null);
  renamingRef.current = renamingId;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [removing, setRemoving] = useState(false);
  const closeDialog = useCallback(() => setDialog(null), []);

  const projects = useProjects({ orderBy: "displayName" });
  const pinned = useWorkspaces({
    where: (item) =>
      look.showPinned && !!item.pinnedAt && (look.showBackground || !item.background) && !item.archivingAt,
    orderBy: "pinnedAt",
  });
  const [byRelation, setByRelation] = useState(false);
  const [hoveredAgent, setHoveredAgent] = useState<string | null>(null);
  const visibleWorkspaces = useWorkspaces({
    where: (item) => (look.showBackground || !item.background) && !item.archivingAt,
    groupBy: (item) => item.project.key,
  });
  const workspaceProjects = useMemo(() => {
    const result = new Map<string, string>();
    for (const group of visibleWorkspaces) {
      for (const workspace of group.items) result.set(workspace.key, group.key);
    }
    return result;
  }, [visibleWorkspaces]);
  const agentGroups = useAgents({
    where: (agent) => !agent.background && workspaceProjects.has(agent.workspace.key),
    orderBy: ["createdAt", "asc"],
    groupBy: (agent) => agent.parentAgent
      ? [`w:${agent.workspace.key}`, `a:${agent.parentAgent.key}`]
      : `w:${agent.workspace.key}`,
  });
  const relationships = useMemo(() => agentRelationships(agentGroups), [agentGroups]);
  const families = useMemo(() => relationshipFamilies(relationships), [relationships]);
  const activeAgentKey = useMemo(() => {
    if (view.active.agent) {
      const root = relationships.rootOf.get(view.active.agent.key);
      if (root && relationships.agents.has(root.key)) return root.key;
    }
    const workspaceKey = view.active.workspace?.key;
    if (!workspaceKey) return null;
    const agents = relationships.byWorkspace.get(workspaceKey);
    return agents?.length === 1 ? agents[0].key : null;
  }, [relationships, view.active.agent, view.active.workspace]);
  const family = useMemo(
    () => activeFamily(relationships, hoveredAgent) ?? activeFamily(relationships, activeAgentKey),
    [activeAgentKey, hoveredAgent, relationships],
  );
  const highlighted = useMemo(
    () => new Set(family ? [family.parent.key, ...family.children.map((agent) => agent.key)] : []),
    [family],
  );

  const byKey = useMemo(() => new Map(projects.map((project) => [project.key, project])), [projects]);
  const order = useMemo(() => projects.map((project) => project.key), [projects]);
  const layout = useMemo(() => sidebarLayout(groups, parents, order), [groups, order, parents]);
  const refsOf = useCallback(
    (keys: readonly string[]) =>
      keys.map((key) => byKey.get(key)).filter((item): item is ProjectRef => item !== undefined),
    [byKey],
  );
  /** The keys plus their sub-projects, for the status of a folded section. */
  const withSubProjects = useCallback(
    (keys: readonly string[]) => keys.flatMap((key) => [key, ...(layout.children.get(key) ?? [])]),
    [layout],
  );

  // With projects from more than one host, Ungrouped is split by host and grouped projects carry a
  // small host tag. With a single host nothing changes, including the fold key of Ungrouped.
  const hosts = useHosts();
  const hostIds = useMemo(() => {
    const seen: string[] = [];
    for (const key of order) {
      const id = byKey.get(key)?.hostId ?? parseProjectKey(key)?.hostId;
      if (id && !seen.includes(id)) seen.push(id);
    }
    // The app's host order keeps the sections steady while hosts connect.
    const rank = (id: string) => {
      const index = hosts.findIndex((host) => host.serverId === id);
      return index < 0 ? hosts.length : index;
    };
    return seen.sort((left, right) => rank(left) - rank(right));
  }, [hosts, order, byKey]);
  const multiHost = hostIds.length > 1;
  const hostLabel = useCallback(
    (id: string) => hosts.find((host) => host.serverId === id)?.label || id,
    [hosts],
  );
  /** The fold key of the Ungrouped section a project shows in. */
  const ungroupedKeyOf = useCallback(
    (projectKey: string) => {
      const id = parseProjectKey(projectKey)?.hostId;
      return multiHost && id ? `${UNGROUPED_KEY}:${id}` : UNGROUPED_KEY;
    },
    [multiHost],
  );
  const ungroupedSections = useMemo(() => {
    const all = [{ hostId: null as string | null, foldKey: UNGROUPED_KEY, keys: layout.ungrouped }];
    if (!multiHost) return all;
    const split = hostIds
      .map((id) => ({
        hostId: id as string | null,
        foldKey: `${UNGROUPED_KEY}:${id}`,
        keys: layout.ungrouped.filter((key) => parseProjectKey(key)?.hostId === id),
      }))
      .filter((section) => section.keys.length > 0);
    // Keep one header as a drop target even when every project is in a group.
    return split.length ? split : all;
  }, [hostIds, layout, multiHost]);

  /**
   * `quiet` is for the automatic cleanup of removed parents. Another device may run the same
   * cleanup first; reapplying the operation then becomes a no-op.
   */
  const savePlacement = useCallback(
    async (transform: SettingsTransform<Placement>, { quiet = false }: { quiet?: boolean } = {}) => {
      const saved = await saveConfiguration(current => {
        const next = transform(current.groups);
        return next ? { ...current, groups: next } : null;
      });
      if (!saved && !quiet) toast.error(t("toast.groupsSaveFailed"));
      return saved;
    },
    [saveConfiguration, t, toast],
  );
  const saveGroups = useCallback(
    (transform: SettingsTransform<ProjectGroup[]>) => savePlacement(current => {
      const next = transform(current.groups);
      return next ? { ...current, groups: next } : null;
    }),
    [savePlacement],
  );

  const saveDecorations = useCallback(
    async (transform: SettingsTransform<DecorationsValues>) => {
      if (decorationsState.status !== "ready") {
        toast.error(t("toast.looksNotLoaded"));
        return;
      }
      const saved = await saveConfiguration(current => {
        const next = transform(current.decorations);
        return next ? { ...current, decorations: next } : null;
      });
      if (!saved) toast.error(t("toast.looksSaveFailed"));
    },
    [saveConfiguration, decorationsState.status, t, toast],
  );

  /** Updates one decoration against the current configuration. */
  const withDecoration = useCallback(
    (kind: DecorationKind, key: string, decoration: Decoration | null) => saveDecorations(current => {
      const bucket = { ...current[kind] };
      const had = key in bucket;
      if (!decoration || isEmptyDecoration(decoration)) {
        if (!had) return null;
        delete bucket[key];
      } else {
        bucket[key] = decoration;
      }
      return { ...current, [kind]: bucket };
    }),
    [saveDecorations],
  );

  /** Drops looks whose items are gone, so the stored document does not keep stale keys. */
  const withoutDecorations = useCallback(
    (values: DecorationsValues, removals: readonly [DecorationKind, readonly string[]][]): DecorationsValues | null => {
      let changed = false;
      const next = { ...values };
      for (const [kind, keys] of removals) {
        const bucket = { ...next[kind] };
        for (const key of keys) {
          if (!(key in bucket)) continue;
          delete bucket[key];
          changed = true;
        }
        next[kind] = bucket;
      }
      return changed ? next : null;
    },
    [],
  );

  const decorations = useMemo<Decorations>(
    () => ({
      values: decorationValues,
      get: (kind, key) => decorationValues[kind][key] ?? EMPTY_DECORATION,
      open: (target) => setDialog({ kind: "decorate", target }),
    }),
    [decorationValues],
  );

  const toggle = useCallback(
    (key: string) => {
      void saveLayout(({ collapsed }) => ({
        collapsed: collapsed.includes(key) ? collapsed.filter(item => item !== key) : [...collapsed, key],
      }));
    },
    [saveLayout],
  );
  /** Every group, Ungrouped section, project and sub-project. */
  const foldKeys = useMemo(
    () => [
      ...groups.map((group) => `g:${group.id}`),
      ...(look.groupByHost ? groups.flatMap(group => hostIds.map(id => `h:${JSON.stringify([group.id, id])}`)) : []),
      ...ungroupedSections.map((section) => section.foldKey),
      ...order.map((key) => `p:${key}`),
    ],
    [groups, order, ungroupedSections, hostIds, look.groupByHost],
  );
  const allFolded = foldKeys.every((key) => collapsed.has(key));
  const foldAll = useCallback(() => {
    void saveLayout(({ collapsed }) => ({ collapsed: foldAllKeys(collapsed, foldKeys) }));
  }, [foldKeys, saveLayout]);
  const toggleGroup = useCallback((id: string) => toggle(`g:${id}`), [toggle]);
  const toggleProject = useCallback((key: string) => toggle(`p:${key}`), [toggle]);

  /** Unfolds sections so a project the user just moved is visible where it landed. */
  const reveal = useCallback(
    (keys: readonly string[]) => {
      void saveLayout(({ collapsed }) => {
        const next = collapsed.filter(item => !keys.includes(item));
        return next.length < collapsed.length ? { collapsed: next } : null;
      });
    },
    [saveLayout],
  );

  const projectCreation = useGroupProjectCreation({
    projects, groups, parents, ready: configState.status === "ready", save: savePlacement, reveal,
  });

  const revealProject = useCallback((project: string) => {
    const containingProject = parents[project];
    const section = sectionOf(layout, project);
    const folds = [`p:${project}`, ...(containingProject ? [`p:${containingProject}`] : [])];
    if (section !== undefined) {
      folds.push(section === null ? ungroupedKeyOf(containingProject ?? project) : `g:${section}`);
      if (section) {
        folds.push(...groupAncestors(groups, section).map(id => `g:${id}`));
        const hostId = byKey.get(containingProject ?? project)?.hostId ?? parseProjectKey(project)?.hostId;
        if (hostId) folds.push(`h:${JSON.stringify([section, hostId])}`);
      }
    }
    reveal(folds);
  }, [parents, layout, ungroupedKeyOf, groups, byKey, reveal]);

  const openProjectWorkspace = useCallback((reference: ProjectRef) => {
    // Reveal before leaving for the native form too: the sidebar may remount on its return.
    revealProject(reference.key);
    view.navigation.openProject(reference);
  }, [revealProject, view.navigation]);

  useRevealActiveWorkspace({
    workspaceKey: view.active.workspace?.key ?? null,
    projectKey: view.active.workspace ? workspaceProjects.get(view.active.workspace.key) : undefined,
    projectKeys: workspaceProjects.values(),
    ready: groupsState.status === "ready" && layoutState.status === "ready",
    reveal: revealProject,
  });

  const onDrop = useCallback(
    (subject: DragSubject, target: DropTarget) => {
      if (subject.kind === "project") {
        void savePlacement(({ groups, parents }) => {
          if (target.kind === "group-at" || target.kind === "group-into") return null;
          if (target.kind !== "ungroup" && !groups.some(group => group.id === target.groupId)) return null;
          return placeProject(groups, parents, subject.key, target);
        });
        return;
      }
      if (target.kind === "group-into") {
        void saveGroups(current => moveGroupInto(current, subject.id, target.groupId));
        reveal([`g:${target.groupId}`]);
      } else if (target.kind === "group-at") {
        const parentId = target.parentId ?? null;
        const before = groups[target.index]?.id;
        void saveGroups(current => {
          if (!current.some(group => group.id === subject.id) || parentId === subject.id ||
              (parentId && (!current.some(group => group.id === parentId) || groupAncestors(current, parentId).includes(subject.id)))) return null;
          const index = before === undefined ? current.length : current.findIndex(group => group.id === before);
          if (index < 0) return null;
          const moved = moveGroup(current, subject.id, index) ?? [...current];
          return moveGroupInto(moved, subject.id, parentId) ?? moved;
        });
      }
    },
    [groups, saveGroups, savePlacement, reveal],
  );

  const viewportRef = useRef<View>(null);
  const contentRef = useRef<View>(null);
  const scrollRef = useRef<NativeScrollView>(null);
  const drag = useDragController(viewportRef, scrollRef, onDrop);
  useEffect(() => { if (drag.subject) hideTooltip(); }, [drag.subject, hideTooltip]);
  const railFamilies = useMemo(
    () => (byRelation || !look.showRelations ? [] : families),
    [byRelation, families, look.showRelations],
  );
  const pinnedKeys = useMemo(() => new Set(pinned.map(workspace => workspace.key)), [pinned]);
  const visibility = useMemo(() => ({
    pinned: pinnedKeys, workspaceProjects, collapsed, layout, parents, groups,
    groupByHost: look.groupByHost, ungroupedKeyOf,
  }), [pinnedKeys, workspaceProjects, collapsed, layout, parents, groups, look.groupByHost, ungroupedKeyOf]);
  const hasVisibleFamily = useMemo(() => {
    const visible = (key: string) => {
      const workspace = relationships.workspaces.get(key);
      return !!workspace && relationshipWorkspaceVisible(workspace, visibility);
    };
    return railFamilies.some(family => visible(family.parent.key) && family.children.some(child => visible(child.key)));
  }, [railFamilies, relationships, visibility]);
  const railLayoutKey = JSON.stringify([groups, parents, order, collapsedList, [...pinnedKeys], look]);
  const {
    register,
    refresh,
    refreshSync,
    onContentLayout,
    revealAgent,
    onScroll: onRailScroll,
    onViewportHeight,
    rails,
    laneCount,
    gutterExtra,
  } = useRelationshipRail(railFamilies, contentRef, scrollRef, { layoutKey: railLayoutKey, hasVisibleFamily });

  /** Normal click/tap opens the agent directly without disturbing sidebar scroll or folds. */
  const openAgent = useCallback((agent: AgentRef) => {
    view.navigation.openAgent(agent);
  }, [view.navigation]);

  /** Explicit keyboard jump unfolds collapsed sections and minimally scrolls only when off-screen. */
  const jumpToAgent = useCallback((agent: AgentRef) => {
    let wasCollapsed = false;
    const workspace = relationships.workspaces.get(agent.key);
    const project = workspace ? workspaceProjects.get(workspace) : undefined;
    if (!byRelation && project && !(workspace && pinnedKeys.has(workspace))) {
      const section = sectionOf(layout, project);
      const containingProject = parents[project];
      const folds = [`p:${project}`];
      if (containingProject) folds.push(`p:${containingProject}`);
      if (section !== undefined) {
        folds.push(section === null ? ungroupedKeyOf(containingProject ?? project) : `g:${section}`);
        if (section) {
          folds.push(...groupAncestors(groups, section).map(id => `g:${id}`));
          const hostId = byKey.get(containingProject ?? project)?.hostId ?? parseProjectKey(project)?.hostId;
          if (hostId) folds.push(`h:${JSON.stringify([section, hostId])}`);
        }
      }
      wasCollapsed = folds.some((foldKey) => collapsed.has(foldKey));
      if (wasCollapsed) reveal(folds);
    }
    revealAgent(agent.key, { focus: true, wasCollapsed });
    view.navigation.openAgent(agent);
  }, [byKey, byRelation, collapsed, groups, layout, parents, pinnedKeys, relationships, reveal, revealAgent, ungroupedKeyOf, view.navigation, workspaceProjects]);

  useEffect(() => bindSidebarKeys(viewportRef.current, (key, direction) => {
    const parent = relationships.parents.get(key);
    if (direction === "parent") {
      if (!parent) return false;
      jumpToAgent(parent);
      return true;
    }
    if (parent) {
      const siblings = relationships.children.get(parent.key);
      if (!siblings || siblings.length < 2) return false;
      const index = siblings.findIndex((agent) => agent.key === key);
      const step = direction === "next" ? 1 : siblings.length - 1;
      jumpToAgent(siblings[(index + step) % siblings.length]);
      return true;
    }
    const children = relationships.children.get(key);
    if (!children?.length) return false;
    jumpToAgent(direction === "next" ? children[0] : children[children.length - 1]);
    return true;
  }), [jumpToAgent, relationships, groupsState.status, layoutState.status]);

  const switchMode = (next: boolean) => {
    if (next === byRelation) return;
    setByRelation(next);
    setHoveredAgent(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const createGroup = useCallback((parentId: string | null = null) => {
    const { id } = addGroup([], "");
    setRenamingId(id);
    void saveGroups(current => parentId && !current.some(group => group.id === parentId) ? null : [
      { id, name: nextGroupName(current, number => t("group.defaultName", { number })), projects: [], parentId }, ...current,
    ]);
    if (parentId) reveal([parentId, ...groupAncestors(groups, parentId)].map(id => `g:${id}`));
  }, [groups, saveGroups, t, reveal]);

  const rename = useCallback(
    (id: string, name: string) => {
      // Submit and blur both arrive; only the first one counts.
      if (renamingRef.current !== id) return;
      renamingRef.current = null;
      setRenamingId(null);
      void saveGroups(current => renameGroup(current, id, name));
    },
    [saveGroups],
  );
  const cancelRename = useCallback(() => {
    renamingRef.current = null;
    setRenamingId(null);
  }, []);

  const deleteGroup = useCallback(async (id: string, confirmed: boolean) => {
    const saved = await saveConfiguration(current => {
      const group = current.groups.groups.find(item => item.id === id);
      if (!group || (!confirmed && group.projects.length > 0)) return null;
      return {
        groups: { ...current.groups, groups: removeGroup(current.groups.groups, id) },
        decorations: withoutDecorations(current.decorations, [["groups", [id]]]) ?? current.decorations,
      };
    });
    if (!saved) toast.error(t("toast.groupsSaveFailed"));
    else if (!confirmed) {
      const state = configRef.current;
      const remaining = state.status === "ready" ? state.values.groups.groups.find(group => group.id === id) : null;
      if (remaining?.projects.length) setDialog(current => current ?? { kind: "delete-group", group: remaining });
    }
  }, [saveConfiguration, withoutDecorations, toast, t]);

  const requestDelete = useCallback(
    (id: string) => {
      const group = groups.find((item) => item.id === id);
      if (!group) return;
      if (group.projects.length > 0) {
        setDialog({ kind: "delete-group", group });
        return;
      }
      void deleteGroup(id, false);
    },
    [groups, deleteGroup],
  );

  const openProjectMenu = useCallback(
    (reference: ProjectRef) => setDialog({ kind: "project", reference }),
    [],
  );
  const openWorkspaceMenu = useCallback(
    (reference: WorkspaceRef) => setDialog({ kind: "workspace", reference }),
    [],
  );
  const openProjectSettings = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      navigateTo(projectSettingsPath(reference));
      view.dismiss();
    },
    [view],
  );

  const chooseGroup = useCallback(
    (reference: ProjectRef, groupId: string | null) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => {
        if (!(reference.key in parents) && groupOfProject(groups, reference.key) === groupId) return null;
        if (groupId !== null && !groups.some(group => group.id === groupId)) return null;
        return placeProject(groups, parents, reference.key, groupId === null ? { kind: "ungroup" } : { kind: "into-group", groupId });
      });
      reveal(groupId === null ? [ungroupedKeyOf(reference.key)] : [
        `g:${groupId}`, ...groupAncestors(groups, groupId).map(id => `g:${id}`),
        `h:${JSON.stringify([groupId, reference.hostId])}`,
      ]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  const chooseParent = useCallback(
    (reference: ProjectRef, parentKey: string) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => nestProject(groups, parents, reference.key, parentKey));
      const parentGroup = groupOfProject(groups, parentKey);
      reveal([`p:${parentKey}`, parentGroup === null ? ungroupedKeyOf(parentKey) : `g:${parentGroup}`]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  /** Back to the top level, right after its parent so it stays where the user was looking. */
  const unnest = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      const parent = parents[reference.key];
      if (parent === undefined) return;
      const groupId = groupOfProject(groups, parent);
      void savePlacement(({ groups, parents }) => {
        const parent = parents[reference.key];
        if (parent === undefined) return null;
        const groupId = groupOfProject(groups, parent);
        return placeProject(groups, parents, reference.key,
          groupId === null ? { kind: "ungroup" } : { kind: "project-after", groupId, projectKey: parent });
      });
      reveal([groupId === null ? ungroupedKeyOf(reference.key) : `g:${groupId}`]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  // A parent missing from the list may still be loading or on a reconnecting host. Only the
  // daemon's own answer that it has no such project counts as a removal; any failure keeps the
  // links and tries again later.
  const latest = useRef({ groups, parents, order, savePlacement });
  latest.current = { groups, parents, order, savePlacement };
  const missingParents = layout.missingParents.join("\n");
  const [parentCheck, setParentCheck] = useState(0);
  useEffect(() => {
    if (!missingParents || groupsState.status !== "ready") return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      projectIdsCall({}).then(
        (daemon) => {
          if (cancelled) return;
          const listed = new Set(daemon.projectIds);
          const gone = missingParents.split("\n").filter((key) => {
            const parsed = parseProjectKey(key);
            return parsed !== null && parsed.hostId === daemon.serverId && !listed.has(parsed.projectId);
          });
          if (!gone.length) return;
          const { order, savePlacement } = latest.current;
          void savePlacement(({ groups, parents }) => dropProjects(groups, parents, gone, order), { quiet: true });
        },
        () => {
          if (!cancelled) retry = setTimeout(() => setParentCheck((count) => count + 1), PARENT_CHECK_RETRY_MS);
        },
      );
    }, PARENT_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [groupsState.status, missingParents, parentCheck, projectIdsCall]);

  const confirmRemoveProject = useCallback(
    async (reference: ProjectRef, workspaceKeys: readonly string[]) => {
      setRemoving(true);
      try {
        const result = await removeProject(reference);
        setDialog(null);
        toast.show(
          result.removedWorkspaceIds.length
            ? t("project.removedWithWorkspaces", { count: result.removedWorkspaceIds.length })
            : t("project.removed"),
        );
        // Drop the removed project and its look so no stale key stays behind. Its sub-projects
        // take its place.
        const removedKeys = [...new Set([...workspaceKeys, ...result.removedWorkspaceIds.map(id => JSON.stringify([reference.hostId, id]))])];
        const saved = await saveConfiguration(current => ({
          groups: dropProjects(current.groups.groups, current.groups.parents, [reference.key], latest.current.order) ?? current.groups,
          decorations: withoutDecorations(current.decorations, [
            ["projects", [reference.key]], ["workspaces", removedKeys],
          ]) ?? current.decorations,
        }));
        if (!saved) toast.error(t("toast.groupsSaveFailed"));
      } catch (error) {
        toast.error(t("project.removeFailed", { reason: errorText(error) }));
      } finally {
        setRemoving(false);
      }
    },
    [saveConfiguration, t, toast, withoutDecorations],
  );

  if (configState.status === "loading" || layoutState.status === "loading") {
    return <StatusMessage message={t("sidebar.loading")} view={view} />;
  }
  if (configState.status === "error") {
    return (
      <StatusMessage
        message={t("sidebar.loadFailed", { reason: configState.error })}
        view={view}
        actions={[{ label: t("common.reload"), icon: "RefreshCw", onPress: () => void configState.reload() }]}
      />
    );
  }
  if (configState.status === "invalid") {
    return (
      <StatusMessage
        message={t("sidebar.invalid", { reason: configState.error })}
        view={view}
        actions={[
          { label: t("common.reload"), icon: "RefreshCw", onPress: () => void configState.reload() },
          ...(groupsState.status === "invalid" ? [{ label: t("sidebar.resetGroups"), icon: "RotateCcw", onPress: () => void groupsState.reset() }] : []),
        ]}
      />
    );
  }

  /**
   * Projects `reference` can go under: the other top-level projects of the section it shows in (its
   * parent's section for a sub-project), in sidebar order.
   */
  const parentChoices = (reference: ProjectRef): ProjectRef[] => {
    const parent = parents[reference.key];
    const section = sectionOf(layout, reference.key);
    if (section === undefined) return [];
    const keys = section === null ? layout.ungrouped : (layout.groups.get(section) ?? []);
    return refsOf(keys).filter(
      (item) => item.key === parent || canNest(parents, reference.key, item.key),
    );
  };

  const draggingKey =
    drag.subject?.kind === "project"
      ? drag.subject.key
      : drag.subject?.kind === "group"
        ? drag.subject.id
        : null;

  const sidebar: RelationshipActions = {
    view,
    model: relationships,
    highlighted,
    open: openAgent,
    hover: setHoveredAgent,
    register,
    refresh,
    refreshSync,
  };
  // With relationships off, the project view shows plain rows: no lines, child count or highlight.
  const renderWorkspace = (reference: WorkspaceRef, indent: number, projectPrefix?: string, rowIndex?: number) =>
    look.showRelations ? (
      <RelationshipWorkspace key={reference.key} reference={reference} indent={indent} sidebar={sidebar} onMenu={openWorkspaceMenu} projectPrefix={projectPrefix} rowIndex={rowIndex} />
    ) : (
      <WorkspaceRow key={reference.key} reference={reference} indent={indent} view={view} onMenu={openWorkspaceMenu} projectPrefix={projectPrefix} />
    );

  const projectBlock = (reference: ProjectRef, groupId: string | null, nested = false): ReactNode => {
    const children = nested
      ? []
      : refsOf(layout.children.get(reference.key) ?? []);
    return (
      <ProjectBlock
        key={reference.key}
        reference={reference}
        groupId={groupId}
        nested={nested}
        subProjects={children.map((child) => child.key)}
        collapsed={collapsed.has(`p:${reference.key}`)}
        dragging={draggingKey === reference.key}
        view={view}
        onToggle={toggleProject}
        onMenu={openProjectMenu}
        onCreateWorkspace={openProjectWorkspace}
        onRemove={(reference) => setDialog({ kind: "remove-project", reference })}
        renderWorkspace={renderWorkspace}
        // Inside a host's own Ungrouped section the header already names the host.
        hostLabel={multiHost && look.showHostTags && !look.groupByHost && groupId !== null ? hostLabel(reference.hostId) : null}
      >
        {children.map((child) => projectBlock(child, groupId, true))}
      </ProjectBlock>
    );
  };

  const groupProjectKeys = (id: string): string[] => groups
    .filter(group => group.id === id || groupAncestors(groups, group.id).includes(id))
    .flatMap(group => layout.groups.get(group.id) ?? []);

  const renderGroup = (group: ProjectGroup, depth: number, index: number): ReactNode => {
    const members = refsOf(layout.groups.get(group.id) ?? []);
    const children = groups.filter(child => groupParent(groups, child.id) === group.id);
    const folded = collapsed.has(`g:${group.id}`);
    return <View key={group.id} style={{ marginLeft: depth ? 10 : 0 }}>
      {index > 0 || (!depth && pinned.length) ? <View style={{ height: look.groupGap }} /> : null}
      <GroupHeader group={{ ...group, parentId: groupParent(groups, group.id) }}
        groupIndex={groups.findIndex(item => item.id === group.id)} statusKeys={withSubProjects(groupProjectKeys(group.id))}
        count={groupProjectKeys(group.id).length} collapsed={folded}
        renaming={renamingId === group.id} dragging={draggingKey === group.id} view={view}
        onToggle={toggleGroup} onStartRename={setRenamingId} onRename={rename}
        onCancelRename={cancelRename} onDelete={requestDelete}
        onAddProject={WEB ? selected => projectCreation.start(selected.id) : undefined}
        addingProject={projectCreation.busy}
        onMenu={(selected) => setDialog({ kind: "group-menu", group: selected })} />
      {folded ? null : <>
        {children.map((child, position) => renderGroup(child, depth + 1, position))}
        {look.groupByHost ? hostIds.map(id => {
          const projects = members.filter(project => project.hostId === id);
          if (!projects.length) return null;
          const key = `h:${JSON.stringify([group.id, id])}`;
          const closed = collapsed.has(key);
          return <HostSection key={key} groupId={group.id} hostId={id} title={hostLabel(id)}
            projects={withSubProjects(projects.map(project => project.key))} collapsed={closed} view={view} onToggle={() => toggle(key)}>
            {projects.map(project => projectBlock(project, group.id))}
          </HostSection>;
        }) : members.map(project => projectBlock(project, group.id))}
        {!members.length && !children.length ? <EmptyGroupRow groupId={group.id} view={view} /> : null}
      </>}
    </View>;
  };

  return (
    <DecorationsContext.Provider value={decorations}>
      <DragProvider value={drag.controller}>
        <View style={{ flex: 1 }}>
          <ToolbarRow
            view={view}
            allFolded={allFolded}
            onFoldAll={foldAll}
            byRelation={byRelation}
            setByRelation={switchMode}
            onCreateGroup={() => { switchMode(false); createGroup(); }}
          />
          <View
            ref={viewportRef}
            {...drag.surfaceHandlers}
            onLayout={(event) => onViewportHeight(event.nativeEvent.layout.height)}
            style={{ flex: 1 }}
          >
            <ScrollView
              ref={scrollRef}
              scrollEnabled={!drag.scrollLocked}
              scrollEventThrottle={16}
              onScroll={(event) => {
                hideTooltip();
                const y = event.nativeEvent.contentOffset.y;
                drag.controller.onScroll(y);
                onRailScroll(y);
              }}
              onContentSizeChange={(width, height) => { drag.controller.onContentHeight(height); onContentLayout(width, height); }}
              contentContainerStyle={{ paddingBottom: 24 }}
            >
              <View ref={contentRef} collapsable={false} onLayout={event => {
                const rect = event?.nativeEvent?.layout;
                if (rect) onContentLayout(rect.width, rect.height); else refresh();
              }} style={gutterExtra ? { paddingLeft: gutterExtra } : undefined}>
                {byRelation ? <RelationshipsList sidebar={sidebar} hostLabel={multiHost && look.showHostTags ? hostLabel : undefined} /> : <>
                  {pinned.length ? (
                    <View>
                      <SectionHeading title={t("sidebar.pinned")} view={view} />
                      {pinned.map((reference, index) => renderWorkspace(reference, 18, undefined, index))}
                    </View>
                  ) : null}

                  {groups.length === 0 ? (
                    <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
                      <Text style={styles.detail}>{t("sidebar.emptyHint")}</Text>
                    </View>
                  ) : null}

                  {groups.filter(group => groupParent(groups, group.id) === null).map((group, index) => renderGroup(group, 0, index))}

                  {/* Empty Ungrouped is only needed as a drop target while moving a project. */}
                  {ungroupedSections.filter((section) => section.keys.length > 0 || drag.subject?.kind === "project").map((section, index) => (
                    <Fragment key={section.foldKey}>
                      {index > 0 || groups.length || pinned.length ? (
                        <View style={{ height: look.groupGap }} />
                      ) : null}
                      <UngroupedHeader
                        projects={withSubProjects(section.keys)}
                        count={section.keys.length}
                        collapsed={collapsed.has(section.foldKey)}
                        view={view}
                        onToggle={() => toggle(section.foldKey)}
                        hostId={section.hostId}
                        hostLabel={section.hostId ? hostLabel(section.hostId) : null}
                      />
                      {collapsed.has(section.foldKey)
                        ? null
                        : refsOf(section.keys).map((reference) => projectBlock(reference, null))}
                    </Fragment>
                  ))}

                </>}
                <RelationshipRail rails={rails} laneCount={laneCount} activeParentKey={family?.parent.key ?? null} theme={view.theme} />
              </View>
              {drag.hit ? <DropIndicator hit={drag.hit} theme={view.theme} /> : null}
            </ScrollView>
            {drag.subject ? (
              <Ghost
                subject={drag.subject}
                reference={drag.subject.kind === "project" ? byKey.get(drag.subject.key) : undefined}
                y={drag.ghostY}
                theme={view.theme}
              />
            ) : null}
          </View>
        </View>

        {dialog?.kind === "group-menu" ? <Modal title={groupPath(groups, dialog.group.id)} open
          onOpenChange={(open) => { if (!open) closeDialog(); }}>
          <Modal.Content contentContainerStyle={{ padding: 8 }}>
            <TextButton icon="FolderPlus" label={t("group.newChild")} view={view}
              onPress={() => { const id = dialog.group.id; closeDialog(); createGroup(id); }} />
            {[null, ...groups.map(group => group.id)].map(parentId => {
              const next = moveGroupInto(groups, dialog.group.id, parentId);
              if (!next) return null;
              return <TextButton key={parentId ?? "root"} icon="CornerLeftUp"
                label={parentId ? `${t("group.moveTo")} ${groupPath(groups, parentId)}` : t("group.root")}
                view={view} onPress={() => {
                  closeDialog(); void saveGroups(current => moveGroupInto(current, dialog.group.id, parentId));
                  if (parentId) reveal([parentId, ...groupAncestors(groups, parentId)].map(id => `g:${id}`));
                }} />;
            })}
          </Modal.Content>
        </Modal> : null}
        {dialog?.kind === "project" ? (
          <ProjectMenuDialog
            reference={dialog.reference}
            onBack={dialog.workspace ? () => setDialog({ kind: "workspace", reference: dialog.workspace! }) : undefined}
            groups={groups}
            parents={parents}
            parentChoices={parentChoices(dialog.reference)}
            theme={view.theme}
            onChooseGroup={(groupId) => chooseGroup(dialog.reference, groupId)}
            onChooseParent={(parentKey) => chooseParent(dialog.reference, parentKey)}
            onUnnest={() => unnest(dialog.reference)}
            onNewWorkspace={() => {
              setDialog(null);
              openProjectWorkspace(dialog.reference);
            }}
            onOpenSettings={WEB ? () => openProjectSettings(dialog.reference) : undefined}
            onDecorate={(name) =>
              setDialog({ kind: "decorate", target: { kind: "projects", key: dialog.reference.key, name } })
            }
            onRemove={() => setDialog({ kind: "remove-project", reference: dialog.reference })}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "remove-project" ? (
          <RemoveProjectDialog
            reference={dialog.reference}
            theme={view.theme}
            busy={removing}
            onConfirm={(workspaceKeys) => void confirmRemoveProject(dialog.reference, workspaceKeys)}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "workspace" ? (
          <WorkspaceMenuDialog
            reference={dialog.reference}
            onOpenProject={(reference) => setDialog({ kind: "project", reference, workspace: dialog.reference })}
            theme={view.theme}
            onDecorate={(name) =>
              setDialog({ kind: "decorate", target: { kind: "workspaces", key: dialog.reference.key, name } })
            }
            onArchived={() => {
              void saveDecorations(current => withoutDecorations(current, [["workspaces", [dialog.reference.key]]]));
            }}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "decorate" ? (
          <DecorateDialog
            target={dialog.target}
            initial={decorations.get(dialog.target.kind, dialog.target.key)}
            theme={view.theme}
            onSave={(decoration) => {
              const target = dialog.target;
              setDialog(null);
              void withDecoration(target.kind, target.key, decoration);
            }}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "delete-group" ? (
          <DeleteGroupDialog
            group={dialog.group}
            count={dialog.group.projects.length}
            theme={view.theme}
            onConfirm={() => {
              const id = dialog.group.id;
              setDialog(null);
              void deleteGroup(id, true);
            }}
            onClose={closeDialog}
          />
        ) : null}
      </DragProvider>
    </DecorationsContext.Provider>
  );
}
