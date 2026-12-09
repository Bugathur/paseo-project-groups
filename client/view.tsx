import { useSettings, type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { appearanceDocument } from "../shared/settings";
import { DEFAULT_APPEARANCE, LookContext, lookFrom } from "./look";
import { SyncCache } from "./sync-settings";
import { ChatTitles } from "./chat-title";
import { WorkspaceTooltipProvider } from "./workspace-tooltip";
import { GroupsList } from "./sidebar/groups-list";

export function GroupsView(view: PluginSidebarViewProps) {
  const appearance = useSettings(appearanceDocument);
  const look = useMemo(
    () => lookFrom(appearance.status === "ready" ? appearance.values : DEFAULT_APPEARANCE),
    [appearance],
  );
  return (
    <LookContext.Provider value={look}>
      <SyncCache />
      <WorkspaceTooltipProvider theme={view.theme}>
        <ChatTitles><GroupsList {...view} /></ChatTitles>
      </WorkspaceTooltipProvider>
    </LookContext.Provider>
  );
}
