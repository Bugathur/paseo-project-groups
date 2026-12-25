import { registerActivity } from "./server/agent-activity";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createProjectActions } from "./server/remove-project";
import { createProjectIconReader } from "./server/project-icon";
import { createWorkspaceActions } from "./server/workspace-actions";
import { labelCatalogRpc, markWorkspaceRpc, projectIconRpc, projectIdsRpc, removeProjectRpc, renameProjectRpc } from "./shared/rpc";
import { decorationsDocument, groupsDocument } from "./shared/settings";
import { registerSync } from "./server/sync";
import { createDaemonConnection } from "./server/daemon";
import { createProjectCloner } from "./server/clone-project";
import { cloneProjectRpc } from "./shared/rpc";

export default function contribute(server: PluginServerContext) {
  // Host-scoped documents are stored by the daemon, so the server entry registers them.
  const groups = server.registerSettings(groupsDocument);
  const decorations = server.registerSettings(decorationsDocument);
  const daemon = createDaemonConnection();
  server.handle(cloneProjectRpc, createProjectCloner(daemon));
  registerSync(server, groups, decorations, daemon);
  const projects = createProjectActions(daemon);
  server.handle(removeProjectRpc, projects.removeProject);
  server.handle(projectIdsRpc, projects.projectIds);
  server.handle(renameProjectRpc, projects.renameProject);
  const icons = createProjectIconReader(daemon);
  server.handle(projectIconRpc, icons.read);
  const workspaces = createWorkspaceActions(daemon);
  server.handle(labelCatalogRpc, workspaces.labels);
  server.handle(markWorkspaceRpc, workspaces.mark);
  const stop = registerActivity(server, daemon);
  return () => { stop(); return daemon.close(); };
}
