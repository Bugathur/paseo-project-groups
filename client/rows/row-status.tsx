import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useWorkspaces } from "../navigation-data";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode } from "react";
import { View } from "react-native";
import { useT } from "../i18n";
import { type Look } from "../look";
import { effectiveIndicator, type Indicator, mostUrgent } from "../model";
import { RunningSpinner } from "../running-spinner";
import { type Theme } from "./styles";

const INDICATOR_COLOR = {
  running: "accent",
  needs_input: "statusWarning",
  failed: "statusDanger",
  attention: "statusSuccess",
} as const;

/** The status dot color for an indicator; transparent when done. */
export function indicatorColor(indicator: Indicator, theme: Theme): string {
  if (indicator === "waiting") return "#3085ff";
  return indicator === "done" ? "transparent" : theme.colors[INDICATOR_COLOR[indicator]];
}

export function StatusDot({ color, running = false }: { color: string; running?: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={{ width: 12, height: 12, flexShrink: 0, alignItems: "center", justifyContent: "center" }}
    >
      {running ? (
        <RunningSpinner color={color} size={12} />
      ) : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      )}
    </View>
  );
}

/** A workspace that appears under its project row. */
export function isListed(item: PluginWorkspaceSnapshot, look: Look): boolean {
  // Pinned workspaces live in the Pinned section unless the user hid it.
  return (!look.showPinned || !item.pinnedAt) && (look.showBackground || !item.background) && !item.archivingAt;
}

/**
 * Most urgent workspace status for a folded row, or "done" when `where` is null.
 * Grouping by indicator returns only the statuses present, not every workspace.
 */
export function useFoldedStatus(where: ((item: PluginWorkspaceSnapshot) => boolean) | null): Indicator {
  const groups = useWorkspaces({ where: where ?? (() => false), groupBy: (item) => effectiveIndicator(item) });
  return mostUrgent(groups.map((group) => group.key));
}

/** True when the open workspace matches `where`, so a folded row can show it is inside. */
export function useHoldsActive(
  view: PluginSidebarViewProps,
  where: ((item: PluginWorkspaceSnapshot) => boolean) | null,
): boolean {
  const key = view.active.workspace?.key;
  const hits = useWorkspaces({ where: (item) => !!where && item.ref.key === key && where(item) });
  return hits.length > 0;
}

/**
 * A half-strength selected fill behind a folded row that hides the open workspace. `inset` matches
 * the selected workspace row's side margin on rows that have none of their own.
 */
export function ActiveFill({ theme, inset }: { theme: Theme; inset: number }) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        left: inset,
        right: inset,
        borderRadius: 6,
        backgroundColor: theme.colors.border,
        opacity: 0.5,
      }}
    />
  );
}

/**
 * Paseo's folded-project badge: alert for input, spinner for running, dot otherwise.
 * `backdrop` cuts it out of the icon it sits on.
 */
function StatusBadge({
  status,
  theme,
  backdrop,
}: {
  status: Indicator;
  theme: Theme;
  backdrop: boolean;
}) {
  const t = useT();
  if (status === "done") return null;
  const color = indicatorColor(status, theme);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={t(`status.${status}`)}
      pointerEvents="none"
      style={{
        width: 12,
        height: 12,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: backdrop ? theme.colors.surface0 : undefined,
      }}
    >
      {status === "running" || status === "waiting" ? (
        <RunningSpinner color={color} size={10} />
      ) : status === "needs_input" ? (
        <Icon name="CircleAlert" size={11} color={color} />
      ) : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      )}
    </View>
  );
}

/**
 * Puts the status badge on the icon's lower right corner, like Paseo. Without an icon the badge
 * takes the icon's place, in a slot kept while `reserve` is on so the name never shifts.
 */
export function Badged({
  status,
  theme,
  reserve,
  children,
}: {
  status: Indicator;
  theme: Theme;
  reserve: boolean;
  children: ReactNode;
}) {
  if (!children) {
    return reserve ? (
      <View style={{ width: 12, height: 12 }}>
        <StatusBadge status={status} theme={theme} backdrop={false} />
      </View>
    ) : null;
  }
  if (status === "done") return <>{children}</>;
  return (
    <View>
      {children}
      <View pointerEvents="none" style={{ position: "absolute", right: -4, bottom: -4 }}>
        <StatusBadge status={status} theme={theme} backdrop />
      </View>
    </View>
  );
}
