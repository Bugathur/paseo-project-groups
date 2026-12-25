import { type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { Fragment, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { type ProjectGroup } from "../../shared/settings";
import { useT } from "../i18n";
import { useLook } from "../look";
import { sidebarLayout } from "../model";
import {
  EmptyGroupRow,
  GroupHeader,
  HostSection,
  ProjectBlock,
  SectionHeading,
  UngroupedHeader,
  WorkspaceRow,
  useRowStyles,
} from "../rows";
import { RelationshipWorkspace, type RelationshipActions } from "../relationships";
import { groupAncestors, groupParent, groupsByHost } from "../group-tree";
import type { useGroupProjectCreation } from "../group-project-creation";
import type { DialogSetter } from "./types";

interface Props {
  view: PluginSidebarViewProps;
  groups: readonly ProjectGroup[];
  layout: ReturnType<typeof sidebarLayout>;
  refsOf(keys: readonly string[]): ProjectRef[];
  collapsed: ReadonlySet<string>;
  draggingKey: string | null;
  multiHost: boolean;
  hostIds: readonly string[];
  hostLabel(id: string): string;
  withSubProjects(keys: readonly string[]): string[];
  toggle(key: string): void;
  toggleGroup(id: string): void;
  onHostGrouping(id: string, value: boolean): void;
  toggleProject(key: string): void;
  renamingId: string | null;
  setRenamingId(id: string): void;
  rename(id: string, name: string): void;
  cancelRename(): void;
  requestDelete(id: string): void;
  projectCreation: ReturnType<typeof useGroupProjectCreation>;
  openProjectMenu(reference: ProjectRef): void;
  openWorkspaceMenu(reference: WorkspaceRef): void;
  openProjectWorkspace(reference: ProjectRef): void;
  sidebar: RelationshipActions;
  setDialog: DialogSetter;
  pinned: readonly WorkspaceRef[];
  ungroupedSections: readonly { hostId: string | null; foldKey: string; keys: readonly string[] }[];
  draggingProject: boolean;
}
export function SidebarProjectTree({ view, groups, layout, refsOf, collapsed, draggingKey,
  multiHost, hostIds, hostLabel, withSubProjects, toggle, toggleGroup, toggleProject, onHostGrouping,
  renamingId, setRenamingId, rename, cancelRename, requestDelete, projectCreation,
  openProjectMenu, openWorkspaceMenu, openProjectWorkspace, sidebar, setDialog, pinned,
  ungroupedSections, draggingProject }: Props) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const WEB = Platform.OS === 'web';
  // With relationships off, the project view shows plain rows: no lines, child count or highlight.
  const renderWorkspace = (reference: WorkspaceRef, indent: number, projectPrefix?: string, rowIndex?: number) =>
    look.showRelations ? (
      <RelationshipWorkspace key={reference.key} reference={reference} indent={indent} sidebar={sidebar} onMenu={openWorkspaceMenu} onCreateWorkspace={openProjectWorkspace} projectPrefix={projectPrefix} rowIndex={rowIndex} />
    ) : (
      <WorkspaceRow key={reference.key} reference={reference} indent={indent} view={view} onMenu={openWorkspaceMenu} onCreateWorkspace={openProjectWorkspace} projectPrefix={projectPrefix} />
    );

  const projectBlock = (reference: ProjectRef, groupId: string | null, showHost = false, nested = false): ReactNode => {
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
        hostLabel={multiHost && look.showHostTags && showHost ? hostLabel(reference.hostId) : null}
      >
        {children.map((child) => projectBlock(child, groupId, showHost, true))}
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
    const grouped = groupsByHost(group, look.groupByHost);
    return <View key={group.id} style={{ marginLeft: depth ? 10 : 0 }}>
      {index > 0 || (!depth && pinned.length) ? <View style={{ height: look.groupGap }} /> : null}
      <GroupHeader group={{ ...group, parentId: groupParent(groups, group.id) }}
        groupIndex={groups.findIndex(item => item.id === group.id)} statusKeys={withSubProjects(groupProjectKeys(group.id))}
        count={groupProjectKeys(group.id).length} collapsed={folded}
        renaming={renamingId === group.id} dragging={draggingKey === group.id} view={view}
        onToggle={toggleGroup} onStartRename={setRenamingId} onRename={rename}
        grouped={grouped} onHostGrouping={onHostGrouping}
        onCancelRename={cancelRename} onDelete={requestDelete}
        onAddProject={WEB ? selected => projectCreation.start(selected.id) : undefined}
        addingProject={projectCreation.busy}
        onMenu={(selected) => setDialog({ kind: "group-menu", group: selected })} />
      {folded ? null : <>
        {children.map((child, position) => renderGroup(child, depth + 1, position))}
        {grouped ? hostIds.map(id => {
          const projects = members.filter(project => project.hostId === id);
          if (!projects.length) return null;
          const key = `h:${JSON.stringify([group.id, id])}`;
          const closed = collapsed.has(key);
          return <HostSection key={key} groupId={group.id} hostId={id} title={hostLabel(id)}
            projects={withSubProjects(projects.map(project => project.key))} collapsed={closed} view={view} onToggle={() => toggle(key)}>
            {projects.map(project => projectBlock(project, group.id))}
          </HostSection>;
        }) : members.map(project => projectBlock(project, group.id, true))}
        {!members.length && !children.length ? <EmptyGroupRow groupId={group.id} view={view} /> : null}
      </>}
    </View>;
  };

  return <>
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
  {ungroupedSections.filter((section) => section.keys.length > 0 || draggingProject).map((section, index) => (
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

  </>;
}
