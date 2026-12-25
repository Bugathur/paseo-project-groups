import { type PluginSidebarViewProps, type ProjectRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { effectiveIndicator } from "../model";
import { useWorkspace } from "../navigation-data";
import { useCallback, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useDecorations } from "../decor";
import { useT } from "../i18n";
import { useLook } from "../look";
import { sidebarNavProps } from "../web";
import { useChatTitle } from "../chat-title";
import { useWorkspacePathHover } from "../workspace-tooltip";
import { NewChatButton } from "../new-chat";
import { useRowStyles } from "./styles";
import { useHover, RowActions, ActionButton } from "./row-actions";
import { indicatorColor, StatusDot } from "./row-status";
import { TimeAgo, MetaLine } from "./workspace-meta";

export function WorkspaceRow({
  reference,
  indent,
  view,
  onMenu,
  relation,
  external,
  projectPrefix,
  onCreateWorkspace,
}: {
  reference: WorkspaceRef;
  indent: number;
  view: PluginSidebarViewProps;
  onMenu: (reference: WorkspaceRef) => void;
  external?: { label: string; highlighted: boolean; hover(on: boolean): void };
  relation?: {
    key: string;
    highlighted: boolean;
    open(): void;
    onHover(hovered: boolean): void;
    trailing: ReactNode;
  };
  projectPrefix?: string;
  onCreateWorkspace?: (reference: ProjectRef) => void;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const hover = useHover(view.layout);
  const t = useT();
  const nameColor = useDecorations().get("workspaces", reference.key).color;
  const chatTitle = useChatTitle(reference.key);
  const workspace = useWorkspace(reference, (item) => ({
    title: (look.workspaceTitle === "chat" ? chatTitle : look.workspaceTitle === "branch" ? item.branch : null) ?? item.title ?? item.name,
    indicator: effectiveIndicator(item),
    indicatorLabel: effectiveIndicator(item) === "waiting" ? t("status.waiting") : item.indicatorLabel,
    additions: item.diffStat?.additions ?? 0,
    deletions: item.diffStat?.deletions ?? 0,
    branch: item.branch,
    labels: item.labels,
    enteredAt: item.statusEnteredAt,
    directory: item.directory,
    project: item.project,
    projectName: item.projectDisplayName,
  }));
  const waiting = workspace?.indicator === "waiting";
  const pathHover = useWorkspacePathHover(external?.label || waiting
    ? [external?.label, waiting && workspace?.indicatorLabel, workspace?.directory].filter(Boolean).join("\n")
    : workspace?.directory);
  const open = useCallback(() => view.navigation.openWorkspace(reference), [view.navigation, reference]);
  if (!workspace) return null;
  const branch = look.showBranch && workspace.branch && workspace.branch !== workspace.title ? workspace.branch : null;
  const labels = look.showLabels ? workspace.labels : [];
  const active = view.active.workspace?.key === reference.key;
  const color = indicatorColor(workspace.indicator, view.theme);
  const trailing =
    look.trailing === "diff" && (workspace.additions || workspace.deletions) ? (
      <Text selectable={false} numberOfLines={1} style={styles.detail}>
        <Text style={{ color: view.theme.colors.statusSuccess }}>+{workspace.additions}</Text>{" "}
        <Text style={{ color: view.theme.colors.statusDanger }}>−{workspace.deletions}</Text>
      </Text>
    ) : look.trailing === "timestamp" && workspace.enteredAt ? (
      <TimeAgo iso={workspace.enteredAt} style={styles.detail} />
    ) : null;
  const { flex: _fill, ...titleStyle } = styles.workspaceName;
  return (
    <Pressable
      {...sidebarNavProps({ pgNav: "", ...(relation ? { pgAgent: relation.key } : {}) })}
      ref={pathHover.ref}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        workspace.indicatorLabel
          ? t("workspace.openWithStatus", { name: workspace.title, status: workspace.indicatorLabel })
          : t("workspace.open", { name: workspace.title })
      }
      onPress={relation?.open ?? open}
      onHoverIn={() => { hover.onHoverIn(); pathHover.onHoverIn(); relation?.onHover(true); external?.hover(true); }}
      onHoverOut={() => { hover.onHoverOut(); pathHover.onHoverOut(); relation?.onHover(false); external?.hover(false); }}
      style={[
        styles.row, styles.rounded, { paddingLeft: indent },
        active ? styles.selected : (relation?.highlighted || external?.highlighted) && { backgroundColor: view.theme.colors.surface1 },
      ]}
    >
      {look.showStatusDots ? <StatusDot color={color} running={workspace.indicator === "running" || waiting} /> : null}
      <View style={{ flex: 1, minWidth: 0, paddingVertical: branch || labels.length ? 3 : 0 }}>
        <Text
          selectable={false}
          numberOfLines={1}
          style={[
            titleStyle,
            nameColor ? { color: nameColor } : null,
            active || hover.hovered ? { opacity: 1 } : null,
          ]}
        >
          {projectPrefix ? `${projectPrefix}: ${workspace.title}` : workspace.title}
        </Text>
        {branch || labels.length ? (
          <MetaLine hostId={reference.hostId} branch={branch} labels={labels} theme={view.theme} />
        ) : null}
      </View>
      {relation?.trailing}
      <RowActions show={hover.show} slots={(view.layout.platform === "web" ? 2 : 1) + (projectPrefix !== undefined && onCreateWorkspace ? 1 : 0)} iconSize={look.icon} detail={trailing}>
        <NewChatButton reference={reference} name={workspace.title} view={view} size={look.icon} onHoverIn={hover.onHoverIn} />
        {projectPrefix !== undefined && onCreateWorkspace ? <ActionButton
          icon="FolderPlus"
          label={t("project.newWorkspace", { name: workspace.projectName })}
          color={view.theme.colors.foregroundMuted}
          size={look.icon}
          onPress={() => onCreateWorkspace(workspace.project)}
          onHoverIn={hover.onHoverIn}
        /> : null}
        <ActionButton
          icon="Ellipsis"
          label={t("workspace.actions", { name: workspace.title })}
          color={view.theme.colors.foregroundMuted}
          size={look.icon}
          onPress={() => onMenu(reference)}
          onHoverIn={hover.onHoverIn}
        />
      </RowActions>
    </Pressable>
  );
}
