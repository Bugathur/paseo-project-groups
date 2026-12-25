import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { normalize, registry, type ExternalRelation } from "./relation-registry";
import type { AgentRelationships } from "./relationship-model";

export function createRelationStore() {
  const r = registry();
  const owned = new Set<() => void>();
  let disposed = false;
  return {
    snapshot: () => r?.revision ?? 0,
    subscribe(listener: () => void) {
      if (!r || disposed) return () => {};
      owned.add(listener);
      r.listeners.add(listener);
      return () => { owned.delete(listener); r.listeners.delete(listener); };
    },
    read() {
      const edges: ExternalRelation[] = [];
      for (const source of r?.sources.values() ?? []) {
        try {
          for (const edge of normalize(source.relations)) edges.push(edge);
        } catch { /* Ignore a broken publisher. */ }
      }
      return edges;
    },
    dispose() {
      disposed = true;
      for (const listener of owned) r?.listeners.delete(listener);
      owned.clear();
    },
  };
}
export const RelationStoreContext = createContext<ReturnType<typeof createRelationStore> | null>(null);
const noop = () => () => {};
const zero = () => 0;
export function useExternalRelations(enabled: boolean) {
  const context = useContext(RelationStoreContext);
  const store = enabled ? context : null;
  const revision = useSyncExternalStore(store?.subscribe ?? noop, store?.snapshot ?? zero, zero);
  return useMemo(() => store?.read() ?? [], [store, revision]);
}

export type ExternalRow = { key: string; neighbors: Set<string>; labels: Set<string> };
export function externalRails(
  model: AgentRelationships,
  groups: readonly { key: string; items: readonly { hostId: string; id: string }[] }[],
  edges: readonly ExternalRelation[],
  online: ReadonlySet<string>,
) {
  const rows = new Map<string, ExternalRow>();
  const byKey = new Map<string, string>();
  const outgoing = new Map<ExternalRow, ExternalRow[]>();
  if (edges.length) {
    const address = new Map<string, string>();
    for (const group of groups) if (group.key.startsWith("w:")) {
      for (const agent of group.items) if (online.has(agent.hostId)) address.set(JSON.stringify([agent.hostId, agent.id]), group.key.slice(2));
    }
    const row = (workspace: string) => {
      let value = rows.get(workspace);
      if (!value) {
        value = { key: `external:${workspace}`, neighbors: new Set(), labels: new Set() };
        rows.set(workspace, value);
        byKey.set(value.key, workspace);
      }
      return value;
    };
    const pair = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
    const seen = new Set<string>();
    for (const [child, parent] of model.parents) {
      const a = model.workspaces.get(child), b = model.workspaces.get(parent.key);
      if (a && b) seen.add(pair(a, b));
    }
    for (const { source, target, label } of edges) {
      const a = address.get(JSON.stringify([source.hostId, source.agentId]));
      const b = address.get(JSON.stringify([target.hostId, target.agentId]));
      if (!a || !b || a === b || seen.has(pair(a, b))) continue;
      seen.add(pair(a, b));
      const from = row(a), to = row(b);
      from.neighbors.add(b);
      to.neighbors.add(a);
      if (label) { from.labels.add(label); to.labels.add(label); }
      const children = outgoing.get(from) ?? [];
      children.push(to);
      outgoing.set(from, children);
    }
  }
  return { rows, byKey, families: Array.from(outgoing, ([parent, children]) => ({ parent, children })) };
}
