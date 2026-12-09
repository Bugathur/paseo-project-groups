import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { View } from "react-native";
import { type RailSegment, LANE_STEP, RAIL_ELBOW_INSET } from "./geometry";
import { type RailTone } from "./appearance";
import { RailItem } from "./rail-item";

export function RelationshipRail({
  rails,
  laneCount = 1,
  activeParentKey = null,
  theme,
}: {
  rails: readonly RailSegment[];
  laneCount?: number;
  activeParentKey?: string | null;
  theme: PluginSidebarViewProps["theme"];
}) {
  if (!rails.length) return null;
  const extra = laneCount * LANE_STEP;
  const elbowEndX = extra + RAIL_ELBOW_INSET;
  // Draw inner (larger lane) non-active rails first so outer arms bridge cleanly over inner trunks,
  // and always draw the active/hovered family last on top.
  const inactive = rails
    .filter((item) => item.parentKey !== activeParentKey)
    .sort((a, b) => b.lane - a.lane || a.parentKey.localeCompare(b.parentKey));
  const active = activeParentKey ? rails.filter((item) => item.parentKey === activeParentKey) : [];
  const ordered = [...inactive, ...active];

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: elbowEndX + 5 }}
    >
      {ordered.map((rail) => {
        const tone: RailTone =
          activeParentKey === null ? "default" : rail.parentKey === activeParentKey ? "active" : "dimmed";
        return (
          <RailItem
            key={rail.parentKey}
            rail={rail}
            allRails={rails}
            tone={tone}
            activeParentKey={activeParentKey}
            elbowEndX={elbowEndX}
            theme={theme}
          />
        );
      })}
    </View>
  );
}
