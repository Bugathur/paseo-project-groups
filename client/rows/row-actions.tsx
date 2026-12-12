import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useLook } from "../look";
import { useRowStyles } from "./styles";
import { useActionTooltip } from "../workspace-tooltip";

export function ActionButton({
  icon,
  label,
  color,
  size,
  onPress,
  onHoverIn,
  disabled = false,
}: {
  icon: string;
  label: string;
  color: string;
  size: number;
  onPress: () => void;
  /** Entering a child counts as leaving the row on web, so the button re-asserts the hover. */
  onHoverIn: () => void;
  disabled?: boolean;
}) {
  const tooltip = useActionTooltip(label, onHoverIn);
  return (
    <Pressable
      {...tooltip}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={{ padding: 3, borderRadius: 4 }}
    >
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

/**
 * Row buttons stay mounted and only fade, so a click never lands on the row because the
 * button vanished mid-hover. The detail (count or +/−) keeps its place in the layout; the
 * buttons float over it on hover. `slots` reserves room for the buttons when the detail is short.
 */
export function RowActions({
  show,
  detail,
  slots,
  iconSize,
  children,
}: {
  show: boolean;
  detail: ReactNode;
  slots: number;
  iconSize: number;
  children: ReactNode;
}) {
  const button = iconSize + 6;
  return (
    <View
      style={{
        minWidth: slots * button,
        minHeight: button,
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      {detail !== null ? <View style={{ opacity: show ? 0 : 1 }}>{detail}</View> : null}
      <View
        style={{
          position: "absolute",
          right: 0,
          top: 0,
          bottom: 0,
          flexDirection: "row",
          alignItems: "center",
          opacity: show ? 1 : 0,
        }}
      >
        {children}
      </View>
    </View>
  );
}

/**
 * True when the browser's main pointer cannot hover, as on phones and tablets. Called on the
 * global object itself because a detached `matchMedia` throws in browsers.
 */
const CANNOT_HOVER = (() => {
  const target = globalThis as { matchMedia?: (query: string) => { matches: boolean } };
  return typeof target.matchMedia === "function" && target.matchMedia("(hover: none)").matches;
})();

/**
 * Hover state for row actions. Wherever hover cannot happen (narrow layouts, the native apps,
 * touch-only browsers such as a tablet) the actions always show, because they stay pressable
 * while faded and would otherwise be invisible buttons.
 */
export function useHover(layout: PluginSidebarViewProps["layout"]) {
  const alwaysShow = layout.compact || layout.platform !== "web" || CANNOT_HOVER;
  const [hovered, setHovered] = useState(false);
  const onHoverIn = useCallback(() => setHovered(true), []);
  const onHoverOut = useCallback(() => setHovered(false), []);
  return { show: alwaysShow || hovered, hovered, onHoverIn, onHoverOut };
}

export function TextButton({
  icon,
  label,
  view,
  onPress,
}: {
  icon: string;
  label: string;
  view: PluginSidebarViewProps;
  onPress: () => void;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const muted = view.theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, styles.rounded, { paddingLeft: 8, paddingRight: 8, minWidth: 0 }]}
    >
      <Icon name={icon} size={look.icon} color={muted} />
      <Text selectable={false} numberOfLines={1} style={[styles.detail, { flexShrink: 1 }]}>
        {label}
      </Text>
    </Pressable>
  );
}
