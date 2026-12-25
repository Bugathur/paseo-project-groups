import { defineRpc, defineSubscription, PLUGIN_SVG_ICON_MAX_BYTES } from "@getpaseo/plugin";
import { z } from "zod";

export const cloneProjectRpc = defineRpc({
  name: "project.clone",
  input: z.object({
    hostId: z.string().min(1), projectId: z.string().min(1), operationId: z.string().min(1).max(200),
    start: z.object({ targetDirectory: z.string().trim().min(1), customName: z.string().trim().min(1) }).optional(),
  }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("running") }),
    z.object({ status: z.literal("error"), error: z.string() }),
    z.object({ status: z.literal("done"), projectId: z.string(), workspaceId: z.string(), rootPath: z.string() }),
  ]),
});

/**
 * Removes a project from Paseo through the plugin's local daemon connection, because the plugin
 * SDK has no project removal call. Paseo archives the project's workspaces; files on disk stay.
 * `hostId` makes the server refuse a project that belongs to another host.
 */
export const removeProjectRpc = defineRpc({
  name: "project.remove",
  input: z.object({ projectId: z.string().min(1), hostId: z.string().refine(id => id.trim().length > 0) }),
  output: z.object({ removedWorkspaceIds: z.array(z.string()) }),
});

/**
 * The daemon's own server id and project ids, read over the local daemon connection. Unlike the
 * client's project list, this answer is never partial: it fails instead.
 */
export const projectIdsRpc = defineRpc({
  name: "project.ids",
  input: z.object({}),
  output: z.object({ serverId: z.string(), projectIds: z.array(z.string()) }),
});

/** Rename Paseo's project display name, never its folder. Null resets its custom name. */
export const renameProjectRpc = defineRpc({
  name: "project.rename",
  input: z.object({ hostId: z.string().min(1), projectId: z.string().min(1), customName: z.string().trim().min(1).nullable() }),
  output: z.object({ customName: z.string().nullable() }),
});

export const MAX_ICON_BYTES = 512 * 1024;
export const MAX_ICON_BASE64_LENGTH = 4 * Math.ceil(MAX_ICON_BYTES / 3);
export const MAX_ICON_URI_LENGTH = "data:image/jpeg;base64,".length + MAX_ICON_BASE64_LENGTH;

/** Paseo's uploaded or discovered icon. SVGs use the host renderer on native clients too. */
export const projectIconSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("image"), uri: z.string().max(MAX_ICON_URI_LENGTH) }),
  z.object({ kind: z.literal("svg"), svg: z.string().max(PLUGIN_SVG_ICON_MAX_BYTES) }),
]);

export type ProjectIcon = z.infer<typeof projectIconSchema>;

export const projectIconRpc = defineRpc({
  name: "project.icon",
  input: z.object({ hostId: z.string().min(1), projectId: z.string().min(1), revision: z.string().nullable().optional() }),
  output: z.object({ icon: projectIconSchema.nullable() }),
});

/**
 * A host's workspace labels with their colors, which the plugin SDK does not expose. `labels` is
 * null when the call reached another host's daemon.
 */
export const labelCatalogRpc = defineRpc({
  name: "labels.list",
  input: z.object({ hostId: z.string().min(1) }),
  output: z.object({ labels: z.array(z.object({ name: z.string(), color: z.string() })).nullable() }),
});

/** Mark as read clears a workspace's attention; mark as unread sets it again. */
export const markWorkspaceRpc = defineRpc({
  name: "workspace.mark",
  input: z.object({ hostId: z.string().min(1), workspaceId: z.string().min(1), read: z.boolean() }),
  output: z.object({ done: z.boolean() }),
});

const snapshot = z.object({
  serverId: z.string(),
  agents: z.array(z.object({ id: z.string(), workspaceId: z.string(), state: z.enum(["needs_input", "running", "waiting", "expired"]) })),
});
export type Snapshot = z.infer<typeof snapshot>;
export const activityChanged = defineSubscription({ name: "activity.changed", input: z.object({}), event: snapshot });
