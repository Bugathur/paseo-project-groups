import type { PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable } from "react-native";
import { useT } from "./i18n";
import { openWorkspaceChat } from "./workspace-chat";
import { useActionTooltip } from "./workspace-tooltip";

/** Shortcut to Paseo's + → Agent: open a native draft, never create an agent here. */
export function NewChatButton({ reference, name, view, size, onHoverIn }: {
  reference: WorkspaceRef; name: string; view: PluginSidebarViewProps; size: number; onHoverIn: () => void;
}) {
  const t = useT();
  const label = t("workspace.newChat", { name });
  const tooltip = useActionTooltip(label, onHoverIn);
  const toast = useToast();
  const latest = useRef(view);
  latest.current = view;
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  // The native SDK cannot open draft tabs; don't offer a different creation flow there.
  if (Platform.OS !== "web") return null;
  return (
    <Pressable {...tooltip} accessibilityRole="button" accessibilityLabel={label}
      hitSlop={4} disabled={busy} accessibilityState={{ disabled: busy }}
      onPress={async () => {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true);
        try {
          await openWorkspaceChat({ reference, navigation: view.navigation,
            isActive: () => latest.current.active.workspace?.key === reference.key, signal: controller.signal });
        } catch (error) {
          toast.error(t("workspace.openChatFailed", { reason: error instanceof Error ? error.message : String(error) }));
        } finally {
          if (!controller.signal.aborted) setBusy(false);
          if (pending.current === controller) pending.current = null;
        }
      }}
      style={{ padding: 3, borderRadius: 4 }}>
      <Icon name="MessageSquarePlus" size={size} color={view.theme.colors.foregroundMuted} />
    </Pressable>
  );
}
