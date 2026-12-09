import { useRpc, useSettings, type SettingsState } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ZodType, output } from "zod";
import { decorationsDocument, groupsDocument } from "../shared/settings";
import { canonicalJson, configSchema, syncCacheDocument, syncDocument, syncEditRpc } from "../shared/sync";
import { getSyncCoordinator } from "./sync-coordinator";

export function useSyncStatus() {
  const coordinator = getSyncCoordinator();
  return useSyncExternalStore(coordinator.subscribe, coordinator.getSnapshot, coordinator.getSnapshot);
}

/** Device settings are shared across this plugin's host installations and persist on iOS. */
export function SyncCache() {
  const settings = useSettings(syncCacheDocument);
  const status = useSyncStatus();
  const loaded = useRef(false);
  const pending = useRef(false);
  const latest = useRef(settings);
  latest.current = settings;
  const flush = useCallback(async () => {
    const current = latest.current;
    if (current.status !== "ready" || pending.current) return;
    const coordinator = getSyncCoordinator();
    if (!loaded.current) {
      loaded.current = true;
      coordinator.ingest(current.values.snapshots);
    }
    const snapshots = [...coordinator.getSnapshot().retained];
    if (canonicalJson(snapshots) === canonicalJson(current.values.snapshots)) return;
    pending.current = true;
    try {
      if (!(await current.save({ snapshots }, current.revision))) await current.reload();
    } finally { pending.current = false; }
  }, []);
  useEffect(() => {
    const tick = () => { void flush().catch(() => {}); };
    tick();
    const timer = setInterval(tick, 2000);
    return () => clearInterval(timer);
  }, [flush]);
  const revision = settings.status === "ready" ? settings.revision : settings.status;
  useEffect(() => { void flush().catch(() => {}); }, [flush, status.retained, revision]);
  return null;
}

/** Keep the existing per-document UI while committing configuration + revision atomically. */
export function useSyncedConfiguration() {
  const unified = useSettings(syncDocument);
  const legacyGroups = useSettings(groupsDocument);
  const legacyDecorations = useSettings(decorationsDocument);
  const edit = useRpc(syncEditRpc);
  const [saveError, setSaveError] = useState<string | null>(null);

  function document<S extends ZodType>(kind: "groups" | "decorations", legacy: SettingsState<S>): SettingsState<S> {
    if (unified.status === "ready" && !unified.values.snapshot) return legacy;
    const actions = {
      saving: unified.saving,
      saveError,
      reload: unified.reload,
      reset: async () => false,
      save: async (values: output<S>, revision: string): Promise<boolean> => {
        try {
          setSaveError(null);
          await edit({ revision, [kind]: values });
          await unified.reload();
          void getSyncCoordinator().refresh();
          return true;
        } catch (problem) {
          setSaveError(problem instanceof Error ? problem.message : String(problem));
          await unified.reload();
          return false;
        }
      },
    };
    if (unified.status !== "ready") return { ...unified, ...actions };
    const snapshot = unified.values.snapshot!;
    return { ...actions, status: "ready", revision: unified.revision, values: snapshot.config[kind] as output<S> };
  }
  const groupsState = document("groups", legacyGroups);
  const decorationsState = document("decorations", legacyDecorations);
  // Both buckets share one revision after initialization. The sidebar must use one queue
  // and send both fields in one edit, especially for removal and decoration cleanup.
  const configState: SettingsState<typeof configSchema> = (() => {
    if (unified.status !== "ready") return { ...unified, save: async () => false };
    if (unified.values.snapshot) return {
      ...unified, saveError, values: unified.values.snapshot.config,
      save: async (config, revision) => {
        try {
          setSaveError(null);
          await edit({ revision, ...config });
          await unified.reload();
          void getSyncCoordinator().refresh();
          return true;
        } catch (problem) {
          setSaveError(problem instanceof Error ? problem.message : String(problem));
          await unified.reload();
          return false;
        }
      },
    };
    if (legacyGroups.status !== "ready") return { ...legacyGroups, save: async () => false };
    if (legacyDecorations.status !== "ready") return { ...legacyDecorations, save: async () => false };
    return {
      ...legacyGroups,
      revision: JSON.stringify([legacyGroups.revision, legacyDecorations.revision]),
      values: { groups: legacyGroups.values, decorations: legacyDecorations.values },
      reload: async () => { await Promise.all([legacyGroups.reload(), legacyDecorations.reload()]); },
      save: async (config, revision) => {
        if (revision !== JSON.stringify([legacyGroups.revision, legacyDecorations.revision])) return false;
        // Legacy documents cannot commit atomically: never clean looks if placement failed.
        if (canonicalJson(config.groups) !== canonicalJson(legacyGroups.values) &&
            !await legacyGroups.save(config.groups, legacyGroups.revision)) return false;
        if (canonicalJson(config.decorations) !== canonicalJson(legacyDecorations.values) &&
            !await legacyDecorations.save(config.decorations, legacyDecorations.revision)) return false;
        return true;
      },
    };
  })();
  return { groupsState, decorationsState, configState };
}
