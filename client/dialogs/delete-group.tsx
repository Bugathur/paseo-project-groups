import { Modal } from "@getpaseo/plugin/client/ui";
import { useT } from "../i18n";
import type { ProjectGroup } from "../../shared/settings";
import { type Theme, closeOnDismiss, Body, Buttons, DialogButton } from "./common";

export function DeleteGroupDialog({
  group,
  count,
  theme,
  onConfirm,
  onClose,
}: {
  group: ProjectGroup;
  count: number;
  theme: Theme;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("group.deleteTitle", { name: group.name })} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        <Body theme={theme}>{t("group.deleteBody", { count })}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} />
          <DialogButton label={t("group.deleteConfirm")} theme={theme} kind="danger" onPress={onConfirm} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}
