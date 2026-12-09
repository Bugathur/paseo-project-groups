import type { PluginClientContext, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { ViewActionsContext, type ViewActions } from "./client/look";
import { messages } from "./client/messages";
import { AppearanceSettings } from "./client/settings-screen";
import { GroupsView } from "./client/view";
import { registerSyncInstallation } from "./client/sync-installation";
import { SyncSettings } from "./client/sync-screen";
import { addProjectFlow } from "./client/add-project-flow";
import { registerProjectActions } from "./client/project-actions";
import { NavigationCache } from "./client/navigation-cache";
import { NavigationData } from "./client/navigation-data";

const APPEARANCE_SETTINGS_ID = "appearance";

export default function contribute(client: PluginClientContext) {
  const navigationCache = new NavigationCache();
  const actions: ViewActions = {
    openAppearanceSettings: () => client.openSettings(APPEARANCE_SETTINGS_ID),
  };

  // The sidebar view props carry no client context, so actions arrive through React context.
  function SidebarView(props: PluginSidebarViewProps) {
    return (
      <ViewActionsContext.Provider value={actions}>
        <NavigationData cache={navigationCache}><GroupsView {...props} /></NavigationData>
      </ViewActionsContext.Provider>
    );
  }

  const cleanups = [
    () => navigationCache.clear(),
    () => addProjectFlow.dispose(),
    registerProjectActions(client),
    registerSyncInstallation(client),
    client.addSettingsScreen({
      id: APPEARANCE_SETTINGS_ID,
      title: messages.message("plugin.settingsTitle"),
      icon: "SlidersHorizontal",
      Component: AppearanceSettings,
    }),
    client.addSettingsScreen({
      id: "synchronization",
      title: "Synchronization",
      icon: "RefreshCw",
      Component: SyncSettings,
    }),
    client.addSidebarView({
      id: "project-groups",
      title: messages.message("plugin.viewTitle"),
      description: messages.message("plugin.viewDescription"),
      Component: SidebarView,
    }),
  ];
  return async () => {
    for (const cleanup of cleanups) await cleanup();
  };
}
