import { type PluginSidebarViewProps, type ProjectRef } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useRef, useState } from "react";
import { Platform } from "react-native";
import { removeProject } from "../remove-project";
import { type Decoration, type DecorationKind, type DecorationsValues, type ProjectGroup } from "../../shared/settings";
import { DecorateDialog, isEmptyDecoration, type Decorations } from "../decor";
import { DeleteGroupDialog, ProjectMenuDialog, RemoveProjectDialog, WorkspaceMenuDialog } from "../dialogs";
import { useT } from "../i18n";
import {
  canNest,
  dropProjects,
  groupOfProject,
  nestProject,
  placeProject,
  projectSettingsPath,
  sectionOf,
  sidebarLayout,
  type Parents,
} from "../model";
import { TextButton } from "../rows";
import { type SettingsTransform } from "../save";
import { groupAncestors, groupPath, moveGroupInto, setHostGrouping } from "../group-tree";
import { navigateTo } from "../navigation";
import type { Dialog, DialogSetter, SaveConfiguration, SavePlacement } from "./types";
import { withoutDecorations } from "./decorations";
import { CloneProjectDialog } from "../dialogs/clone-project-dialog";

interface Props {
  view: PluginSidebarViewProps;
  dialog: Dialog | null;
  setDialog: DialogSetter;
  closeDialog(): void;
  groups: readonly ProjectGroup[];
  parents: Parents;
  layout: ReturnType<typeof sidebarLayout>;
  refsOf(keys: readonly string[]): ProjectRef[];
  decorations: Decorations;
  saveGroups(transform: SettingsTransform<ProjectGroup[]>): Promise<boolean>;
  savePlacement: SavePlacement;
  saveConfiguration: SaveConfiguration;
  saveDecorations(transform: SettingsTransform<DecorationsValues>): Promise<void>;
  order: readonly string[];
  reveal(keys: readonly string[]): void;
  ungroupedKeyOf(key: string): string;
  openProjectWorkspace(reference: ProjectRef): void;
  createGroup(parentId?: string | null): void;
  deleteGroup(id: string, confirmed: boolean): Promise<void>;
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function SidebarDialogs({ view, dialog, setDialog, closeDialog, groups, parents,
  layout, refsOf, decorations, saveGroups, savePlacement, saveConfiguration,
  saveDecorations, order, reveal, ungroupedKeyOf, openProjectWorkspace,
  createGroup, deleteGroup }: Props) {
  const t = useT();
  const toast = useToast();
  const WEB = Platform.OS === 'web';
  const [removing, setRemoving] = useState(false);
  const latest = useRef({ order });
  latest.current = { order };
  /** Updates one decoration against the current configuration. */
  const withDecoration = useCallback(
    (kind: DecorationKind, key: string, decoration: Decoration | null) => saveDecorations(current => {
      const bucket = { ...current[kind] };
      const had = key in bucket;
      if (!decoration || isEmptyDecoration(decoration)) {
        if (!had) return null;
        delete bucket[key];
      } else {
        bucket[key] = decoration;
      }
      return { ...current, [kind]: bucket };
    }),
    [saveDecorations],
  );

  const openProjectSettings = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      navigateTo(projectSettingsPath(reference));
      view.dismiss();
    },
    [view],
  );

  const chooseGroup = useCallback(
    (reference: ProjectRef, groupId: string | null) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => {
        if (!(reference.key in parents) && groupOfProject(groups, reference.key) === groupId) return null;
        if (groupId !== null && !groups.some(group => group.id === groupId)) return null;
        return placeProject(groups, parents, reference.key, groupId === null ? { kind: "ungroup" } : { kind: "into-group", groupId });
      });
      reveal(groupId === null ? [ungroupedKeyOf(reference.key)] : [
        `g:${groupId}`, ...groupAncestors(groups, groupId).map(id => `g:${id}`),
        `h:${JSON.stringify([groupId, reference.hostId])}`,
      ]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  const chooseParent = useCallback(
    (reference: ProjectRef, parentKey: string) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => nestProject(groups, parents, reference.key, parentKey));
      const parentGroup = groupOfProject(groups, parentKey);
      reveal([`p:${parentKey}`, parentGroup === null ? ungroupedKeyOf(parentKey) : `g:${parentGroup}`]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  /** Back to the top level, right after its parent so it stays where the user was looking. */
  const unnest = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      const parent = parents[reference.key];
      if (parent === undefined) return;
      const groupId = groupOfProject(groups, parent);
      void savePlacement(({ groups, parents }) => {
        const parent = parents[reference.key];
        if (parent === undefined) return null;
        const groupId = groupOfProject(groups, parent);
        return placeProject(groups, parents, reference.key,
          groupId === null ? { kind: "ungroup" } : { kind: "project-after", groupId, projectKey: parent });
      });
      reveal([groupId === null ? ungroupedKeyOf(reference.key) : `g:${groupId}`]);
    },
    [groups, parents, reveal, savePlacement, ungroupedKeyOf],
  );

  const confirmRemoveProject = useCallback(
    async (reference: ProjectRef, workspaceKeys: readonly string[]) => {
      setRemoving(true);
      try {
        const result = await removeProject(reference);
        setDialog(null);
        toast.show(
          result.removedWorkspaceIds.length
            ? t("project.removedWithWorkspaces", { count: result.removedWorkspaceIds.length })
            : t("project.removed"),
        );
        // Drop the removed project and its look so no stale key stays behind. Its sub-projects
        // take its place.
        const removedKeys = [...new Set([...workspaceKeys, ...result.removedWorkspaceIds.map(id => JSON.stringify([reference.hostId, id]))])];
        const saved = await saveConfiguration(current => ({
          groups: dropProjects(current.groups.groups, current.groups.parents, [reference.key], latest.current.order) ?? current.groups,
          decorations: withoutDecorations(current.decorations, [
            ["projects", [reference.key]], ["workspaces", removedKeys],
          ]) ?? current.decorations,
        }));
        if (!saved) toast.error(t("toast.groupsSaveFailed"));
      } catch (error) {
        toast.error(t("project.removeFailed", { reason: errorText(error) }));
      } finally {
        setRemoving(false);
      }
    },
    [saveConfiguration, t, toast, withoutDecorations],
  );

  /**
   * Projects `reference` can go under: the other top-level projects of the section it shows in (its
   * parent's section for a sub-project), in sidebar order.
   */
  const parentChoices = (reference: ProjectRef): ProjectRef[] => {
    const parent = parents[reference.key];
    const section = sectionOf(layout, reference.key);
    if (section === undefined) return [];
    const keys = section === null ? layout.ungrouped : (layout.groups.get(section) ?? []);
    return refsOf(keys).filter(
      (item) => item.key === parent || canNest(parents, reference.key, item.key),
    );
  };

  return <>
    {dialog?.kind === "group-menu" ? <Modal title={groupPath(groups, dialog.group.id)} open
      onOpenChange={(open) => { if (!open) closeDialog(); }}>
      <Modal.Content contentContainerStyle={{ padding: 8 }}>
        <TextButton icon="FolderPlus" label={t("group.newChild")} view={view}
          onPress={() => { const id = dialog.group.id; closeDialog(); createGroup(id); }} />
        {groups.find(group => group.id === dialog.group.id)?.groupByHost !== undefined ? (
          <TextButton icon="RotateCcw" label={t("group.hostReset")} view={view} onPress={() => {
            closeDialog();
            void saveGroups(current => setHostGrouping(current, dialog.group.id, undefined));
          }} />
        ) : null}
        {[null, ...groups.map(group => group.id)].map(parentId => {
          const next = moveGroupInto(groups, dialog.group.id, parentId);
          if (!next) return null;
          return <TextButton key={parentId ?? "root"} icon="CornerLeftUp"
            label={parentId ? `${t("group.moveTo")} ${groupPath(groups, parentId)}` : t("group.root")}
            view={view} onPress={() => {
              closeDialog(); void saveGroups(current => moveGroupInto(current, dialog.group.id, parentId));
              if (parentId) reveal([parentId, ...groupAncestors(groups, parentId)].map(id => `g:${id}`));
            }} />;
        })}
      </Modal.Content>
    </Modal> : null}
    {dialog?.kind === "project" ? (
      <ProjectMenuDialog
        reference={dialog.reference}
        onBack={dialog.workspace ? () => setDialog({ kind: "workspace", reference: dialog.workspace! }) : undefined}
        groups={groups}
        parents={parents}
        parentChoices={parentChoices(dialog.reference)}
        theme={view.theme}
        onChooseGroup={(groupId) => chooseGroup(dialog.reference, groupId)}
        onChooseParent={(parentKey) => chooseParent(dialog.reference, parentKey)}
        onUnnest={() => unnest(dialog.reference)}
        onNewWorkspace={() => {
          setDialog(null);
          openProjectWorkspace(dialog.reference);
        }}
        onClone={() => setDialog({ kind: "clone-project", reference: dialog.reference })}
        onOpenSettings={WEB ? () => openProjectSettings(dialog.reference) : undefined}
        onDecorate={(name) =>
          setDialog({ kind: "decorate", target: { kind: "projects", key: dialog.reference.key, name } })
        }
        onRemove={() => setDialog({ kind: "remove-project", reference: dialog.reference })}
        onClose={closeDialog}
      />
    ) : null}
    {dialog?.kind === "clone-project" ? <CloneProjectDialog key={dialog.reference.key}
      reference={dialog.reference} view={view} onClose={closeDialog}
      onCreated={async (projectId, workspaceId) => {
        const key = JSON.stringify([dialog.reference.hostId, projectId]);
        const saved = await savePlacement(current => {
          const parent = current.parents[dialog.reference.key];
          const groupId = groupOfProject(current.groups, parent ?? dialog.reference.key);
          const placed = placeProject(current.groups, current.parents, key, groupId === null
            ? { kind: "ungroup" } : { kind: "project-after", groupId, projectKey: parent ?? dialog.reference.key });
          return parent && placed ? nestProject(placed.groups, placed.parents, key, parent) ?? placed : placed;
        });
        if (!saved) toast.error(t("toast.groupsSaveFailed"));
        const parent = parents[dialog.reference.key];
        const groupId = groupOfProject(groups, parent ?? dialog.reference.key);
        reveal([`p:${key}`, ...(parent ? [`p:${parent}`] : []), ...(groupId === null
          ? [ungroupedKeyOf(key)] : [`g:${groupId}`, ...groupAncestors(groups, groupId).map(id => `g:${id}`),
            `h:${JSON.stringify([groupId, dialog.reference.hostId])}`])]);
        view.navigation.openWorkspace({ kind: "workspace", hostId: dialog.reference.hostId, id: workspaceId,
          key: JSON.stringify([dialog.reference.hostId, workspaceId]) });
      }} /> : null}
    {dialog?.kind === "remove-project" ? (
      <RemoveProjectDialog
        reference={dialog.reference}
        theme={view.theme}
        busy={removing}
        onConfirm={(workspaceKeys) => void confirmRemoveProject(dialog.reference, workspaceKeys)}
        onClose={closeDialog}
      />
    ) : null}
    {dialog?.kind === "workspace" ? (
      <WorkspaceMenuDialog
        reference={dialog.reference}
        onOpenProject={(reference) => setDialog({ kind: "project", reference, workspace: dialog.reference })}
        theme={view.theme}
        onDecorate={(name) =>
          setDialog({ kind: "decorate", target: { kind: "workspaces", key: dialog.reference.key, name } })
        }
        onArchived={() => {
          void saveDecorations(current => withoutDecorations(current, [["workspaces", [dialog.reference.key]]]));
        }}
        onClose={closeDialog}
      />
    ) : null}
    {dialog?.kind === "decorate" ? (
      <DecorateDialog
        target={dialog.target}
        initial={decorations.get(dialog.target.kind, dialog.target.key)}
        theme={view.theme}
        onSave={(decoration) => {
          const target = dialog.target;
          setDialog(null);
          void withDecoration(target.kind, target.key, decoration);
        }}
        onClose={closeDialog}
      />
    ) : null}
    {dialog?.kind === "delete-group" ? (
      <DeleteGroupDialog
        group={dialog.group}
        count={dialog.group.projects.length}
        theme={view.theme}
        onConfirm={() => {
          const id = dialog.group.id;
          setDialog(null);
          void deleteGroup(id, true);
        }}
        onClose={closeDialog}
      />
    ) : null}
  </>;
}
