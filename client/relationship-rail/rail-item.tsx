import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { View } from "react-native";
import { type RailSegment, RAIL_BASE_X, LANE_STEP, RAIL_RADIUS, EPSILON, CROSSING_HALO_PAD } from "./geometry";
import { type RailTone, familyColor, railStyleTokens } from "./appearance";

export function RailItem({
  rail,
  allRails,
  tone,
  activeParentKey,
  elbowEndX,
  theme,
}: {
  rail: RailSegment;
  allRails: readonly RailSegment[];
  tone: RailTone;
  activeParentKey: string | null;
  elbowEndX: number;
  theme: PluginSidebarViewProps["theme"];
}) {
  const external = rail.parentKey.startsWith("external:");
  const x = RAIL_BASE_X + rail.lane * LANE_STEP;
  const armEnd = elbowEndX - 1;
  const baseHex = familyColor(rail.parentKey);
  const {
    stroke,
    lineColor,
    parentDotColor,
    parentHaloColor,
    parentDotSize,
    parentHaloSize,
    childDotColor,
    childDotSize,
  } = railStyleTokens(baseHex, tone);
  const surface = theme.colors.surface0;
  const { parent, children, top, bottom } = rail;
  const span = bottom - top;
  const radius = Math.min(RAIL_RADIUS, Math.max(0, span / 2));

  // All arms (parent guide arm + child branch arms) share identical seam-free geometry.
  const arms: { key: string; y: number; kind: "parent" | "child" }[] = [
    { key: `parent:${rail.parentKey}`, y: parent, kind: "parent" },
    ...children.map((child) => ({ key: `child:${child.key}`, y: child.y, kind: "child" as const })),
  ];

  // Vertical trunk strictly spans between the top and bottom corner curves with 0px overlap.
  const trunkTop = top + radius;
  const trunkBottom = bottom - radius;
  const trunkHeight = Math.max(0, trunkBottom - trunkTop);

  // Horizontal bridge halos: only for strict interior crossings so 3-level chains (A -> B -> C)
  // sharing a relay row never erase the other family's endpoint corner on B.
  const horizontalCrossings: { key: string; x: number; y: number; width: number; height: number }[] = [];
  for (const arm of arms) {
    for (const other of allRails) {
      if (other.parentKey === rail.parentKey || other.lane <= rail.lane) continue;
      // If the crossed inner rail is the active highlighted rail, let the active rail ride on top.
      if (activeParentKey && other.parentKey === activeParentKey) continue;
      if (arm.y > other.top + EPSILON && arm.y < other.bottom - EPSILON) {
        const otherX = RAIL_BASE_X + other.lane * LANE_STEP;
        const otherStroke = activeParentKey ? 1.25 : 1.5;
        horizontalCrossings.push({
          key: `hbridge:${arm.key}:${other.parentKey}`,
          x: otherX - CROSSING_HALO_PAD,
          y: arm.y - stroke / 2 - CROSSING_HALO_PAD,
          width: otherStroke + CROSSING_HALO_PAD * 2,
          height: stroke + CROSSING_HALO_PAD * 2,
        });
      }
    }
  }

  // Vertical bridge halos: when THIS rail is active on an inner lane and its vertical trunk
  // strictly crosses a dimmed outer rail's horizontal arm, paint a crisp `surface0` vertical gap.
  const verticalCrossings: { key: string; x: number; y: number; width: number; height: number }[] = [];
  if (tone === "active") {
    for (const other of allRails) {
      if (other.parentKey === rail.parentKey || other.lane >= rail.lane) continue;
      const otherArmYs = [other.parent, ...other.children.map((child) => child.y)];
      for (const armY of otherArmYs) {
        if (armY > top + EPSILON && armY < bottom - EPSILON) {
          verticalCrossings.push({
            key: `vbridge:${other.parentKey}:${armY}`,
            x: x - CROSSING_HALO_PAD,
            y: armY - 1.25 / 2 - CROSSING_HALO_PAD,
            width: stroke + CROSSING_HALO_PAD * 2,
            height: 1.25 + CROSSING_HALO_PAD * 2,
          });
        }
      }
    }
  }

  return (
    <>
      {verticalCrossings.map((bridge) => (
        <View
          key={bridge.key}
          testID="rail-bridge-halo"
          style={{
            position: "absolute",
            left: bridge.x,
            top: bridge.y,
            width: bridge.width,
            height: bridge.height,
            backgroundColor: surface,
          }}
        />
      ))}

      {trunkHeight > 0 ? (
        <View
          style={{
            position: "absolute",
            left: x,
            top: trunkTop,
            height: trunkHeight,
            width: stroke,
            ...(external ? { borderStyle: "dashed", borderLeftWidth: stroke, borderColor: lineColor } : { backgroundColor: lineColor }),
          }}
        />
      ) : null}

      {horizontalCrossings.map((bridge) => (
        <View
          key={bridge.key}
          testID="rail-bridge-halo"
          style={{
            position: "absolute",
            left: bridge.x,
            top: bridge.y,
            width: bridge.width,
            height: bridge.height,
            backgroundColor: surface,
          }}
        />
      ))}

      {arms.map((arm) => {
        // Both parent and child arms stop flush at the left rim of their solid dots so translucent
        // colors never double-stack and soft halos stay clean on selected/highlighted rows.
        const stopX = arm.kind === "child" ? armEnd - childDotSize / 2 : armEnd - parentDotSize / 2;
        const isTop = span > EPSILON && Math.abs(arm.y - top) < EPSILON;
        const isBottom = span > EPSILON && Math.abs(arm.y - bottom) < EPSILON;

        if (isTop) {
          return (
            <View
              key={arm.key}
              style={{
                position: "absolute",
                left: x,
                top: arm.y - stroke / 2,
                width: Math.max(radius + stroke, stopX - x),
                height: radius + stroke / 2,
                borderLeftWidth: stroke,
                borderTopWidth: stroke,
                borderRightWidth: 0,
                borderBottomWidth: 0,
                borderTopLeftRadius: radius,
                ...(external ? { borderStyle: "dashed" as const } : {}),
                borderColor: lineColor,
              }}
            />
          );
        }

        if (isBottom) {
          return (
            <View
              key={arm.key}
              style={{
                position: "absolute",
                left: x,
                top: arm.y - radius,
                width: Math.max(radius + stroke, stopX - x),
                height: radius + stroke / 2,
                borderLeftWidth: stroke,
                borderBottomWidth: stroke,
                borderRightWidth: 0,
                borderTopWidth: 0,
                borderBottomLeftRadius: radius,
                ...(external ? { borderStyle: "dashed" as const } : {}),
                borderColor: lineColor,
              }}
            />
          );
        }

        const startX = span > EPSILON ? x + stroke : x;
        return (
          <View
            key={arm.key}
            style={{
              position: "absolute",
              left: startX,
              top: arm.y - stroke / 2,
              width: Math.max(0, stopX - startX),
              height: stroke,
              ...(external ? { borderStyle: "dashed", borderTopWidth: stroke, borderColor: lineColor } : { backgroundColor: lineColor }),
            }}
          />
        );
      })}

      {/* Parent origin node: soft translucent family-color glow ring around a solid core dot. */}
      <View
        testID="rail-parent-halo"
        style={{
          position: "absolute",
          left: armEnd - parentHaloSize / 2,
          top: parent - parentHaloSize / 2,
          width: parentHaloSize,
          height: parentHaloSize,
          borderRadius: parentHaloSize / 2,
          backgroundColor: parentHaloColor,
        }}
      />
      <View
        testID="rail-parent-node"
        style={{
          position: "absolute",
          left: armEnd - parentDotSize / 2,
          top: parent - parentDotSize / 2,
          width: parentDotSize,
          height: parentDotSize,
          borderRadius: parentDotSize / 2,
          backgroundColor: parentDotColor,
        }}
      />

      {/* Child terminal dots: smaller solid dots finishing each child arm cleanly. */}
      {children.map((child) => (
        <View
          key={`dot:${child.key}`}
          testID="rail-child-node"
          style={{
            position: "absolute",
            left: armEnd - childDotSize / 2,
            top: child.y - childDotSize / 2,
            width: childDotSize,
            height: childDotSize,
            borderRadius: childDotSize / 2,
            backgroundColor: childDotColor,
          }}
        />
      ))}
    </>
  );
}
