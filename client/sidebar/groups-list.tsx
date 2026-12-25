import {
  useHosts,
  useSettings,
  type AgentRef,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { useAgents, useProjects, useWorkspaces } from "../navigation-data";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, type ScrollView as NativeScrollView } from "react-native";
import { layoutDocument, type DecorationsValues, type ProjectGroup } from "../../shared/settings";
import { DecorationsContext, EMPTY_DECORATION, type Decorations } from "../decor";
import { DragProvider, useDragController } from "../drag";
import { useT } from "../i18n";
import { useLook } from "../look";
import {
  addGroup,
  foldAllKeys,
  moveGroup,
  nextGroupName,
  placeProject,
  parseProjectKey,
  removeGroup,
  renameGroup,
  sectionOf,
  sidebarLayout,
  type DragSubject,
  type DropTarget,
  type Parents,
  type Placement,
} from "../model";
import { useOptimisticSettings, type SettingsTransform } from "../save";
import { useSyncedConfiguration } from "../sync-settings";
import { externalRails, useExternalRelations } from "../external-relations";
import { activeFamily, agentRelationships, relationshipFamilies } from "../relationship-model";
import { RelationshipRail, useRelationshipRail } from "../relationship-rail";
import { relationshipWorkspaceVisible } from "../relationship-visibility";
import { RelationshipsList, type RelationshipActions } from "../relationships";
import { groupAncestors, groupsByHost, moveGroupInto, setHostGrouping } from "../group-tree";
import { useWorkspaceTooltip } from "../workspace-tooltip";
import { useGroupProjectCreation } from "../group-project-creation";
import { useRevealActiveWorkspace } from "../reveal-active-workspace";
import type { Dialog } from "./types";
import { ToolbarRow } from "./toolbar";
import { Ghost, DropIndicator } from "./drag-overlay";
import { StatusMessage } from "./status-message";
import { SidebarProjectTree } from "./project-tree";
import { SidebarDialogs } from "./dialogs";
import { MissingParentCheck } from "./missing-parent-check";
import { withoutDecorations } from "./decorations";
import { SidebarNavigation } from "./navigation";

const UNGROUPED_KEY = "u";

const EMPTY_GROUPS: readonly ProjectGroup[] = [];

const EMPTY_KEYS: readonly string[] = [];

const EMPTY_PARENTS: Parents = {};

const EMPTY_DECORATIONS: DecorationsValues = { groups: {}, projects: {}, workspaces: {} };

export function GroupsList(view: PluginSidebarViewProps) {
  const { hide: hideTooltip } = useWorkspaceTooltip();
  const { groupsState, decorationsState, configState } = useSyncedConfiguration();
  const configRef = useRef(configState);
  configRef.current = configState;
  const layoutState = useSettings(layoutDocument);
  const toast = useToast();
  const t = useT();
  const look = useLook();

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
      ...groups.filter(group => groupsByHost(group, look.groupByHost))
        .flatMap(group => hostIds.map(id => `h:${JSON.stringify([group.id, id])}`)),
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
        // A flat group may still have saved host folds for the next grouped view.
        const next = collapsed.filter(item => !keys.includes(item) || (item.startsWith("h:") && !foldKeys.includes(item)));
        return next.length < collapsed.length ? { collapsed: next } : null;
      });
    },
    [saveLayout, foldKeys],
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
  const edges = useExternalRelations(!byRelation && look.showRelations && look.showExternalRelations);
  const [hoveredWorkspace, setHoveredWorkspace] = useState<string | null>(null);
  const external = useMemo(() => {
    const online = new Set(hosts.filter(host => host.status === "online").map(host => host.serverId));
    return externalRails(relationships, agentGroups, edges, online);
  }, [relationships, agentGroups, edges, hosts]);
  const hoveredRow = hoveredWorkspace ? external.rows.get(hoveredWorkspace) : undefined;
  const activeRail = hoveredRow && external.families.find(item =>
    item.parent === hoveredRow || item.children.includes(hoveredRow));
  const railFamilies = useMemo(
    () => (byRelation || !look.showRelations ? [] : external.families.length ? [...families, ...external.families] : families),
    [byRelation, families, look.showRelations, external],
  );
  const pinnedKeys = useMemo(() => new Set(pinned.map(workspace => workspace.key)), [pinned]);
  const visibility = useMemo(() => ({
    pinned: pinnedKeys, workspaceProjects, collapsed, layout, parents, groups,
    groupByHost: look.groupByHost, ungroupedKeyOf,
  }), [pinnedKeys, workspaceProjects, collapsed, layout, parents, groups, look.groupByHost, ungroupedKeyOf]);
  const hasVisibleFamily = useMemo(() => {
    const visible = (key: string) => {
      const workspace = external.byKey.get(key) ?? relationships.workspaces.get(key);
      return !!workspace && relationshipWorkspaceVisible(workspace, visibility);
    };
    return railFamilies.some(family => visible(family.parent.key) && family.children.some(child => visible(child.key)));
  }, [railFamilies, relationships, visibility, external]);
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

  const switchMode = (next: boolean) => {
    if (next === byRelation) return;
    setByRelation(next);
    setHoveredAgent(null);
    setHoveredWorkspace(null);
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
    externalRows: external.rows, hoveredWorkspace, hoverWorkspace: setHoveredWorkspace,
    hover: setHoveredAgent,
    register,
    refresh,
    refreshSync,
  };
  return (
    <DecorationsContext.Provider value={decorations}>
      <DragProvider value={drag.controller}>
        <SidebarNavigation view={view} viewportRef={viewportRef} relationships={relationships}
          workspaceProjects={workspaceProjects} layout={layout} parents={parents} groups={groups}
          byKey={byKey} byRelation={byRelation} collapsed={collapsed} pinnedKeys={pinnedKeys}
          reveal={reveal} revealAgent={revealAgent} ungroupedKeyOf={ungroupedKeyOf}
          groupsStatus={groupsState.status} layoutStatus={layoutState.status} />
        <MissingParentCheck missing={layout.missingParents} order={order} savePlacement={savePlacement} ready={groupsState.status === 'ready'} />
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
                {byRelation ? <RelationshipsList sidebar={sidebar} hostLabel={multiHost && look.showHostTags ? hostLabel : undefined} /> : <SidebarProjectTree view={view} groups={groups} layout={layout} refsOf={refsOf} collapsed={collapsed}
                      draggingKey={draggingKey} multiHost={multiHost} hostIds={hostIds} hostLabel={hostLabel}
                      withSubProjects={withSubProjects} toggle={toggle} toggleGroup={toggleGroup} toggleProject={toggleProject}
                      renamingId={renamingId} setRenamingId={setRenamingId} rename={rename} cancelRename={cancelRename}
                      onHostGrouping={(id, value) => void saveGroups(current => setHostGrouping(current, id, value))}
                      requestDelete={requestDelete} projectCreation={projectCreation} openProjectMenu={openProjectMenu}
                      openWorkspaceMenu={openWorkspaceMenu} openProjectWorkspace={openProjectWorkspace}
                      sidebar={sidebar} setDialog={setDialog} pinned={pinned} ungroupedSections={ungroupedSections}
                      draggingProject={drag.subject?.kind === 'project'} />}
                <RelationshipRail rails={rails} laneCount={laneCount} activeParentKey={activeRail?.parent.key ?? family?.parent.key ?? null} theme={view.theme} />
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

<SidebarDialogs view={view} dialog={dialog} setDialog={setDialog} closeDialog={closeDialog}
          groups={groups} parents={parents} layout={layout} refsOf={refsOf} decorations={decorations}
          saveGroups={saveGroups} savePlacement={savePlacement} saveConfiguration={saveConfiguration}
          saveDecorations={saveDecorations} order={order} reveal={reveal} ungroupedKeyOf={ungroupedKeyOf}
          openProjectWorkspace={openProjectWorkspace} createGroup={createGroup} deleteGroup={deleteGroup} />
      </DragProvider>
    </DecorationsContext.Provider>
  );
}
