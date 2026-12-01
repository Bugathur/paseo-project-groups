import { defineRpc, defineSettings, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { decorationsDocument, groupsDocument } from "./settings";

export const SYNC_PROTOCOL = 1;
export const PLUGIN_VERSION = "1.6.0";
export const configSchema = z.object({
  groups: groupsDocument.schema,
  decorations: decorationsDocument.schema,
});
export type SyncedConfig = z.infer<typeof configSchema>;

export const snapshotSchema = z.object({
  protocol: z.literal(1),
  dataset: z.string().min(1),
  id: z.string().min(1),
  clock: z.record(z.string(), z.number().int().nonnegative().safe()),
  origin: z.string().min(1),
  updatedAt: z.string(),
  config: configSchema,
});
export type SyncSnapshot = z.infer<typeof snapshotSchema>;

/** One atomic document: configuration, causal revision and recovery copies commit together. */
export const syncDocument = defineSettings({
  id: "sync",
  scope: "host",
  version: 1,
  schema: z.object({
    snapshot: snapshotSchema.nullable().default(null),
    backups: z.array(z.object({
      savedAt: z.string(),
      snapshot: snapshotSchema.nullable(),
      config: configSchema,
    })).default([]),
  }),
});

export const syncCacheDocument = defineSettings({
  id: "sync-cache",
  scope: "device",
  version: 1,
  schema: z.object({ snapshots: z.array(snapshotSchema).default([]) }),
});

export const syncReadSchema = z.object({
  protocol: z.literal(1),
  pluginVersion: z.string(),
  serverId: z.string(),
  revision: z.string(),
  snapshot: snapshotSchema.nullable(),
  config: configSchema,
  backupCount: z.number().int().nonnegative(),
});
export type SyncRead = z.infer<typeof syncReadSchema>;
export const syncReadRpc = defineRpc({ name: "sync.read", input: z.object({}), output: syncReadSchema });
export const syncApplyRpc = defineRpc({
  name: "sync.apply",
  input: z.object({
    revision: z.string(),
    snapshot: snapshotSchema,
    /** Only an explicit user action may replace an independent configuration. */
    replace: z.boolean().default(false),
  }),
  output: syncReadSchema,
});
export const syncEditRpc = defineRpc({
  name: "sync.edit",
  input: z.object({
    revision: z.string(),
    groups: groupsDocument.schema.optional(),
    decorations: decorationsDocument.schema.optional(),
  }),
  output: syncReadSchema,
});
export const syncInitializeRpc = defineRpc({
  name: "sync.initialize",
  input: z.object({ revision: z.string(), observed: z.array(snapshotSchema).default([]) }),
  output: syncReadSchema,
});
export const syncRestoreRpc = defineRpc({
  name: "sync.restore",
  input: z.object({ revision: z.string(), index: z.number().int().nonnegative() }),
  output: syncReadSchema,
});
export const syncChanged = defineSubscription({
  name: "sync.changed", input: z.object({}), event: z.object({ revision: z.string() }),
});

/** Equal IDs must also have equal contents: fail closed on corrupt/inconsistent replicas. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function relation(a: SyncSnapshot, b: SyncSnapshot): "equal" | "newer" | "older" | "conflict" {
  if (a.dataset !== b.dataset) return "conflict";
  if (a.id === b.id) return canonicalJson(a) === canonicalJson(b) ? "equal" : "conflict";
  let greater = false;
  let less = false;
  for (const key of new Set([...Object.keys(a.clock), ...Object.keys(b.clock)])) {
    greater ||= (a.clock[key] ?? 0) > (b.clock[key] ?? 0);
    less ||= (a.clock[key] ?? 0) < (b.clock[key] ?? 0);
  }
  return greater && !less ? "newer" : less && !greater ? "older" : "conflict";
}

export function nextClock(serverId: string, snapshots: readonly SyncSnapshot[]): Record<string, number> {
  const clock: Record<string, number> = Object.create(null);
  for (const snapshot of snapshots) {
    for (const [key, count] of Object.entries(snapshot.clock)) clock[key] = Math.max(clock[key] ?? 0, count);
  }
  clock[serverId] = (clock[serverId] ?? 0) + 1;
  if (!Number.isSafeInteger(clock[serverId])) throw new Error("Sync revision counter exhausted");
  return clock;
}

export function isEmptyConfig(config: SyncedConfig): boolean {
  return config.groups.groups.length === 0 && Object.keys(config.groups.parents).length === 0 &&
    Object.values(config.decorations).every((items) => Object.keys(items).length === 0);
}
