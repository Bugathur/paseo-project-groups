import { usePaseo, useRpc, type ProjectRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { useProject, useWorkspace } from "../navigation-data";
import { Modal, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useT } from "../i18n";
import { markWorkspaceRpc } from "../../shared/rpc";
import { EditableMenuModal } from "../editable-menu-modal";
import { type Theme, MenuRow, errorText, closeOnDismiss, Buttons, DialogButton, Body } from "./common";
import { WorkspaceLabelsDialog } from "./workspace-labels";
import { ExternalMenuItems } from "./external-menu-items";

function WorkspaceProjectLink({ reference, theme, onPress }: {
  reference: ProjectRef; theme: Theme; onPress: (project: ProjectRef) => void;
}) {
  const t = useT();
  const name = useProject(reference, item => item.displayName) ?? reference.id;
  return <MenuRow label={t("project.menuTitle", { name })} icon="Folder" theme={theme} forward
    onPress={() => onPress(reference)} />;
}

export function WorkspaceMenuDialog({
  reference,
  theme,
  onDecorate,
  onArchived,
  onClose,
  onOpenProject,
}: {
  reference: WorkspaceRef;
  theme: Theme;
  onDecorate: (name: string) => void;
  onArchived: () => void;
  onClose: () => void;
  onOpenProject: (project: ProjectRef) => void;
}) {
  const t = useT();
  const paseo = usePaseo();
  const toast = useToast();
  const workspace = useWorkspace(reference, (item) => ({
    title: item.title ?? item.name,
    defaultTitle: item.name,
    customTitle: item.title,
    pinned: !!item.pinnedAt,
    directory: item.directory,
    branch: item.branch,
    worktree: item.kind === "worktree",
    labels: item.labels,
    status: item.status,
    project: item.project,
    projectKind: item.projectKind,
  }));
  const [step, setStep] = useState<"menu" | "rename" | "archive" | "labels">("menu");
  const mark = useRpc(markWorkspaceRpc);
  const [initialName, setInitialName] = useState("");
  const draftName = useRef("");
  const [busy, setBusy] = useState(false);

  if (!workspace) return null;
  const handle = () => paseo.workspaces.ref(reference);
  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true);
    try {
      await action();
      onClose();
      toast.show(done);
    } catch (error) {
      setBusy(false);
      toast.error(`${failed} ${errorText(error)}`);
    }
  };
  const copy = (text: string, done: string) => {
    onClose();
    copyText(text).then(
      () => toast.show(done),
      (error: unknown) => toast.error(t("toast.copyFailed", { reason: errorText(error) })),
    );
  };

  if (step === "rename") {
    const submit = () => {
      const next = draftName.current.trim() || null;
      // Saving the name unchanged would pin an automatic name as a fixed title.
      if (next === (initialName.trim() || null)) return onClose();
      void run(() => handle().setTitle(next), t("workspace.renamed"), t("workspace.renameFailed"));
    };
    return (
      <Modal title={t("workspace.renameTitle")} open onOpenChange={closeOnDismiss(onClose)}>
        <Modal.Content>
          <TextInput
            accessibilityLabel={t("workspace.nameLabel")}
            autoFocus
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            // Keep the native IME in charge of composing text; only seed the input on mount.
            defaultValue={initialName}
            onChangeText={(text) => {
              draftName.current = text;
            }}
            onSubmitEditing={submit}
            editable={!busy}
            placeholder={t("workspace.namePlaceholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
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
          <Buttons>
            <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
            <DialogButton
              label={t("common.save")}
              theme={theme}
              kind="primary"
              onPress={submit}
              disabled={busy}
            />
          </Buttons>
        </Modal.Content>
      </Modal>
    );
  }

  if (step === "labels") {
    return (
      <WorkspaceLabelsDialog
        reference={reference}
        name={workspace.title}
        assigned={workspace.labels}
        theme={theme}
        onClose={onClose}
      />
    );
  }

  if (step === "archive") {
    return (
      <Modal
        title={t("workspace.archiveTitle", { name: workspace.title })}
        open
        onOpenChange={closeOnDismiss(onClose)}
      >
        <Modal.Content>
          {workspace.worktree ? (
            <Body theme={theme} tone="warning">
              {t("workspace.archiveWorktreeWarning")}
            </Body>
          ) : null}
          <Body theme={theme}>{t("workspace.archiveBody")}</Body>
          <Buttons>
            <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
            <DialogButton
              label={busy ? t("workspace.archiving") : t("workspace.archive")}
              theme={theme}
              kind="danger"
              disabled={busy}
              onPress={() =>
                void run(
                  async () => {
                    await handle().archive();
                    onArchived();
                  },
                  t("workspace.archived"),
                  t("workspace.archiveFailed"),
                )
              }
            />
          </Buttons>
        </Modal.Content>
      </Modal>
    );
  }

  return (
    <EditableMenuModal name={workspace.title} title={t("workspace.menuTitle", { name: workspace.title })} theme={theme}
      nameLabel={t("workspace.nameLabel")} renameLabel={t("workspace.renameTitle")} gap={2}
      onRename={async value => { await handle().setTitle(value); return value ?? workspace.defaultTitle; }} onClose={onClose}>
        <MenuRow
          label={t("workspace.rename")}
          icon="Pencil"
          theme={theme}
          onPress={() => {
            const name = workspace.customTitle ?? workspace.title;
            draftName.current = name;
            setInitialName(name);
            setStep("rename");
          }}
        />
        {workspace.status === "attention" || workspace.status === "failed" || workspace.status === "done" ? (
          <MenuRow
            label={workspace.status === "done" ? t("workspace.markUnread") : t("workspace.markRead")}
            icon={workspace.status === "done" ? "CircleDot" : "CircleCheck"}
            theme={theme}
            disabled={busy}
            onPress={() =>
              void run(
                async () => {
                  const result = await mark({
                    hostId: reference.hostId,
                    workspaceId: reference.id,
                    read: workspace.status !== "done",
                  });
                  if (!result.done) throw new Error(t("workspace.markOtherHost"));
                },
                workspace.status === "done" ? t("workspace.markUnread") : t("workspace.markRead"),
                t("workspace.markFailed"),
              )
            }
          />
        ) : null}
        <MenuRow
          label={t("workspace.color")}
          icon="Palette"
          theme={theme}
          onPress={() => onDecorate(workspace.title)}
        />
        <MenuRow
          label={workspace.pinned ? t("workspace.unpin") : t("workspace.pin")}
          icon={workspace.pinned ? "PinOff" : "Pin"}
          theme={theme}
          disabled={busy}
          onPress={() =>
            void run(
              () => handle().setPinned(!workspace.pinned),
              workspace.pinned ? t("workspace.unpinned") : t("workspace.pinned"),
              t("workspace.pinFailed"),
            )
          }
        />
        <MenuRow label={t("workspace.labels")} icon="Tag" theme={theme} onPress={() => setStep("labels")} />
        <MenuRow
          label={t("workspace.copyPath")}
          icon="Copy"
          theme={theme}
          onPress={() => copy(workspace.directory, t("toast.pathCopied"))}
        />
        {workspace.branch ? (
          <MenuRow
            label={t("workspace.copyBranch")}
            icon="GitBranch"
            theme={theme}
            onPress={() => copy(workspace.branch ?? "", t("toast.branchCopied"))}
          />
        ) : null}
        <ExternalMenuItems theme={theme} onClose={onClose} context={{ target: "workspace",
          hostId: reference.hostId, projectId: workspace.project.id, workspaceId: reference.id,
          ...(workspace.projectKind && { projectKind: workspace.projectKind }) }} />
        <MenuRow
          label={t("workspace.archive")}
          icon="Archive"
          theme={theme}
          danger
          onPress={() => setStep("archive")}
        />
        <View style={{ borderTopWidth: 1, borderColor: theme.colors.border, marginVertical: 6 }} />
        <WorkspaceProjectLink reference={workspace.project} theme={theme} onPress={onOpenProject} />
    </EditableMenuModal>
  );
}
