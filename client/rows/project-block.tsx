import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useWorkspaces, useProject } from "../navigation-data";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useDrag, useDragHandle, useDragSlot } from "../drag";
import { useDecorations } from "../decor";
import { useT } from "../i18n";
import { useLook } from "../look";
import { compareWorkspaceTimes } from "../model";
import { ProjectIcon } from "../project-icon";
import { sidebarNavProps } from "../web";
import { type Theme, useRowStyles } from "./styles";
import { isListed, useFoldedStatus, useHoldsActive, ActiveFill, Badged } from "./row-status";
import { useHover, RowActions, ActionButton } from "./row-actions";

/** A small host name after a project name, so projects of different hosts can be told apart. */
function HostTag({ label, theme }: { label: string; theme: Theme }) {
  const look = useLook();
  return (
    <Text
      selectable={false}
      numberOfLines={1}
      style={{
        flexShrink: 0,
        maxWidth: 96,
        color: theme.colors.foregroundMuted,
        fontSize: Math.max(9, look.small - 1),
        lineHeight: look.smallLine,
        paddingHorizontal: 5,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      {label}
    </Text>
  );
}

export function ProjectBlock({
  reference,
  groupId,
  nested,
  subProjects,
  collapsed,
  dragging,
  view,
  onToggle,
  onMenu,
  onCreateWorkspace,
  onRemove,
  renderWorkspace,
  hostLabel = null,
  children,
}: {
  reference: ProjectRef;
  groupId: string | null;
  /** Shown under its parent project, one indent step in. */
  nested: boolean;
  /** Ref keys of the projects shown under this one; folding rolls their status up. */
  subProjects: readonly string[];
  collapsed: boolean;
  dragging: boolean;
  view: PluginSidebarViewProps;
  onToggle: (key: string) => void;
  onMenu: (reference: ProjectRef) => void;
  onCreateWorkspace?: (reference: ProjectRef) => void;
  onRemove?: (reference: ProjectRef) => void;
  renderWorkspace: (workspace: WorkspaceRef, indent: number, projectPrefix?: string, rowIndex?: number) => ReactNode;
  /** Host name shown after the project name when several hosts are connected; null hides it. */
  hostLabel?: string | null;
  /** Sub-project blocks, hidden while folded. */
  children?: ReactNode;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const controller = useDrag();
  const project = useProject(reference, (item) => ({ name: item.displayName }));
  const listed = (item: PluginWorkspaceSnapshot) =>
    item.project.key === reference.key && isListed(item, look);
  const workspaces = useWorkspaces({
    where: listed,
    orderBy: look.workspaceSort === "name" ? "name" : compareWorkspaceTimes(look.workspaceSort),
  });
  // Hidden background workspaces still count: a filtered/collapsed project is not empty.
  const activeWorkspaces = useWorkspaces({ where: item => item.project.key === reference.key && !item.archivingAt });
  const empty = activeWorkspaces.length === 0;
  const rolledUp = (item: PluginWorkspaceSnapshot) =>
    (item.project.key === reference.key || subProjects.includes(item.project.key)) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? rolledUp : null);
  const holdsActive = useHoldsActive(view, collapsed ? rolledUp : null);
  // A sub-project sits where its parent's workspaces start.
  const shift = nested ? look.workspaceIndent - look.projectIndent : 0;
  const name = project?.name ?? reference.id;
  // The name shrinks to fit next to the host tag instead of filling the row, which would push the
  // tag to the far edge. `flex: 0` would collapse it on web, so drop `flex` altogether.
  const { flex: _fill, ...nameBase } = styles.projectName;
  const nameText = { ...nameBase, flexShrink: 1 };
  const slotRef = useDragSlot(`p:${reference.key}`, {
    kind: "project",
    projectKey: reference.key,
    groupId,
  });
  const hover = useHover(view.layout);
  const muted = view.theme.colors.foregroundMuted;
  const t = useT();
  const decorations = useDecorations();
  const decoration = decorations.get("projects", reference.key);
  const decorate = useCallback(() => {
    if (controller.recentlyDropped()) return;
    decorations.open({ kind: "projects", key: reference.key, name });
  }, [controller, decorations, reference.key, name]);
  const toggle = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onToggle(reference.key);
  }, [controller, onToggle, reference.key]);
  const handle = useDragHandle({ kind: "project", key: reference.key, label: name }, look.compactProjects && workspaces.length > 0 && !collapsed ? () => {} : toggle);
  const create = useCallback(() => (onCreateWorkspace ?? view.navigation.openProject)(reference), [onCreateWorkspace, view.navigation, reference]);

  if (!project) return null;
  return (
    // A sub-project is no drop slot of its own: its parent's slot spans it, so a drop next to it
    // lands next to the parent.
    <View ref={nested ? undefined : slotRef} style={dragging ? { opacity: 0.4 } : undefined}>
      <View {...handle.pressCapture}>
        {look.compactProjects && workspaces.length > 0 && !collapsed ? (
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Pressable accessibilityLabel={t("project.dragHint")} accessibilityHint={t("project.dragHint")}
              onLongPress={handle.onLongPress} onPressOut={handle.onPressOut}
              style={{ padding: 4, marginLeft: look.projectIndent + shift }}>
              <Icon name="GripVertical" size={look.icon} color={muted} />
            </Pressable>
            <View style={{ flex: 1, minWidth: 0 }}>
              {workspaces.map((workspace, index) => renderWorkspace(workspace, 0, name, index))}
            </View>
          </View>
        ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name })}
          accessibilityState={{ expanded: !collapsed }}
          {...sidebarNavProps({ pgNav: "" })}
          accessibilityHint={t("project.dragHint")}
          onPress={toggle}
          onLongPress={handle.onLongPress}
          onPressOut={handle.onPressOut}
          onHoverIn={hover.onHoverIn}
          onHoverOut={hover.onHoverOut}
          style={[styles.row, styles.rounded, { paddingLeft: look.projectIndent + shift }]}
        >
          {holdsActive ? <ActiveFill theme={view.theme} inset={0} /> : null}
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
          <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
            {decoration.icon || look.showProjectIcons ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("group.decorate", { name })}
                hitSlop={4}
                onPress={decorate}
                onHoverIn={hover.onHoverIn}
              >
                <ProjectIcon
                  reference={reference}
                  icon={decoration.icon}
                  color={decoration.color ?? muted}
                  size={look.icon}
                />
              </Pressable>
            ) : null}
          </Badged>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            <Text
              selectable={false}
              numberOfLines={1}
              style={[nameText, decoration.color ? { color: decoration.color } : null]}
            >
              {name}
            </Text>
            {hostLabel ? <HostTag label={hostLabel} theme={view.theme} /> : null}
          </View>
          <RowActions
            show={hover.show || empty}
            slots={empty ? (onRemove ? 4 : 3) : 2}
            iconSize={look.icon}
            detail={
              collapsed && workspaces.length + subProjects.length ? (
                <Text selectable={false} style={styles.detail}>
                  {workspaces.length + subProjects.length}
                </Text>
              ) : null
            }
          >
            <ActionButton
              icon="Plus"
              label={t("project.newWorkspace", { name })}
              color={muted}
              size={look.icon}
              onPress={create}
              onHoverIn={hover.onHoverIn}
            />
            {empty ? <ActionButton
              icon="MessageSquarePlus"
              label={t("project.newChat", { name })}
              color={muted}
              size={look.icon}
              onPress={create}
              onHoverIn={hover.onHoverIn}
            /> : null}
            {empty && onRemove ? <ActionButton
              icon="Trash2"
              label={t("project.remove")}
              color={muted}
              size={look.icon}
              onPress={() => onRemove(reference)}
              onHoverIn={hover.onHoverIn}
            /> : null}
            <ActionButton
              icon="Ellipsis"
              label={t("project.actions", { name })}
              color={muted}
              size={look.icon}
              onPress={() => onMenu(reference)}
              onHoverIn={hover.onHoverIn}
            />
          </RowActions>
        </Pressable>
        )}
      </View>
      {collapsed
        ? null
          : look.compactProjects ? null : workspaces.map((workspace, index) => renderWorkspace(workspace, look.workspaceIndent + shift, undefined, index))}
      {collapsed ? null : children}
    </View>
  );
}
