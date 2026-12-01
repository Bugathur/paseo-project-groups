/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { settingsRpc, type RpcInput } from "@getpaseo/plugin";
import type { PluginServerContext, PluginSettings } from "@getpaseo/plugin/server";
import { decorationsDocument, groupsDocument } from "../shared/settings";
import {
  canonicalJson, isEmptyConfig, nextClock, PLUGIN_VERSION, relation, syncApplyRpc,
  syncChanged, syncDocument, syncEditRpc, syncInitializeRpc, syncReadRpc, syncRestoreRpc,
  type SyncedConfig, type SyncRead, type SyncSnapshot,
} from "../shared/sync";
import { connectLocalDaemon } from "./project-icon";
import type { z } from "zod";

type Stored = z.infer<typeof syncDocument.schema>;
export interface SyncStore {
  serverId(): Promise<string>;
  read(): Promise<{ revision: string; values: Stored }>;
  legacy(): Promise<SyncedConfig>;
  write(revision: string, values: Stored): Promise<boolean>;
}

/** Injectable store keeps CAS and conflict handling testable without a running daemon. */
export function createSyncService(store: SyncStore) {
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work);
    tail = result.catch(() => undefined);
    return result;
  };
  async function read(): Promise<SyncRead> {
    const state = await store.read();
    return {
      protocol: 1, pluginVersion: PLUGIN_VERSION, serverId: await store.serverId(),
      revision: state.revision, snapshot: state.values.snapshot,
      config: state.values.snapshot?.config ?? await store.legacy(),
      backupCount: state.values.backups.length,
    };
  }
  async function commit(revision: string, snapshot: SyncSnapshot): Promise<SyncRead> {
    const state = await store.read();
    if (state.revision !== revision) throw new Error("Configuration changed; refresh before saving.");
    const previous = state.values.snapshot;
    const config = previous?.config ?? await store.legacy();
    const values: Stored = {
      snapshot,
      backups: [{ savedAt: new Date().toISOString(), snapshot: previous, config }, ...state.values.backups].slice(0, 10),
    };
    if (!(await store.write(revision, values))) throw new Error("Configuration changed; refresh before saving.");
    return read();
  }
  async function make(config: SyncedConfig, observed: SyncSnapshot[], dataset?: string): Promise<SyncSnapshot> {
    const origin = await store.serverId();
    return {
      protocol: 1, dataset: dataset ?? randomUUID(), id: randomUUID(),
      clock: nextClock(origin, observed), origin, updatedAt: new Date().toISOString(), config,
    };
  }
  return {
    read: () => serial(read),
    apply: (input: RpcInput<typeof syncApplyRpc>) => serial(async () => {
      const current = await read();
      if (current.revision !== input.revision) throw new Error("Configuration changed; refresh before applying.");
      if (current.snapshot && relation(input.snapshot, current.snapshot) === "equal") return current;
      if (!input.replace) {
        if (current.snapshot) {
          if (relation(input.snapshot, current.snapshot) !== "newer") throw new Error("Sync conflict; no data was replaced.");
        } else if (!isEmptyConfig(current.config)) {
          throw new Error("This server has existing settings. Explicitly join it to synchronization.");
        }
      }
      return commit(input.revision, input.snapshot);
    }),
    edit: (input: RpcInput<typeof syncEditRpc>) => serial(async () => {
      const current = await read();
      if (!current.snapshot) throw new Error("Choose an initial synchronization source first.");
      if (current.revision !== input.revision) throw new Error("Configuration changed; refresh before saving.");
      const config = {
        groups: input.groups ?? current.config.groups,
        decorations: input.decorations ?? current.config.decorations,
      };
      if (canonicalJson(config) === canonicalJson(current.config)) return current;
      return commit(input.revision, await make(config, [current.snapshot], current.snapshot.dataset));
    }),
    initialize: (input: RpcInput<typeof syncInitializeRpc>) => serial(async () => {
      const current = await read();
      const observed = current.snapshot ? [...input.observed, current.snapshot] : input.observed;
      return commit(input.revision, await make(current.config, observed, current.snapshot?.dataset));
    }),
    restore: (input: RpcInput<typeof syncRestoreRpc>) => serial(async () => {
      const state = await store.read();
      const backup = state.values.backups[input.index];
      if (!backup) throw new Error("Backup not found.");
      const current = state.values.snapshot;
      return commit(input.revision, await make(backup.config, current ? [current] : [], current?.dataset));
    }),
  };
}

async function ready<S extends z.ZodType>(settings: PluginSettings<S>) {
  const state = await settings.read();
  if (state.status !== "ready") throw new Error(state.error);
  return state;
}

export function registerSync(
  server: PluginServerContext,
  groups: PluginSettings<typeof groupsDocument.schema>,
  decorations: PluginSettings<typeof decorationsDocument.schema>,
) {
  const settings = server.registerSettings(syncDocument);
  let identity: Promise<string> | null = null;
  const service = createSyncService({
    read: () => ready(settings),
    legacy: async () => ({ groups: (await ready(groups)).values, decorations: (await ready(decorations)).values }),
    serverId: () => identity ??= (async () => {
      const daemon = await connectLocalDaemon("cid_project_groups_sync_id");
      try {
        const id = daemon.getLastServerInfoMessage()?.serverId;
        if (!id) throw new Error("Daemon identity is unavailable");
        return id;
      } finally { await daemon.close(); }
    })().catch((error) => { identity = null; throw error; }),
    write: async (revision, values) => {
      const daemon = await connectLocalDaemon("cid_project_groups_sync_write");
      try {
        const rpc = settingsRpc(syncDocument.id).write;
        const result = rpc.output.parse(await daemon.invokePluginRpc("project-groups", rpc.name, { revision, values }));
        if (result.status === "invalid") throw new Error(result.error);
        return result.status === "saved";
      } finally { await daemon.close(); }
    },
  });
  server.handle(syncReadRpc, service.read);
  server.handle(syncApplyRpc, service.apply);
  server.handle(syncEditRpc, service.edit);
  server.handle(syncInitializeRpc, service.initialize);
  server.handle(syncRestoreRpc, service.restore);
  server.handle(syncChanged, async (_, context) => {
    const notify = async (state: { revision: string }) => {
      if (!context.signal.aborted) await context.push({ revision: state.revision });
    };
    const release = settings.subscribe((state) => notify(state).catch(() => {}));
    try {
      await notify(await ready(settings));
      await new Promise<void>((resolve) => {
        if (context.signal.aborted) resolve();
        else context.signal.addEventListener("abort", () => resolve(), { once: true });
      });
    } finally { await release(); }
  });
}
