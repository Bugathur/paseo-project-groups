import type { PluginClientContext, ProjectRef } from "@getpaseo/plugin/client";
import { projectIdsRpc, renameProjectRpc } from "../shared/rpc";

interface Endpoint {
  identity(): Promise<{ serverId: string }>;
  rename(input: { hostId: string; projectId: string; customName: string | null }): Promise<{ customName: string | null }>;
}

/** Every loaded installation contributes its own RPC adapter, including remote hosts. */
export function createProjectActionRouter(timeoutMs = 10_000) {
  const endpoints = new Set<Endpoint>();
  async function resolve(reference: ProjectRef) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const endpoint = await Promise.race([
        Promise.any([...endpoints].map(async endpoint => {
          if ((await endpoint.identity()).serverId !== reference.hostId || !endpoints.has(endpoint)) {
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
      const endpoint = await resolve(reference);
      return endpoint.rename({ hostId: reference.hostId, projectId: reference.id, customName });
    },
  };
}

/** Independently evaluated client bundles share only this interface, just like config sync. */
export function getProjectActionRouter(): ReturnType<typeof createProjectActionRouter> {
  // Retain the namespace used by installations with bounded host lookup.
  const key = Symbol.for("paseo.project-groups.project-actions.v2");
  const shared = globalThis as unknown as Record<symbol, ReturnType<typeof createProjectActionRouter> | undefined>;
  return shared[key] ??= createProjectActionRouter();
}

export function registerProjectActions(client: PluginClientContext): () => void {
  return getProjectActionRouter().register({
    identity: () => client.rpc(projectIdsRpc, {}),
    rename: input => client.rpc(renameProjectRpc, input),
  });
}
