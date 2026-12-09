import { type PluginSidebarViewProps, type ProjectRef } from "@getpaseo/plugin/client";
import { Animated, Text, View } from "react-native";
import { DecorIcon, useDecorations } from "../decor";
import type { Hit } from "../hit";
import { useLook } from "../look";
import { ProjectIcon } from "../project-icon";
import { type DragSubject } from "../model";

type Theme = PluginSidebarViewProps["theme"];

export function DropIndicator({ hit, theme }: { hit: Hit; theme: Theme }) {
  const indicator = hit.indicator;
  if (indicator.kind === "line") {
    return (
      <View
        style={{
          position: "absolute",
          left: 8,
          right: 8,
          top: indicator.y - 1,
          height: 2,
          borderRadius: 1,
          backgroundColor: theme.colors.accent,
          pointerEvents: "none",
        }}
      />
    );
  }
  return (
    <View
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        top: indicator.y,
        height: indicator.height,
        borderRadius: 6,
        borderWidth: 1.5,
        borderColor: theme.colors.accent,
        pointerEvents: "none",
      }}
    />
  );
}

export function Ghost({ subject, reference, y, theme }: {
  subject: DragSubject;
  reference?: ProjectRef;
  y: Animated.Value;
  theme: Theme;
}) {
  const look = useLook();
  const decoration = useDecorations().get(
    subject.kind === "group" ? "groups" : "projects",
    subject.kind === "group" ? subject.id : subject.key,
  );
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 20,
        right: 8,
        top: 0,
        minHeight: look.row,
        // Opaque with a shadow so rows underneath never show through the dragged row.
        shadowColor: "#000",
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 6,
        paddingHorizontal: 10,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.accent,
        backgroundColor: theme.colors.surface1,
        pointerEvents: "none",
        transform: [{ translateY: y }],
      }}
    >
      {reference ? (
        <ProjectIcon
          reference={reference}
          icon={decoration.icon}
          color={decoration.color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      ) : (
        <DecorIcon
          icon={decoration.icon}
          fallback={subject.kind === "group" ? "Layers" : "Folder"}
          color={decoration.color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      )}
      <Text
        numberOfLines={1}
        style={{
          color: decoration.color ?? theme.colors.foreground,
          fontSize: look.text,
          lineHeight: look.line,
        }}
      >
        {subject.label}
      </Text>
    </Animated.View>
  );
}
