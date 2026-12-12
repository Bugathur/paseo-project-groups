import { type ProjectRef } from "@getpaseo/plugin/client";
import { useProject, useWorkspaces } from "../navigation-data";
import { Modal, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { View } from "react-native";
import { useT } from "../i18n";
import { groupOfProject, type Parents } from "../model";
import { groupPath } from "../group-tree";
import type { ProjectGroup } from "../../shared/settings";
import { EditableMenuModal } from "../editable-menu-modal";
import { getProjectActionRouter } from "../project-actions";
import { ExternalMenuItems } from "./external-menu-items";
import {
  type Theme,
  MenuRow,
  MenuSection,
  MenuHint,
  errorText,
  closeOnDismiss,
  Body,
  Buttons,
  DialogButton,
} from "./common";

function ProjectChoice({
  reference,
  checked,
  theme,
  onChoose,
  query = "",
}: {
  reference: ProjectRef;
  checked: boolean;
  theme: Theme;
  onChoose: (key: string) => void;
  query?: string;
}) {
  const name = useProject(reference, (item) => item.displayName) ?? reference.id;
  if (!name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) return null;
  return (
    <MenuRow
      label={name}
      icon="CornerDownRight"
      checked={checked}
      theme={theme}
      onPress={() => onChoose(reference.key)}
    />
  );
}

/** Projects this one can go under: the other top-level projects of its own section, in sidebar order. */
function ParentSection({
  reference,
  candidates,
  parents,
  theme,
  onChoose,
  onUnnest,
  query,
}: {
  reference: ProjectRef;
  candidates: readonly ProjectRef[];
  parents: Parents;
  theme: Theme;
  onChoose: (key: string) => void;
  onUnnest: () => void;
  query?: string;
}) {
  const t = useT();
  const current = parents[reference.key] ?? null;
  const hasSubProjects = Object.values(parents).includes(reference.key);
  return (
    <MenuSection title={t("project.parentSection")} theme={theme}>
      {hasSubProjects ? (
        <MenuHint text={t("project.parentHasSubProjects")} theme={theme} />
      ) : candidates.length === 0 ? (
        <MenuHint text={t("project.parentNone")} theme={theme} />
      ) : (
        candidates.map((item) => (
          <ProjectChoice
            key={item.key}
            reference={item}
            checked={item.key === current}
            theme={theme}
            onChoose={onChoose}
            query={query}
          />
        ))
      )}
      {current !== null ? (
        <MenuRow label={t("project.unnest")} icon="CornerLeftUp" theme={theme} onPress={onUnnest} />
      ) : null}
    </MenuSection>
  );
}

export function ProjectMenuDialog({
  reference,
  groups,
  parents,
  parentChoices,
  theme,
  onChooseGroup,
  onChooseParent,
  onUnnest,
  onNewWorkspace,
  onClone,
  onOpenSettings,
  onDecorate,
  onRemove,
  onClose,
  onBack,
}: {
  reference: ProjectRef;
  groups: readonly ProjectGroup[];
  parents: Parents;
  /** Projects it can go under, see ParentSection. */
  parentChoices: readonly ProjectRef[];
  theme: Theme;
  onChooseGroup: (groupId: string | null) => void;
  onChooseParent: (parentKey: string) => void;
  onUnnest: () => void;
  onNewWorkspace: () => void;
  onClone: () => void;
  /** Undefined where the app's project settings page can't be opened. */
  onOpenSettings?: () => void;
  onDecorate: (name: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const project = useProject(reference, (item) => ({ name: item.displayName, path: item.rootPath, kind: item.kind }));
  const name = project?.name ?? reference.id;
  const [step, setStep] = useState<"menu" | "groups" | "parents">("menu");
  const [query, setQuery] = useState("");
  const back = () => { setStep("menu"); setQuery(""); };
  // A sub-project is in no group, but it is not in Ungrouped either.
  const current = reference.key in parents ? undefined : groupOfProject(groups, reference.key);
  const copyPath = () => {
    if (!project) return;
    onClose();
    copyText(project.path).then(
      () => toast.show(t("toast.pathCopied")),
      (error: unknown) => toast.error(t("toast.copyFailed", { reason: errorText(error) })),
    );
  };
  return (
    <EditableMenuModal name={name} title={t("project.menuTitle", { name })} theme={theme}
      nameLabel={t("project.nameLabel")} renameLabel={t("project.rename")}
      onRename={async value => (await getProjectActionRouter().rename(reference, value)).customName ?? undefined}
      onClose={onClose}>
        {step !== "menu" ? <MenuRow label={t("common.back")} icon="ArrowLeft" theme={theme} onPress={back} />
          : onBack ? <MenuRow label={t("common.back")} icon="ArrowLeft" theme={theme} onPress={onBack} /> : null}
        {step !== "menu" ? <TextInput accessibilityLabel={t("common.search")} placeholder={t("common.search")}
          value={query} onChangeText={setQuery} autoFocus autoCorrect={false}
          style={{ color: theme.colors.foreground, padding: 10, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6 }} /> : null}
        {step === "groups" ? (
        <MenuSection title={t("project.moveToGroup")} theme={theme}>
          {groups.filter(group => groupPath(groups, group.id).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map((group) => (
            <MenuRow
              key={group.id}
              label={groupPath(groups, group.id)}
              icon="Layers"
              checked={current === group.id}
              theme={theme}
              onPress={() => onChooseGroup(group.id)}
            />
          ))}
          <MenuRow
            label={t("sidebar.ungrouped")}
            icon="CircleDashed"
            checked={current === null}
            theme={theme}
            onPress={() => onChooseGroup(null)}
          />
        </MenuSection>
        ) : step === "parents" ? (
        <ParentSection
          reference={reference}
          candidates={parentChoices}
          parents={parents}
          theme={theme}
          onChoose={onChooseParent}
          onUnnest={onUnnest}
          query={query}
        />
        ) : (
        <MenuSection title={t("project.actionsSection")} theme={theme}>
          <MenuRow label={t("project.newWorkspaceItem")} icon="Plus" theme={theme} onPress={onNewWorkspace} />
          <MenuRow label={t("project.clone")} icon="CopyPlus" theme={theme} onPress={onClone} />
          <MenuRow label={t("project.moveToGroup")} icon="Layers" theme={theme} forward onPress={() => setStep("groups")} />
          <MenuRow label={t("project.parentSection")} icon="CornerDownRight" theme={theme} forward onPress={() => setStep("parents")} />
          {onOpenSettings ? (
            <MenuRow label={t("project.openSettings")} icon="Settings" theme={theme} onPress={onOpenSettings} />
          ) : null}
          <ExternalMenuItems theme={theme} onClose={onClose} context={{ target: "project",
            hostId: reference.hostId, projectId: reference.id, ...(project?.kind && { projectKind: project.kind }) }} />
          <MenuRow
            label={t("project.decorateItem")}
            icon="Palette"
            theme={theme}
            onPress={() => onDecorate(name)}
          />
          <MenuRow
            label={t("project.copyPath")}
            icon="Copy"
            theme={theme}
            onPress={copyPath}
            disabled={!project}
          />
          <View style={{ borderTopWidth: 1, borderColor: theme.colors.border, marginVertical: 6 }} />
          <MenuRow label={t("project.remove")} icon="Trash2" theme={theme} onPress={onRemove} danger />
        </MenuSection>
        )}
    </EditableMenuModal>
  );
}

export function RemoveProjectDialog({
  reference,
  theme,
  busy,
  onConfirm,
  onClose,
}: {
  reference: ProjectRef;
  theme: Theme;
  busy: boolean;
  /** Receives the keys of the workspaces Paseo will archive with the project. */
  onConfirm: (workspaceKeys: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const name = useProject(reference, (item) => ({ name: item.displayName }))?.name ?? reference.id;
  const kinds = useWorkspaces({
    where: (item) => item.project.key === reference.key && !item.archivingAt,
    groupBy: (item) => item.kind,
  });
  const total = kinds.reduce((sum, group) => sum + group.items.length, 0);
  const worktrees = kinds.find((group) => group.key === "worktree")?.items.length ?? 0;
  return (
    <Modal
      title={t("project.removeTitle", { name })}
      open
      onOpenChange={closeOnDismiss(busy ? () => {} : onClose)}
    >
      <Modal.Content>
        {worktrees > 0 ? (
          <Body theme={theme} tone="warning">
            {t("project.removeWorktreeWarning", { count: worktrees })}
          </Body>
        ) : null}
        <Body theme={theme}>{t("project.removeBody", { count: total })}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
          <DialogButton
            label={busy ? t("project.removing") : t("project.removeConfirm")}
            theme={theme}
            kind="danger"
            onPress={() => onConfirm(kinds.flatMap((group) => group.items.map((item) => item.key)))}
            disabled={busy}
          />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}
