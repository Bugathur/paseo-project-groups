import { Icon } from "@getpaseo/plugin/client/ui";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useLook } from "../look";
import { LabelChip, labelKey, useLabelCatalog } from "../labels";
import { compactTimeAgo } from "../model";
import { type Theme, useRowStyles } from "./styles";

/** The line under a workspace name: its branch, then its labels, like the app's meta row. */
export function MetaLine({
  hostId,
  branch,
  labels,
  theme,
}: {
  hostId: string;
  branch: string | null;
  labels: readonly string[];
  theme: Theme;
}) {
  const look = useLook();
  const styles = useRowStyles(theme);
  const catalog = useLabelCatalog(hostId);
  const colors = new Map((catalog.labels ?? []).map((label) => [labelKey(label.name), label.color]));
  const items: ReactNode[] = [];
  if (branch) {
    items.push(
      <View key="branch" style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1, minWidth: 0 }}>
        <Icon name="GitBranch" size={look.small} color={theme.colors.foregroundMuted} />
        <Text selectable={false} numberOfLines={1} style={[styles.detail, { flexShrink: 1 }]}>
          {branch}
        </Text>
      </View>,
    );
  }
  for (const label of labels) {
    items.push(
      <LabelChip
        key={`label:${labelKey(label)}`}
        name={label}
        color={colors.get(labelKey(label))}
        theme={theme}
        fontSize={look.small}
        lineHeight={look.smallLine}
      />,
    );
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0, overflow: "hidden" }}>
      {items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 && index === 1 && branch ? <Text style={styles.detail}>·</Text> : null}
          {item}
        </Fragment>
      ))}
    </View>
  );
}

/** A compact age that keeps itself current. */
export function TimeAgo({ iso, style }: { iso: string; style: object }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text selectable={false} numberOfLines={1} style={style}>
      {compactTimeAgo(iso, now)}
    </Text>
  );
}
