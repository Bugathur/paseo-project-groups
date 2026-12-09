import type { ProjectRef } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ProjectGroup } from "../shared/settings";
import { addProjectFlow } from "./add-project-flow";
import { groupAncestors } from "./group-tree";
import { useT } from "./i18n";
import { placeProject, type Parents, type Placement } from "./model";
import type { SettingsTransform } from "./save";

export function useGroupProjectCreation(input: {
  projects: readonly ProjectRef[];
  groups: readonly ProjectGroup[];
  parents: Parents;
  ready: boolean;
  save: (placement: SettingsTransform<Placement>) => Promise<boolean>;
  reveal: (keys: readonly string[]) => void;
}) {
  const state = useSyncExternalStore(addProjectFlow.subscribe, addProjectFlow.getSnapshot, () => null);
  const saving = useRef<number | null>(null);
  const toast = useToast();
  const t = useT();
  useEffect(() => {
    if (!state || saving.current === state.id) return;
    if (state.phase === "error") {
      addProjectFlow.consume(state.id);
      toast.error(t("group.addProjectFailed", { reason: state.error ?? "" }));
      return;
    }
    if (state.phase !== "result" || !state.result || !input.ready) return;
    if (!input.groups.some(group => group.id === state.groupId)) {
      addProjectFlow.consume(state.id); // Deleted groups never get resurrected.
      return;
    }
    const project = input.projects.find(item => item.hostId === state.result!.hostId && item.id === state.result!.projectId);
    if (!project) return; // The exact native result can precede the project snapshot.
    const next = placeProject(input.groups, input.parents, project.key, { kind: "into-group", groupId: state.groupId });
    const reveal = () => input.reveal([
      `g:${state.groupId}`, ...groupAncestors(input.groups, state.groupId).map(id => `g:${id}`),
      `h:${JSON.stringify([state.groupId, project.hostId])}`,
    ]);
    saving.current = state.id;
    if (!next) { reveal(); addProjectFlow.consume(state.id); saving.current = null; return; }
    void input.save(({ groups, parents }) => groups.some(group => group.id === state.groupId)
      ? placeProject(groups, parents, project.key, { kind: "into-group", groupId: state.groupId }) : null,
    ).then(saved => { if (saved) reveal(); }).catch((error: unknown) => {
      toast.error(t("group.addProjectFailed", { reason: error instanceof Error ? error.message : String(error) }));
    }).finally(() => { addProjectFlow.consume(state.id); saving.current = null; });
  }, [state, input, toast, t]);
  return { busy: state !== null, start: addProjectFlow.start };
}
