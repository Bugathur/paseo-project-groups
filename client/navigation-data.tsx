import * as sdk from "@getpaseo/plugin/client";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { NavigationCache, type Entities, type Kind, type Membership } from "./navigation-cache";

const Context = createContext<NavigationCache | null>(null);

function ProjectObserver({ reference, cache }: { reference: sdk.ProjectRef; cache: NavigationCache }) {
  const entity = sdk.useProject(reference);
  useLayoutEffect(() => { if (entity) cache.put("projects", entity); }, [cache, entity]);
  return null;
}
function WorkspaceObserver({ reference, cache }: { reference: sdk.WorkspaceRef; cache: NavigationCache }) {
  const entity = sdk.useWorkspace(reference);
  useLayoutEffect(() => { if (entity) cache.put("workspaces", entity); }, [cache, entity]);
  return null;
}
function AgentObserver({ reference, cache }: { reference: sdk.AgentRef; cache: NavigationCache }) {
  const entity = sdk.useAgent(reference);
  useLayoutEffect(() => { if (entity) cache.put("agents", entity); }, [cache, entity]);
  return null;
}

function HostMembership({ host, membership, cache }: {
  host: sdk.PluginHostSummary; membership: Membership; cache: NavigationCache;
}) {
  useLayoutEffect(() => {
    // Paseo excludes offline hosts from collections without clearing their session.
    // Online collections expose that retained session immediately; directory refreshes
    // publish their completed results to it. Only offline omissions need preserving.
    if (host.status === "online") cache.reconcile(host.serverId, membership);
  }, [cache, host.serverId, host.status, membership.projects, membership.workspaces, membership.agents]);
  return null;
}

export function NavigationData({ cache, children }: { cache: NavigationCache; children: ReactNode }) {
  const hosts = sdk.useHosts();
  const projects = sdk.useProjects();
  const workspaces = sdk.useWorkspaces();
  const agents = sdk.useAgents();
  const hostIds = JSON.stringify(hosts.map(host => host.serverId).sort());
  useLayoutEffect(() => { cache.retainHosts(hosts); }, [cache, hostIds]);
  const membership = { projects, workspaces, agents };
  const configured = new Set(hosts.map(host => host.serverId));
  return <Context.Provider value={cache}>
    {projects.filter(ref => configured.has(ref.hostId)).map(reference => <ProjectObserver key={reference.key} reference={reference} cache={cache} />)}
    {workspaces.filter(ref => configured.has(ref.hostId)).map(reference => <WorkspaceObserver key={reference.key} reference={reference} cache={cache} />)}
    {agents.filter(ref => configured.has(ref.hostId)).map(reference => <AgentObserver key={reference.key} reference={reference} cache={cache} />)}
    {hosts.map(host => <HostMembership key={host.serverId} host={host} membership={membership} cache={cache} />)}
    {children}
  </Context.Provider>;
}

const noSubscribe = () => () => {};
const zero = () => 0;
function useCached<K extends Kind>(kind: K) {
  const cache = useContext(Context);
  const version = useSyncExternalStore(cache?.subscribe ?? noSubscribe, cache?.getVersion ?? zero, cache?.getVersion ?? zero);
  return useMemo(() => cache ? cache.values(kind) : null, [cache, kind, version]);
}

function entityHook<K extends Kind>(kind: K, original: typeof sdk.useProject | typeof sdk.useWorkspace | typeof sdk.useAgent) {
  return function useEntity(reference: { key: string } | string, selector?: (entity: Entities[K]) => unknown, equals?: (left: unknown, right: unknown) => boolean) {
    const items = useCached(kind);
    // Keep the SDK subscription for consumers outside this sidebar as well.
    const live = (original as (ref: unknown, select: unknown, equal: unknown) => unknown)(reference, selector, equals);
    const key = typeof reference === "string" ? reference : reference.key;
    const entity = items?.find(item => item.ref.key === key || (typeof reference === "string" && item.ref.id === key)) ?? null;
    const next = items ? entity && selector ? selector(entity) : entity : live;
    const previous = useRef(next);
    const equal = equals ?? (selector ? shallowEqual : Object.is);
    if (!equal(previous.current, next)) previous.current = next;
    return items ? previous.current : live;
  };
}

function shallowEqual(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.is(
    (left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key],
  ));
}

export const useProject = entityHook("projects", sdk.useProject) as typeof sdk.useProject;
export const useWorkspace = entityHook("workspaces", sdk.useWorkspace) as typeof sdk.useWorkspace;
export const useAgent = entityHook("agents", sdk.useAgent) as typeof sdk.useAgent;

/** SDK-compatible filtering/grouping over full cached snapshots, including offline rows. */
function project<K extends Kind>(snapshots: readonly Entities[K][], query: sdk.Query<Entities[K]>) {
  const items = snapshots.filter(item => (!query.hosts || query.hosts.includes(item.hostId)) && (!query.where || query.where(item)));
  const order = query.orderBy;
  if (typeof order === "function") items.sort(order);
  else if (order !== undefined) {
    const field = typeof order === "object" ? order[0] : order;
    const direction = typeof order === "object" && order[1] === "desc" ? -1 : 1;
    items.sort((a, b) => {
      const left = a[field], right = b[field];
      if (Object.is(left, right)) return 0;
      if (left == null) return 1;
      if (right == null) return -1;
      return (typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right))) * direction;
    });
  }
  if (!query.groupBy) return items.map(item => item.ref);
  const groups = new Map<string, sdk.Group<Entities[K]["ref"]> & { items: Entities[K]["ref"][] }>();
  for (const item of items) {
    const grouping = query.groupBy(item);
    const keys = typeof grouping === "string" || "key" in grouping ? [grouping] : grouping;
    const seen = new Set<string>();
    for (const value of keys) {
      const descriptor = typeof value === "string" ? { key: value } : value;
      if (seen.has(descriptor.key)) continue;
      seen.add(descriptor.key);
      let group = groups.get(descriptor.key);
      if (!group) {
        group = { key: descriptor.key, title: descriptor.title ?? null, color: descriptor.color ?? null, items: [] };
        groups.set(descriptor.key, group);
      }
      group.items.push(item.ref);
    }
  }
  return [...groups.values()];
}

function sameResult(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = Object.keys(a), right = Object.keys(b);
  return left.length === right.length && left.every(key => sameResult((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
function collectionHook<K extends Kind>(kind: K, original: typeof sdk.useProjects | typeof sdk.useWorkspaces | typeof sdk.useAgents) {
  return function useCollection(query: sdk.Query<Entities[K]> = {}) {
    const items = useCached(kind);
    const live = (original as (query: unknown) => unknown)(query);
    const next = items ? project(items, query) : live;
    const previous = useRef(next);
    if (!sameResult(previous.current, next)) previous.current = next;
    return items ? previous.current : live;
  };
}
export const useProjects = collectionHook("projects", sdk.useProjects) as typeof sdk.useProjects;
export const useWorkspaces = collectionHook("workspaces", sdk.useWorkspaces) as typeof sdk.useWorkspaces;
export const useAgents = collectionHook("agents", sdk.useAgents) as typeof sdk.useAgents;
