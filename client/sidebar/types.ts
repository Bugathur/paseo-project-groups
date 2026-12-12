import { type ProjectRef, type WorkspaceRef } from "@getpaseo/plugin/client";
import { type ProjectGroup } from "../../shared/settings";
import { type DecorateTarget } from "../decor";
import type { Dispatch, SetStateAction } from "react";
import type { useSyncedConfiguration } from "../sync-settings";
import type { SettingsTransform } from "../save";
import type { Placement } from "../model";

export type Dialog =
  | { kind: "group-menu"; group: ProjectGroup }
  | { kind: "project"; reference: ProjectRef; workspace?: WorkspaceRef }
  | { kind: "remove-project"; reference: ProjectRef }
  | { kind: "clone-project"; reference: ProjectRef }
  | { kind: "workspace"; reference: WorkspaceRef }
  | { kind: "delete-group"; group: ProjectGroup }
  | { kind: "decorate"; target: DecorateTarget };
export type DialogSetter = Dispatch<SetStateAction<Dialog | null>>;
type State = ReturnType<typeof useSyncedConfiguration>['configState'];
export type ConfigurationValues = Extract<State, { status: 'ready' }>['values'];
export type SaveConfiguration = (transform: SettingsTransform<ConfigurationValues>) => Promise<boolean>;
export type SavePlacement = (transform: SettingsTransform<Placement>, options?: { quiet?: boolean }) => Promise<boolean>;
