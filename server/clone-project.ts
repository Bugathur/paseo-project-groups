import { execFile } from "node:child_process";
import { mkdir, realpath, rm } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { cloneProjectRpc } from "../shared/rpc";
import type { DaemonConnection } from "./daemon";

const exec = promisify(execFile);
function git(args: string[]) {
  return exec("git", args, { timeout: 300_000, maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes" } });
}
type Result = RpcOutput<typeof cloneProjectRpc>;

/** Git runs outside the short-lived RPC; polling never starts a second clone. */
export function createProjectCloner(connection: DaemonConnection) {
  const jobs = new Map<string, { hostId: string; projectId: string; result: Result; finished?: number }>();
  const destinations = new Set<string>();
  return async (input: RpcInput<typeof cloneProjectRpc>, context: PluginHandlerContext): Promise<Result> => {
    for (const [id, job] of jobs) if (job.finished && Date.now() - job.finished > 3_600_000) jobs.delete(id);
    const previous = jobs.get(input.operationId);
    if (previous) {
      if (previous.hostId !== input.hostId || previous.projectId !== input.projectId) throw new Error("Clone operation belongs to another project.");
      return previous.result;
    }
    if (!input.start) throw new Error("Clone operation is unavailable. Reopen the clone dialog.");
    const { targetDirectory, customName } = input.start;
    if (!isAbsolute(targetDirectory)) throw new Error("Choose an absolute destination path on the project host.");
    const target = resolve(targetDirectory);
    const source = await connection.run(async (daemon, call) => {
      if (daemon.getLastServerInfoMessage()?.serverId !== input.hostId) throw new Error("This project does not belong to this Paseo host.");
      const { projects } = await call(() => daemon.listProjects());
      if (!Array.isArray(projects)) throw new Error("Unexpected project list.");
      const project = projects.find(p => p.projectId === input.projectId);
      if (typeof project?.projectRootPath !== "string") throw new Error("Source project is unavailable.");
      return project.projectRootPath as string;
    });
    // Another request for the same operation may have completed the source lookup first.
    const existing = jobs.get(input.operationId);
    if (existing) {
      if (existing.hostId !== input.hostId || existing.projectId !== input.projectId) throw new Error("Clone operation belongs to another project.");
      return existing.result;
    }
    if (destinations.has(target)) throw new Error("This destination is already being cloned.");
    const job: { hostId: string; projectId: string; result: Result; finished?: number } = {
      hostId: input.hostId, projectId: input.projectId, result: { status: "running" },
    };
    jobs.set(input.operationId, job);
    destinations.add(target);
    void (async () => {
      let reserved = false;
      let cloned = false;
      try {
        const { stdout } = await git(["-C", source, "remote", "get-url", "origin"]);
        const remote = stdout.trim();
        if (!remote) throw new Error("The source repository has no origin remote.");
        // Atomic reservation: never overwrite an existing directory, even an empty one.
        await mkdir(target);
        reserved = true;
        await git(["-C", source, "clone", "--", remote, target]);
        cloned = true;
        const rootPath = await realpath(target);
        const projectId = await connection.run(async (daemon, call) => {
          const added = await call(() => daemon.addProject(rootPath));
          if (!added.project || added.error) throw new Error(added.error ?? "Project registration failed.");
          await call(() => daemon.renameProject(added.project!.projectId, customName));
          return added.project.projectId;
        });
        const workspace = await context.paseo.workspaces.create({ source: { kind: "directory", path: rootPath, projectId } });
        job.result = { status: "done", projectId, workspaceId: workspace.id, rootPath };
      } catch (error) {
        if (reserved && !cloned) await rm(target, { recursive: true, force: true }).catch(() => {});
        job.result = { status: "error", error: `${error instanceof Error ? error.message : String(error)}${cloned ? ` Clone remains at ${target}.` : ""}` };
      } finally {
        job.finished = Date.now();
        destinations.delete(target);
      }
    })();
    return job.result;
  };
}
