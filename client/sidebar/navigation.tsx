import type { AgentRef, PluginSidebarViewProps, ProjectRef } from "@getpaseo/plugin/client";
import { useCallback, useEffect, type RefObject } from "react";
import type { View } from "react-native";
import type { ProjectGroup } from "../../shared/settings";
import type { AgentRelationships } from "../relationship-model";
import type { useRelationshipRail } from "../relationship-rail";
import { groupAncestors } from "../group-tree";
import { parseProjectKey, sectionOf, type Parents, type SidebarLayout } from "../model";
import { bindSidebarKeys } from "../web";

interface Props {
  view: PluginSidebarViewProps;
  viewportRef: RefObject<View | null>;
  relationships: AgentRelationships;
  workspaceProjects: ReadonlyMap<string, string>;
  layout: SidebarLayout;
  parents: Parents;
  groups: readonly ProjectGroup[];
  byKey: ReadonlyMap<string, ProjectRef>;
  byRelation: boolean;
  collapsed: ReadonlySet<string>;
  pinnedKeys: ReadonlySet<string>;
  reveal(keys: readonly string[]): void;
  revealAgent: ReturnType<typeof useRelationshipRail>["revealAgent"];
  ungroupedKeyOf(key: string): string;
  groupsStatus: string;
  layoutStatus: string;
}

/** Owns keyboard navigation; normal row clicks do not invoke reveal or scrolling. */
export function SidebarNavigation({ view, viewportRef, relationships, workspaceProjects,
  layout, parents, groups, byKey, byRelation, collapsed, pinnedKeys, reveal,
  revealAgent, ungroupedKeyOf, groupsStatus, layoutStatus }: Props) {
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
      wasCollapsed = folds.some(foldKey => collapsed.has(foldKey));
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
      const index = siblings.findIndex(agent => agent.key === key);
      const step = direction === "next" ? 1 : siblings.length - 1;
      jumpToAgent(siblings[(index + step) % siblings.length]);
      return true;
    }
    const children = relationships.children.get(key);
    if (!children?.length) return false;
    jumpToAgent(direction === "next" ? children[0] : children[children.length - 1]);
    return true;
  }), [viewportRef, jumpToAgent, relationships, groupsStatus, layoutStatus]);

  return null;
}
