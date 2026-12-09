import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { AgentRef } from "@getpaseo/plugin/client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useAgent, useAgents } from "./navigation-data";
import { agentRelationships } from "./relationship-model";

const SelectionContext = createContext<ReadonlyMap<string, AgentRef>>(new Map());

function timestamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Shared daemon activity, not the current device's focus or observation history. */
function recentFirst(left: PluginAgentSnapshot, right: PluginAgentSnapshot) {
  const activity = (timestamp(right.lastActivityAt) || timestamp(right.createdAt)) -
    (timestamp(left.lastActivityAt) || timestamp(left.createdAt));
  const created = timestamp(right.createdAt) - timestamp(left.createdAt);
  return activity || created || (left.ref.key < right.ref.key ? -1 : left.ref.key > right.ref.key ? 1 : 0);
}

export function ChatTitles({ children }: { children: ReactNode }) {
  const groups = useAgents({
    where: agent => !agent.background,
    orderBy: recentFirst,
    groupBy: agent => agent.parentAgent
      ? [`w:${agent.workspace.key}`, `a:${agent.parentAgent.key}`]
      : `w:${agent.workspace.key}`,
  });
  const selected = useMemo(() => {
    // Keep the sidebar's visible roots: same-workspace helpers do not name it,
    // while a child doing work in its own workspace remains a valid source.
    const model = agentRelationships(groups);
    return new Map([...model.byWorkspace].map(([key, agents]) => [key, agents[0]]));
  }, [groups]);
  return <SelectionContext.Provider value={selected}>{children}</SelectionContext.Provider>;
}

/** Follow renames even when no chat or a different workspace is focused. */
export function useChatTitle(workspaceKey: string): string | null {
  const reference = useContext(SelectionContext).get(workspaceKey);
  const agent = useAgent(reference ?? "", item => ({ title: item.title, workspace: item.workspace.key }));
  return agent?.workspace === workspaceKey && agent.title?.trim() ? agent.title : null;
}
