import { getPaseoClient, useHosts } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useSyncExternalStore } from "react";
import { Pressable } from "react-native";
import { useWorkspacePathHover } from "./workspace-tooltip";
import { useT } from "./i18n";
import { useLook } from "./look";
import { RunningSpinner } from "./running-spinner";


// Host rows can occur in several groups, and independently loaded installations share this state.
const key = Symbol.for("paseo.project-groups.provider-refresh.v1");
const globalState = globalThis as unknown as Record<symbol, {
  pending: Set<string>; listeners: Set<() => void>;
} | undefined>;
const state = globalState[key] ??= { pending: new Set<string>(), listeners: new Set<() => void>() };
const subscribe = (listener: () => void) => {
  state.listeners.add(listener);
  return () => { state.listeners.delete(listener); };
};
const notify = () => { for (const listener of state.listeners) listener(); };

export function ProviderRefreshButton({ hostId, color, visible = true }: { hostId: string; color: string; visible?: boolean }) {
  const look = useLook();
  const t = useT();
  const toast = useToast();
  const tooltip = useWorkspacePathHover("Перезапустить провайдер OpenCode");
  const online = useHosts().some(host => host.serverId === hostId && host.status === "online");
  const busy = useSyncExternalStore(subscribe, () => state.pending.has(hostId));
  if (!look.showProviderRefresh) return null;
  const disabled = busy || !online;
  const refresh = async () => {
    if (state.pending.has(hostId) || !online) return;
    state.pending.add(hostId);
    notify();
    try {
      const result = await getPaseoClient(hostId).providers.refresh({ providers: ["opencode"] });
      if (!result.acknowledged) throw new Error("Refresh was not acknowledged");
    } catch (error) {
      toast.error(t("settings.refreshOpenCodeFailed", {
        reason: error instanceof Error ? error.message : String(error),
      }));
    } finally {
      state.pending.delete(hostId);
      notify();
    }
  };
  return <Pressable ref={tooltip.ref} onHoverIn={tooltip.onHoverIn} onHoverOut={tooltip.onHoverOut}
    pointerEvents={visible ? "auto" : "none"}
    accessibilityRole="button" accessibilityLabel="Перезапустить провайдер OpenCode"
    accessibilityState={{ disabled, busy }} disabled={disabled} hitSlop={4}
    onPress={event => { event.stopPropagation(); tooltip.onHoverOut(); void refresh(); }}
    style={{ padding: 3, borderRadius: 4, opacity: !visible ? 0 : disabled && !busy ? 0.4 : 1 }}>
    {busy ? <RunningSpinner size={look.icon} color={color} /> : <Icon name="RefreshCw" size={look.icon} color={color} />}
  </Pressable>;
}
