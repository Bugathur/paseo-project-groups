import type { PluginAgentSnapshot, PluginProjectSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { PluginHostSummary } from "@getpaseo/plugin/client";
import type { Snapshot } from "../shared/rpc";
import { agentIndicator, mostUrgent, type Indicator } from "./model";

export type Entities = {
  projects: PluginProjectSnapshot;
  workspaces: PluginWorkspaceSnapshot;
  agents: PluginAgentSnapshot;
};
export type Kind = keyof Entities;
export const ENTITY_KINDS: readonly Kind[] = ["projects", "workspaces", "agents"];
export type Membership = Record<Kind, readonly { key: string; hostId: string }[]>;

/** Installation-scoped RAM only. No settings, files or browser storage. */
export class NavigationCache {
  private data: { [K in Kind]: Map<string, Entities[K]> } = {
    projects: new Map(), workspaces: new Map(), agents: new Map(),
  };
  private listeners = new Set<() => void>();
  private version = 0;
  private activity = new Map<string, Snapshot["agents"]>();
  private projected?: { agents: PluginAgentSnapshot[]; workspaces: PluginWorkspaceSnapshot[] };
  setActivity(hosts: Map<string, Snapshot["agents"]>) {
    this.activity = hosts;
    this.changed();
  }
  private project() {
    const states = new Map<string, Snapshot["agents"][number]["state"]>();
    for (const [host, entries] of this.activity) {
      for (const entry of entries) states.set(JSON.stringify([host, entry.workspaceId, entry.id]), entry.state);
    }
    const groups = new Map<string, { statuses: Indicator[]; expired: boolean }>();
    const agents = [...this.data.agents.values()].map(agent => {
      const { hostId, workspaceId, id } = agent;
      const activity = agent.status === "closed" ? undefined : states.get(JSON.stringify([hostId, workspaceId, id]));
      const item = activity ? { ...agent, activity } : agent;
      if (workspaceId && agent.status !== "closed") {
        const key = JSON.stringify([hostId, workspaceId]);
        const group = groups.get(key) ?? { statuses: [] as Indicator[], expired: false };
        group.statuses.push(agentIndicator(item));
        group.expired ||= activity === "expired";
        groups.set(key, group);
      }
      return item;
    });
    const workspaces = [...this.data.workspaces.values()].map(item => {
      const group = groups.get(JSON.stringify([item.hostId, item.id]));
      if (!group || item.archivingAt) return item;
      const base = item.indicator as Indicator;
      const background = group.statuses.includes("waiting") || group.expired;
      const override = (base === "running" && background) || (base === "waiting" && group.expired);
      const effectiveIndicator = mostUrgent(override ? group.statuses : [...group.statuses, base]);
      return effectiveIndicator === base ? item : { ...item, effectiveIndicator, indicatorLabel: null };
    });
    return { agents, workspaces };
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getVersion = () => this.version;
  private changed() {
    this.projected = undefined;
    this.version++;
    for (const listener of this.listeners) listener();
  }
  values<K extends Kind>(kind: K): readonly Entities[K][] {
    if (kind !== "projects") {
      this.projected ??= this.project();
      return this.projected[kind as "agents" | "workspaces"] as Entities[K][];
    }
    return [...this.data[kind].values()];
  }
  put<K extends Kind>(kind: K, value: Entities[K]) {
    if (this.data[kind].get(value.ref.key) === value) return;
    this.data[kind].set(value.ref.key, value);
    this.changed();
  }
  /** Online lists expose the retained session, then the directory's committed updates. */
  reconcile(hostId: string, membership: Membership) {
    let changed = false;
    for (const kind of ENTITY_KINDS) {
      const keys = new Set(membership[kind].filter(ref => ref.hostId === hostId).map(ref => ref.key));
      for (const [key, entity] of this.data[kind]) {
        if (entity.hostId === hostId && !keys.has(key)) {
          this.data[kind].delete(key);
          changed = true;
        }
      }
    }
    if (changed) this.changed();
  }
  retainHosts(hosts: readonly PluginHostSummary[], membership: Membership) {
    const ids = new Set(hosts.map(host => host.serverId));
    // Host summaries and entity collections are separate subscriptions. A live
    // SDK reference is sufficient evidence that its host must not be discarded.
    for (const kind of ENTITY_KINDS) {
      for (const reference of membership[kind]) ids.add(reference.hostId);
    }
    let changed = false;
    for (const kind of ENTITY_KINDS) {
      for (const [key, entity] of this.data[kind]) {
        if (!ids.has(entity.hostId)) {
          this.data[kind].delete(key);
          changed = true;
        }
      }
    }
    if (changed) this.changed();
  }
  clear() {
    for (const kind of ENTITY_KINDS) this.data[kind].clear();
    this.changed();
  }
}
