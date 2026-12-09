import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export type Theme = PluginSidebarViewProps["theme"];

export const closeOnDismiss = (onClose: () => void) => (open: boolean) => (open ? undefined : onClose());

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function MenuRow({
  label,
  icon,
  theme,
  onPress,
  checked = false,
  forward = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  icon: string;
  theme: Theme;
  onPress: () => void;
  checked?: boolean;
  forward?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 36,
        paddingHorizontal: 10,
        borderRadius: 6,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: checked ? theme.colors.surface2 : undefined,
      }}
    >
      <Icon name={icon} size={15} color={danger ? color : theme.colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flex: 1, color, fontSize: 13 }}>
        {label}
      </Text>
      {checked ? <Icon name="Check" size={15} color={theme.colors.accent} /> : null}
      {forward ? <Icon name="ChevronRight" size={15} color={theme.colors.foregroundMuted} /> : null}
    </Pressable>
  );
}

export function MenuSection({ title, theme, children }: { title: string; theme: Theme; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text
        style={{ color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10, paddingTop: 6 }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

export function DialogButton({
  label,
  theme,
  onPress,
  kind = "plain",
  disabled = false,
}: {
  label: string;
  theme: Theme;
  onPress: () => void;
  kind?: "plain" | "danger" | "primary";
  disabled?: boolean;
}) {
  const background =
    kind === "danger"
      ? theme.colors.statusDanger
      : kind === "primary"
        ? theme.colors.accent
        : theme.colors.surface2;
  const color = kind === "plain" ? theme.colors.foreground : theme.colors.accentForeground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 6,
        backgroundColor: background,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Text style={{ color, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Body({
  theme,
  children,
  tone = "plain",
}: {
  theme: Theme;
  children: ReactNode;
  tone?: "plain" | "warning";
}) {
  return (
    <Text
      style={{
        color: tone === "warning" ? theme.colors.statusDanger : theme.colors.foreground,
        fontSize: 13,
        lineHeight: 19,
      }}
    >
      {children}
    </Text>
  );
}

export function Buttons({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>{children}</View>;
}

export function MenuHint({ text, theme }: { text: string; theme: Theme }) {
  return (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, paddingHorizontal: 10 }}>{text}</Text>
  );
}
