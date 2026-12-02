import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useT } from "./i18n";

type Theme = PluginSidebarViewProps["theme"];

/** Keep the host's adaptive modal, close button, safe areas and portal context intact. */
export function EditableMenuModal({ name, title, nameLabel, renameLabel, theme, onRename, onClose, gap = 8, children }: {
  name: string; title: string; nameLabel: string; renameLabel: string; theme: Theme;
  onRename: (value: string | null) => Promise<string | void>;
  onClose: () => void; gap?: number; children: ReactNode;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState("");
  const draft = useRef("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState(200);
  const [optimistic, setOptimistic] = useState<{ source: string; value: string } | null>(null);
  const shown = optimistic?.source === name ? optimistic.value : name;
  const shownTitle = shown === name ? title : title.replace(name, shown);
  const lastTap = useRef(0);
  const titleRef = useRef<View>(null);
  const begin = () => {
    if (pending.current) return;
    draft.current = shown;
    setInitial(shown);
    setError(null);
    setEditing(true);
  };
  useEffect(() => {
    if (Platform.OS !== "web" || editing) return;
    const node = titleRef.current as unknown as {
      addEventListener(type: "dblclick", listener: () => void): void;
      removeEventListener(type: "dblclick", listener: () => void): void;
    } | null;
    if (!node?.addEventListener) return;
    node.addEventListener("dblclick", begin);
    return () => node.removeEventListener("dblclick", begin);
  }, [editing, shown, busy]);
  const cancel = () => {
    if (pending.current) return;
    setEditing(false);
    setError(null);
  };
  const save = async () => {
    if (pending.current) return;
    const next = draft.current.trim() || null;
    // Leaving an automatic display name unchanged must not make it a fixed custom name.
    if (next === (initial.trim() || null)) { cancel(); return; }
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const confirmed = await onRename(next);
      const value = typeof confirmed === "string" ? confirmed : next;
      setOptimistic(value === null ? null : { source: name, value });
      setEditing(false);
    } catch (problem) {
      setError(t("common.renameFailed", { reason: problem instanceof Error ? problem.message : String(problem) }));
    } finally { pending.current = false; setBusy(false); }
  };
  const button = (icon: string, label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy}
      accessibilityState={{ disabled: busy }} hitSlop={4} onPress={onPress} style={{ padding: 5 }}>
      <Icon name={icon} size={16} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
  // SDK 0.17's title is a string. Its supported ReactNode leading slot hosts our title/editor;
  // body layout bounds its width so the host-owned close button keeps its space on small screens.
  const header = <View style={{ width, gap: 4 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {editing ? <>
        <TextInput accessibilityLabel={nameLabel} autoFocus selectTextOnFocus autoCapitalize="none" autoCorrect={false}
          defaultValue={initial} onChangeText={value => { draft.current = value; }} editable={!busy}
          onSubmitEditing={() => void save()}
          onKeyPress={event => {
            if (event.nativeEvent.key === "Escape") { event.stopPropagation(); cancel(); }
          }}
          placeholder={t("common.defaultName")}
          style={{ flex: 1, minWidth: 0, fontSize: 14, color: theme.colors.foreground, borderWidth: 1,
            borderColor: theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5 }} />
        {button("Check", t("common.save"), () => void save())}
        {button("X", t("common.cancel"), cancel)}
      </> : <>
        <Pressable ref={titleRef} accessibilityRole="header" accessibilityLabel={shownTitle}
          onPress={() => {
            if (Platform.OS === "web") return; // Real dblclick is bound to the title node above.
            const now = Date.now();
            if (now - lastTap.current < 350) begin();
            lastTap.current = now;
          }} style={{ flexShrink: 1, minWidth: 0 }}>
          <Text selectable={false} numberOfLines={1} style={{ color: theme.colors.foreground, fontWeight: "600", fontSize: 14 }}>{shownTitle}</Text>
        </Pressable>
        {button("Pencil", renameLabel, begin)}
      </>}
    </View>
    {error ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
  </View>;
  return <Modal title="" icon={header} open onOpenChange={open => {
    if (open || pending.current) return;
    if (editing) cancel(); else onClose();
  }}>
    <Modal.Content contentContainerStyle={{ padding: 8 }}>
      <View onLayout={event => setWidth(Math.max(80, event.nativeEvent.layout.width - 80))} style={{ gap }}>
        {children}
      </View>
    </Modal.Content>
  </Modal>;
}
