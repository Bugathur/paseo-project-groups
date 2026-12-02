import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createProjectActions } from "./server/remove-project";
import { createProjectIconReader } from "./server/project-icon";
import { createWorkspaceActions } from "./server/workspace-actions";
import { labelCatalogRpc, markWorkspaceRpc, projectIconRpc, projectIdsRpc, removeProjectRpc, renameProjectRpc } from "./shared/rpc";
import { decorationsDocument, groupsDocument } from "./shared/settings";
import { registerSync } from "./server/sync";

export default function contribute(server: PluginServerContext) {
  // Host-scoped documents are stored by the daemon, so the server entry registers them.
  const groups = server.registerSettings(groupsDocument);
  const decorations = server.registerSettings(decorationsDocument);
  registerSync(server, groups, decorations);
  const projects = createProjectActions();
  server.handle(removeProjectRpc, projects.removeProject);
  server.handle(projectIdsRpc, projects.projectIds);
  server.handle(renameProjectRpc, projects.renameProject);
  const icons = createProjectIconReader();
  server.handle(projectIconRpc, icons.read);
  const workspaces = createWorkspaceActions();
  server.handle(labelCatalogRpc, workspaces.labels);
  server.handle(markWorkspaceRpc, workspaces.mark);
  return async () => {
    await Promise.all([icons.close(), workspaces.close()]);
  };
}
