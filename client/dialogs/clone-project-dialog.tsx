import type { PluginSidebarViewProps, ProjectRef } from "@getpaseo/plugin/client";
import { Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { useProject } from "../navigation-data";
import { getProjectActionRouter } from "../project-actions";
import { useT } from "../i18n";
import { Body, Buttons, DialogButton, errorText } from "./common";

export function CloneProjectDialog({ reference, view, onCreated, onClose }: {
  reference: ProjectRef;
  view: PluginSidebarViewProps;
  onCreated(projectId: string, workspaceId: string): Promise<void>;
  onClose(): void;
}) {
  const t = useT();
  const project = useProject(reference, p => ({ name: p.displayName, path: p.rootPath }));
  const [name, setName] = useState(`${project?.name ?? reference.id}-copy`);
  const [path, setPath] = useState(`${project?.path ?? ""}-copy`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<string | null>(null);
  const locked = useRef(false);
  const submit = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); setError("");
    const operationId = operation.current ??= `clone-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      let result = await getProjectActionRouter().clone(reference, {
        operationId, start: { targetDirectory: path.trim(), customName: name.trim() },
      });
      while (result.status === "running") {
        await new Promise(resolve => setTimeout(resolve, 1000));
        result = await getProjectActionRouter().clone(reference, { operationId });
      }
      if (result.status === "error") { operation.current = null; throw new Error(result.error); }
      await onCreated(result.projectId, result.workspaceId);
      onClose();
    } catch (error) { setError(errorText(error)); }
    finally { locked.current = false; setBusy(false); }
  };
  const theme = view.theme;
  const style = { color: theme.colors.foreground, padding: 10, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6 };
  return <Modal title={t("project.clone")} open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Modal.Content contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Body theme={theme}>{t("project.cloneBody")}</Body>
      <TextInput accessibilityLabel={t("project.nameLabel")} placeholder={t("project.nameLabel")}
        value={name} onChangeText={setName} editable={!busy && !operation.current} style={style} />
      <TextInput accessibilityLabel={t("project.clonePath")} placeholder={t("project.clonePath")}
        value={path} onChangeText={setPath} editable={!busy && !operation.current} autoCapitalize="none" autoCorrect={false} style={style} />
      {error ? <Body theme={theme} tone="warning">{error}</Body> : null}
      <Buttons>
        <DialogButton label={t("common.cancel")} theme={theme} disabled={busy} onPress={onClose} />
        <DialogButton label={busy ? t("project.cloning") : t("project.clone")} theme={theme}
          disabled={busy || !name.trim() || !path.trim()} kind="primary" onPress={() => void submit()} />
      </Buttons>
    </Modal.Content>
  </Modal>;
}
