import type { ProjectRef } from "@getpaseo/plugin/client";

interface ProjectClient {
  removeProject(projectId: string): Promise<{ removedWorkspaceIds: string[] }>;
}

interface HostRuntime {
  getClient(serverId: string): ProjectClient | null;
}

/**
 * Paseo 0.17.3's standard sidebar uses HostRuntimeStore.getClient(serverId).removeProject(id).
 * Its public PaseoApi does not expose removal yet. Keep this internal runtime adapter here;
 * host-runtime.ts publishes the same store as __paseoHostRuntimeStore on globalThis.
 * Resolve it on every action so reconnects use the current connection. No plugin RPC is involved.
 */
export async function removeProject(
  reference: ProjectRef,
  runtime: HostRuntime | undefined = (globalThis as typeof globalThis & {
    __paseoHostRuntimeStore?: HostRuntime;
  }).__paseoHostRuntimeStore,
): Promise<{ removedWorkspaceIds: string[] }> {
  if (!runtime || typeof runtime.getClient !== "function") {
    throw new Error("Paseo's native project removal is unavailable in this app version.");
  }
  const client = runtime.getClient(reference.hostId);
  if (!client) throw new Error("The project host is disconnected. Reconnect and retry.");
  if (typeof client.removeProject !== "function") {
    throw new Error("Paseo's native project removal is unavailable in this app version.");
  }
  return client.removeProject(reference.id);
}
