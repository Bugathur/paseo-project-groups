import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useDrag, useDragHandle, useDragSlot } from "../drag";
import { DecorIcon, useDecorations } from "../decor";
import { useT } from "../i18n";
import { useLook } from "../look";
import { sidebarNavProps } from "../web";
import type { ProjectGroup } from "../../shared/settings";
import { useRowStyles } from "./styles";
import { useHover, RowActions, ActionButton } from "./row-actions";
import { isListed, useFoldedStatus, useHoldsActive, ActiveFill, Badged } from "./row-status";

export function GroupHeader({
  group,
  statusKeys,
  count,
  collapsed,
  renaming,
  dragging,
  view,
  onToggle,
  grouped,
  onHostGrouping,
  onStartRename,
  onRename,
  onCancelRename,
  onDelete,
  onMenu,
  groupIndex,
  onAddProject,
  addingProject = false,
}: {
  group: ProjectGroup;
  /** Ref keys of the group's projects and their sub-projects. */
  statusKeys: readonly string[];
  count: number;
  collapsed: boolean;
  renaming: boolean;
  dragging: boolean;
  view: PluginSidebarViewProps;
  onToggle: (id: string) => void;
  grouped: boolean;
  onHostGrouping: (id: string, value: boolean) => void;
  onStartRename: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onCancelRename: () => void;
  onDelete: (id: string) => void;
  onMenu?: (group: ProjectGroup) => void;
  groupIndex?: number;
  onAddProject?: (group: ProjectGroup) => void;
  addingProject?: boolean;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const controller = useDrag();
  const slotRef = useDragSlot(`g:${group.id}`, { kind: "group", groupId: group.id,
    parentId: group.parentId, index: groupIndex });
  const hover = useHover(view.layout);
  const [initialName, setInitialName] = useState(group.name);
  const draftName = useRef(group.name);
  const muted = view.theme.colors.foregroundMuted;
  const t = useT();
  const decorations = useDecorations();
  const decoration = decorations.get("groups", group.id);
  const decorate = useCallback(() => {
    if (controller.recentlyDropped()) return;
    decorations.open({ kind: "groups", key: group.id, name: group.name });
  }, [controller, decorations, group.id, group.name]);
  const members = useMemo(() => new Set(statusKeys), [statusKeys]);
  const inside = (item: PluginWorkspaceSnapshot) => members.has(item.project.key) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? inside : null);
  const holdsActive = useHoldsActive(view, collapsed ? inside : null);

  const toggle = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onToggle(group.id);
  }, [controller, onToggle, group.id]);
  const handle = useDragHandle({ kind: "group", id: group.id, label: group.name }, toggle);

  const beginRename = useCallback(() => {
    draftName.current = group.name;
    setInitialName(group.name);
    onStartRename(group.id);
  }, [group.id, group.name, onStartRename]);

  const submit = useCallback(() => onRename(group.id, draftName.current), [group.id, onRename]);

  if (renaming) {
    return (
      <View ref={slotRef} style={styles.header}>
        <Icon name="FolderPen" size={look.icon} color={muted} />
        <TextInput
          accessibilityLabel={t("group.nameLabel")}
          autoFocus
          selectTextOnFocus
          autoCapitalize="none"
          autoCorrect={false}
          // Avoid sending intermediate IME text back to the native input.
          defaultValue={initialName}
          onChangeText={(text) => {
            draftName.current = text;
          }}
          onSubmitEditing={submit}
          onBlur={submit}
          onKeyPress={(event) => {
            if (event.nativeEvent.key === "Escape") onCancelRename();
          }}
          placeholder={t("group.nameLabel")}
          placeholderTextColor={muted}
          style={styles.input}
        />
      </View>
    );
  }

  const overridden = group.groupByHost !== undefined;
  const groupingLabel = overridden
    ? t(grouped ? "group.hostOn" : "group.hostOff", { name: group.name })
    : t(grouped ? "group.hostDefaultOn" : "group.hostDefaultOff", { name: group.name });
  return (
    <View ref={slotRef} {...handle.pressCapture} style={dragging ? { opacity: 0.4 } : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name: group.name })}
        accessibilityState={{ expanded: !collapsed }}
          {...sidebarNavProps({ pgNav: "" })}
          accessibilityHint={t("group.dragHint")}
        onPress={toggle}
        onLongPress={handle.onLongPress}
        onPressOut={handle.onPressOut}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={styles.header}
      >
        {holdsActive ? <ActiveFill theme={view.theme} inset={4} /> : null}
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
        <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
          {decoration.icon ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("group.decorate", { name: group.name })}
              onPress={decorate}
            >
              <DecorIcon
                icon={decoration.icon}
                fallback={null}
                color={decoration.color ?? muted}
                size={look.icon}
              />
            </Pressable>
          ) : null}
        </Badged>
        <Text
          selectable={false}
          numberOfLines={1}
          style={[styles.groupName, decoration.color ? { color: decoration.color } : null]}
        >
          {group.name}
        </Text>
        <RowActions
          show={hover.show}
          slots={(onMenu ? 5 : 4) + (onAddProject ? 1 : 0)}
          iconSize={look.icon}
          detail={
            <Text selectable={false} style={styles.detail}>
              {count}
            </Text>
          }
        >
          <View>
            <ActionButton icon={grouped ? "Server" : "ServerOff"} label={groupingLabel}
              color={grouped ? view.theme.colors.accent : muted} size={look.icon}
              onPress={() => { if (!controller.recentlyDropped()) onHostGrouping(group.id, !grouped); }}
              onHoverIn={hover.onHoverIn} />
            {overridden ? <View pointerEvents="none" style={{ position: "absolute", right: 0, top: 0,
              width: 4, height: 4, borderRadius: 2, backgroundColor: view.theme.colors.accent }} /> : null}
          </View>
          {onAddProject ? <ActionButton icon="FolderPlus" label={t("group.addProject", { name: group.name })}
            color={muted} size={look.icon} disabled={addingProject}
            onPress={() => { if (!controller.recentlyDropped()) onAddProject(group); }} onHoverIn={hover.onHoverIn} /> : null}
          {onMenu ? <ActionButton icon="Ellipsis" label={t("project.actions", { name: group.name })}
            color={muted} size={look.icon} onPress={() => onMenu(group)} onHoverIn={hover.onHoverIn} /> : null}
          <ActionButton
            icon="Palette"
            label={t("group.decorate", { name: group.name })}
            color={muted}
            size={look.icon}
            onPress={decorate}
            onHoverIn={hover.onHoverIn}
          />
          <ActionButton
            icon="Pencil"
            label={t("group.rename", { name: group.name })}
            color={muted}
            size={look.icon}
            onPress={beginRename}
            onHoverIn={hover.onHoverIn}
          />
          <ActionButton
            icon="Trash2"
            label={t("group.delete", { name: group.name })}
            color={muted}
            size={look.icon}
            onPress={() => onDelete(group.id)}
            onHoverIn={hover.onHoverIn}
          />
        </RowActions>
      </Pressable>
    </View>
  );
}
