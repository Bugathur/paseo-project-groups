import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useDrag, useDragSlot } from "../drag";
import { useT } from "../i18n";
import { useLook } from "../look";
import { sidebarNavProps } from "../web";
import { ProviderRefreshButton } from "../provider-refresh";
import { useRowStyles } from "./styles";
import { useHover } from "./row-actions";
import { isListed, useFoldedStatus, useHoldsActive, ActiveFill, Badged } from "./row-status";

export function UngroupedHeader({
  projects,
  count,
  collapsed,
  view,
  onToggle,
  hostId = null,
  hostLabel = null,
}: {
  /** Ref keys of the projects in no group and their sub-projects. */
  projects: readonly string[];
  count: number;
  collapsed: boolean;
  view: PluginSidebarViewProps;
  onToggle: () => void;
  /** Set when Ungrouped is split by host: this section holds that host's projects. */
  hostId?: string | null;
  hostLabel?: string | null;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const slotRef = useDragSlot(hostId ? `ungrouped:${hostId}` : "ungrouped", { kind: "ungrouped", hostId });
  const title = hostLabel ? `${t("sidebar.ungrouped")} · ${hostLabel}` : t("sidebar.ungrouped");
  const hover = useHover(view.layout);
  const controller = useDrag();
  const muted = view.theme.colors.foregroundMuted;
  const toggle = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onToggle();
  }, [controller, onToggle]);
  const members = useMemo(() => new Set(projects), [projects]);
  const inside = (item: PluginWorkspaceSnapshot) => members.has(item.project.key) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? inside : null);
  const holdsActive = useHoldsActive(view, collapsed ? inside : null);
  return (
    <View ref={slotRef} style={styles.header}
      onPointerEnter={hover.onHoverIn} onPointerLeave={hover.onHoverOut}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name: title })}
        accessibilityState={{ expanded: !collapsed }}
        {...sidebarNavProps({ pgNav: "" })}
        onPress={toggle}
        style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6, minHeight: look.header }}
      >
        {holdsActive ? <ActiveFill theme={view.theme} inset={4} /> : null}
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
        <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
          {null}
        </Badged>
        <Text selectable={false} numberOfLines={1} style={styles.mutedHeading}>
          {title}
        </Text>
      </Pressable>
      {hostId ? <ProviderRefreshButton hostId={hostId} color={muted} visible={hover.show} /> : null}
      <Text selectable={false} style={styles.detail}>
        {count}
      </Text>
    </View>
  );
}

export function EmptyGroupRow({ groupId, view }: { groupId: string; view: PluginSidebarViewProps }) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const slotRef = useDragSlot(`e:${groupId}`, { kind: "empty", groupId });
  return (
    <View ref={slotRef} style={[styles.row, { paddingLeft: look.emptyIndent }]}>
      <Text selectable={false} style={styles.hint}>
        {t("sidebar.dropHere")}
      </Text>
    </View>
  );
}

export function SectionHeading({ title, view }: { title: string; view: PluginSidebarViewProps }) {
  const styles = useRowStyles(view.theme);
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" selectable={false} style={styles.mutedHeading}>
        {title}
      </Text>
    </View>
  );
}

export function HostSection({ groupId, hostId, title, projects, collapsed, view, onToggle, children }: {
  groupId: string; hostId: string; title: string; projects: readonly string[];
  collapsed: boolean; view: PluginSidebarViewProps; onToggle(): void; children: ReactNode;
}) {
  const ref = useDragSlot(`host:${JSON.stringify([groupId, hostId])}`, { kind: "host", groupId });
  const hover = useHover(view.layout);
  const controller = useDrag();
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const inside = (item: PluginWorkspaceSnapshot) => projects.includes(item.project.key) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? inside : null);
  const active = useHoldsActive(view, collapsed ? inside : null);
  return <View>
    <View ref={ref} onPointerEnter={hover.onHoverIn} onPointerLeave={hover.onHoverOut}
      style={[styles.header, {
        paddingLeft: look.projectIndent,
        backgroundColor: view.theme.colors.surface1,
        borderRadius: 6,
      }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: !collapsed }}
        {...sidebarNavProps({ pgNav: "" })}
        onPress={() => { if (!controller.recentlyDropped()) onToggle(); }}
        style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6, minHeight: look.header }}>
        {active ? <ActiveFill theme={view.theme} inset={4} /> : null}
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon} color={view.theme.colors.foregroundMuted} />
        <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
          <Icon name="Server" size={look.icon} color={view.theme.colors.foreground} />
        </Badged>
        <Text numberOfLines={1} style={[styles.projectName, {
          fontWeight: "600", color: view.theme.colors.foreground,
         }]}>{title}</Text>
      </Pressable>
      <ProviderRefreshButton hostId={hostId} color={view.theme.colors.foregroundMuted} visible={hover.show} />
    </View>
    {collapsed ? null : children}
  </View>;
}
