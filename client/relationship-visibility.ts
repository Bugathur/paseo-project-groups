import type { ProjectGroup } from "../shared/settings";
import { groupAncestors, groupsByHost } from "./group-tree";
import { parseProjectKey, sectionOf, type Parents, type SidebarLayout } from "./model";

/** Visibility must match the fork's nested groups, host sections and pinned rows. */
export function relationshipWorkspaceVisible(workspace: string, input: {
  pinned: ReadonlySet<string>;
  workspaceProjects: ReadonlyMap<string, string>;
  collapsed: ReadonlySet<string>;
  layout: SidebarLayout;
  parents: Parents;
  groups: readonly ProjectGroup[];
  groupByHost: boolean;
  ungroupedKeyOf: (project: string) => string;
}): boolean {
  if (input.pinned.has(workspace)) return true;
  const project = input.workspaceProjects.get(workspace);
  if (!project || input.collapsed.has(`p:${project}`)) return false;
  const parent = input.parents[project];
  const containing = parent && input.layout.children.get(parent)?.includes(project) ? parent : project;
  if (input.collapsed.has(`p:${containing}`)) return false;
  const section = sectionOf(input.layout, project);
  if (section === undefined) return false;
  if (section === null) return !input.collapsed.has(input.ungroupedKeyOf(containing));
  if ([section, ...groupAncestors(input.groups, section)].some(id => input.collapsed.has(`g:${id}`))) return false;
  const hostId = parseProjectKey(containing)?.hostId;
  const group = input.groups.find(item => item.id === section);
  return !groupsByHost(group, input.groupByHost) || !hostId || !input.collapsed.has(`h:${JSON.stringify([section, hostId])}`);
}
