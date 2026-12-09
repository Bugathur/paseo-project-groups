import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { projectIdsRpc, removeProjectRpc, renameProjectRpc } from "../shared/rpc";
import type { DaemonConnection, LocalDaemon } from "./daemon";

export const NOT_ON_THIS_DAEMON =
  "This project is not on the daemon running the plugin. Remove it from the default sidebar view.";

/** Absence is used to prune saved parent links: reject an entire malformed list. */
async function ownProjects(daemon: LocalDaemon): Promise<RpcOutput<typeof projectIdsRpc>> {
  const serverId = daemon.getLastServerInfoMessage()?.serverId;
  const listed = (await daemon.listProjects())?.projects;
  if (typeof serverId !== "string" || !serverId.trim() || !Array.isArray(listed)) throw new Error("Unexpected answer from the Paseo daemon.");
  const projectIds: string[] = [];
  for (const project of listed) {
    const projectId = project?.projectId;
    if (typeof projectId !== "string" || !projectId.trim()) throw new Error("Unexpected answer from the Paseo daemon.");
    projectIds.push(projectId);
  }
  return { serverId, projectIds };
}

export function createProjectActions(connection: DaemonConnection) {
  return {
    projectIds: (): Promise<RpcOutput<typeof projectIdsRpc>> => connection.run((daemon, call) => call(() => ownProjects(daemon))),
    renameProject({ hostId, projectId, customName }: RpcInput<typeof renameProjectRpc>): Promise<RpcOutput<typeof renameProjectRpc>> {
      return connection.run(async (daemon, call) => {
        if (hostId !== daemon.getLastServerInfoMessage()?.serverId) throw new Error("This project does not belong to this Paseo host.");
        const own = await call(() => ownProjects(daemon));
        if (!own.projectIds.includes(projectId)) throw new Error("This project does not belong to this Paseo host.");
        return call(() => daemon.renameProject(projectId, customName));
      });
    },
    // Kept for existing RPC consumers. Sidebar removal uses the host's native client.
    removeProject({ projectId, hostId }: RpcInput<typeof removeProjectRpc>): Promise<RpcOutput<typeof removeProjectRpc>> {
      return connection.run(async (daemon, call) => {
        if (hostId !== daemon.getLastServerInfoMessage()?.serverId) throw new Error(NOT_ON_THIS_DAEMON);
        const own = await call(() => ownProjects(daemon));
        if (!own.projectIds.includes(projectId)) throw new Error(NOT_ON_THIS_DAEMON);
        const result = await call(() => {
          console.log(`[project-groups] removing project ${projectId}`);
          return daemon.removeProject(projectId);
        });
        return { removedWorkspaceIds: [...(result?.removedWorkspaceIds ?? [])] };
      }, { timeoutMs: 60_000 });
    },
  };
}
