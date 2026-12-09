import type { SettingsState } from "@getpaseo/plugin/client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { output, ZodType } from "zod";

const WAIT_STEP_MS = 25;
const WAIT_LIMIT_MS = 1500;

/** JSON with sorted keys, so two equal documents compare equal whatever their key order. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export type SettingsTransform<Values> = (current: Values) => Values | null;

export interface SettingsSaver<Values> {
  /** False on save failure or when a snapshot would overwrite an unrelated revision. */
  save(change: Values | SettingsTransform<Values>): Promise<boolean>;
  /** True while a save is queued or running. */
  busy(): boolean;
}

/**
 * Saves one settings document one write at a time.
 *
 * Snapshots are tied to their enqueue-time revision (or a locally written descendant).
 * Pure transforms can be reapplied to a newer document after a revision conflict. Keep all
 * fields sharing a revision in one queue so independent buckets cannot overwrite each other.
 *
 * `read` returns the document as last rendered.
 */
export function createSettingsSaver<Schema extends ZodType>(
  read: () => SettingsState<Schema>,
  subscribeToRender?: (listener: () => void) => () => void,
): SettingsSaver<output<Schema>> {
  let queue: Promise<unknown> = Promise.resolve();
  let running = 0;
  let localRevision: string | null = null;
  const localBases = new Set<string>();
  let awaitingRender: { from: string; values: string } | null = null;

  const readReady = () => {
    const current = read();
    if (current.status !== "ready") return null;
    if (awaitingRender && current.revision !== awaitingRender.from) {
      if (localRevision !== awaitingRender.from) localBases.clear();
      if (stableJson(current.values) === awaitingRender.values) {
        localBases.add(awaitingRender.from);
        localRevision = current.revision;
      } else {
        localBases.clear();
        localRevision = null;
      }
      awaitingRender = null;
    } else if (!awaitingRender && current.revision !== localRevision) {
      localBases.clear();
      localRevision = null;
    }
    return current;
  };

  const waitForNewer = async (revision: string) => {
    const readNewer = () => {
      const current = readReady();
      return current && current.revision !== revision ? current : null;
    };
    const newer = readNewer();
    if (newer) return newer;
    if (subscribeToRender) {
      return new Promise<ReturnType<typeof readNewer>>((resolve) => {
        const unsubscribe = subscribeToRender(() => {
          const current = readNewer();
          if (!current) return;
          clearTimeout(timer);
          unsubscribe();
          resolve(current);
        });
        const timer = setTimeout(() => { unsubscribe(); resolve(readNewer()); }, WAIT_LIMIT_MS);
      });
    }
    for (let waited = 0; waited <= WAIT_LIMIT_MS; waited += WAIT_STEP_MS) {
      const current = readNewer();
      if (current) return current;
      await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
    }
    return null;
  };

  type Values = output<Schema>;
  const write = async (change: Values | SettingsTransform<Values>, baseRevision: string): Promise<boolean> => {
    const transform = typeof change === "function" ? change as SettingsTransform<Values> : null;
    let current = readReady();
    if (transform && current && awaitingRender?.from === current.revision) current = await waitForNewer(current.revision);
    for (let attempt = 0; current && attempt < 2; attempt++) {
      const revision = current.revision;
      if (!transform && revision !== baseRevision && !(revision === localRevision && localBases.has(baseRevision))) return false;
      const values = transform ? transform(current.values) : change as Values;
      if (values === null) return true;
      const json = stableJson(values);
      if (json === stableJson(current.values)) return true;
      if (await current.save(values, revision)) {
        awaitingRender = { from: revision, values: json };
        if (transform) await waitForNewer(revision);
        else readReady();
        return true;
      }
      if (attempt === 0) current = await waitForNewer(revision);
    }
    return false;
  };

  return {
    save(change) {
      const base = readReady();
      if (!base) return Promise.resolve(false);
      running += 1;
      const result = queue
        .then(() => write(change, base.revision))
        .finally(() => {
          running -= 1;
          if (running === 0) localBases.clear();
        });
      queue = result.catch(() => undefined);
      return result;
    },
    busy: () => running > 0,
  };
}

function useSettingsQueue<Schema extends ZodType>(state: SettingsState<Schema>) {
  const latest = useRef(state);
  latest.current = state;
  const listeners = useMemo(() => new Set<() => void>(), []);
  useLayoutEffect(() => { for (const listener of listeners) listener(); }, [listeners, state]);
  const saver = useMemo(() => createSettingsSaver(() => latest.current, listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }), [listeners]);
  return { latest, saver };
}

/** `createSettingsSaver` for a document read with `useSettings`. */
export function useSettingsSaver<Schema extends ZodType>(state: SettingsState<Schema>): SettingsSaver<output<Schema>> {
  return useSettingsQueue(state).saver;
}

/** One optimistic queue for all fields sharing a revision. Transforms must be pure. */
export function useOptimisticSettings<Schema extends ZodType>(state: SettingsState<Schema>) {
  const { latest, saver } = useSettingsQueue(state);
  const [draft, setDraft] = useState<output<Schema> | null>(null);
  const save = useCallback(async (transform: SettingsTransform<output<Schema>>) => {
    const current = latest.current;
    if (current.status !== "ready") return false;
    setDraft(pending => transform(pending ?? current.values) ?? pending);
    try { return await saver.save(transform); }
    finally { if (!saver.busy()) setDraft(null); }
  }, [latest, saver]);
  return { values: draft ?? (state.status === "ready" ? state.values : null), save };
}
