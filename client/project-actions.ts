import type { PluginClientContext, ProjectRef } from "@getpaseo/plugin/client";
import { projectIdsRpc, removeProjectRpc, renameProjectRpc } from "../shared/rpc";

interface Endpoint {
  identity(): Promise<{ serverId: string }>;
  rename(input: { hostId: string; projectId: string; customName: string | null }): Promise<{ customName: string | null }>;
  remove?(input: { hostId: string; projectId: string }): Promise<{ removedWorkspaceIds: string[] }>;
}

/** Every loaded installation contributes its own RPC adapter, including remote hosts. */
export function createProjectActionRouter(timeoutMs = 10_000) {
  const endpoints = new Set<Endpoint>();
  async function resolve(reference: ProjectRef, action: "rename" | "remove") {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const endpoint = await Promise.race([
        Promise.any([...endpoints].map(async endpoint => {
          if (typeof endpoint[action] !== "function" || (await endpoint.identity()).serverId !== reference.hostId || !endpoints.has(endpoint)) {
            throw new Error("Not the requested project host");
          }
          return endpoint;
        })),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Host lookup timed out")), timeoutMs);
        }),
      ]).catch(() => {
        throw new Error("The project host is unavailable. Load/update Project groups on that host and retry.");
      });
      if (!endpoints.has(endpoint)) throw new Error("The project host disconnected. Retry after reconnecting.");
      return endpoint;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    register(endpoint: Endpoint) { endpoints.add(endpoint); return () => { endpoints.delete(endpoint); }; },
    async rename(reference: ProjectRef, customName: string | null): Promise<{ customName: string | null }> {
      const endpoint = await resolve(reference, "rename");
      return endpoint.rename({ hostId: reference.hostId, projectId: reference.id, customName });
    },
    async remove(reference: ProjectRef): Promise<{ removedWorkspaceIds: string[] }> {
      const endpoint = await resolve(reference, "remove");
      return endpoint.remove!({ hostId: reference.hostId, projectId: reference.id });
    },
  };
}

/** Independently evaluated client bundles share only this interface, just like config sync. */
export function getProjectActionRouter(): ReturnType<typeof createProjectActionRouter> {
  // A v1 router may already exist from an older host bundle and has no remove method.
  const key = Symbol.for("paseo.project-groups.project-actions.v2");
  const shared = globalThis as unknown as Record<symbol, ReturnType<typeof createProjectActionRouter> | undefined>;
  return shared[key] ??= createProjectActionRouter();
}

export function registerProjectActions(client: PluginClientContext): () => void {
  return getProjectActionRouter().register({
    identity: () => client.rpc(projectIdsRpc, {}),
    rename: input => client.rpc(renameProjectRpc, input),
    remove: input => client.rpc(removeProjectRpc, input),
  });
}
