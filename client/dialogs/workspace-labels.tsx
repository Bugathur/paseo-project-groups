import { usePaseo, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useWorkspaces } from "../navigation-data";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useT } from "../i18n";
import { labelColors, labelKey, useLabelCatalog } from "../labels";
import { type Theme, errorText, closeOnDismiss, MenuHint, DialogButton, Buttons } from "./common";

/**
 * Ticks the workspace's labels on and off, like the app's Labels submenu. Lists the host's labels
 * with their colors, plus any name seen on a workspace when the host's list is unavailable.
 */
export function WorkspaceLabelsDialog({
  reference,
  name,
  assigned,
  theme,
  onClose,
}: {
  reference: WorkspaceRef;
  name: string;
  assigned: readonly string[];
  theme: Theme;
  onClose: () => void;
}) {
  const t = useT();
  const paseo = usePaseo();
  const toast = useToast();
  const catalog = useLabelCatalog(reference.hostId);
  // Grouping by label yields one group per label name in use on this host.
  const seenNames = useWorkspaces({
    where: (item) => item.hostId === reference.hostId,
    groupBy: (item) => item.labels,
  }).map((group) => group.key);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const assignedKeys = new Set(assigned.map(labelKey));
  const colors = new Map((catalog.labels ?? []).map((label) => [labelKey(label.name), label.color]));
  const names = new Map<string, string>();
  for (const label of catalog.labels ?? []) names.set(labelKey(label.name), label.name);
  for (const label of [...seenNames, ...assigned]) if (!names.has(labelKey(label))) names.set(labelKey(label), label);
  const list = [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

  const toggle = async (label: string, on: boolean) => {
    setBusy(true);
    try {
      await paseo.workspaces.ref(reference).setLabel(label, { assigned: on });
      await catalog.refresh();
    } catch (error) {
      toast.error(`${t("workspace.labelsFailed")} ${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const add = () => {
    const label = draft.replace(/\s+/g, " ").trim();
    if (!label) return;
    setDraft("");
    void toggle(label, true);
  };

  return (
    <Modal title={t("workspace.labelsTitle", { name })} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        <View style={{ gap: 2 }}>
          {list.length === 0 ? <MenuHint text={t("workspace.labelsEmpty")} theme={theme} /> : null}
          {list.map((label) => {
            const on = assignedKeys.has(labelKey(label));
            return (
              <Pressable
                key={labelKey(label)}
                accessibilityRole="checkbox"
                accessibilityLabel={label}
                accessibilityState={{ checked: on, disabled: busy }}
                disabled={busy}
                onPress={() => void toggle(label, !on)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 36,
                  paddingHorizontal: 10,
                  borderRadius: 6,
                  opacity: busy ? 0.6 : 1,
                }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: labelColors(colors.get(labelKey(label)), theme).text,
                  }}
                />
                <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }}>
                  {label}
                </Text>
                {on ? <Icon name="Check" size={15} color={theme.colors.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <TextInput
            accessibilityLabel={t("workspace.newLabel")}
            autoCapitalize="none"
            autoCorrect={false}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            editable={!busy}
            placeholder={t("workspace.newLabelPlaceholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              flex: 1,
              color: theme.colors.foreground,
              fontSize: 13,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
            }}
          />
          <DialogButton label={t("workspace.addLabel")} theme={theme} onPress={add} disabled={busy || !draft.trim()} />
        </View>
        <Buttons>
          <DialogButton label={t("workspace.labelsDone")} theme={theme} kind="primary" onPress={onClose} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}
