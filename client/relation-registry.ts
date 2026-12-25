const KEY = Symbol.for("paseo.project-groups.relations.v1");
export type AgentAddress = { hostId: string; agentId: string };
export type ExternalRelation = {
  id: string; source: AgentAddress; target: AgentAddress; kind?: string; label?: string;
};
type Source = { relations: readonly ExternalRelation[] };
type Registry = { sources: Map<string, Source>; listeners: Set<() => void>; revision: number };

export function registry(): Registry | null {
  try {
    const scope = globalThis as unknown as Record<symbol, Registry | undefined>;
    const r = scope[KEY] ??= { sources: new Map<string, Source>(), listeners: new Set<() => void>(), revision: 0 };
    Map.prototype.has.call(r.sources, "");
    Set.prototype.has.call(r.listeners, null);
    return Number.isSafeInteger(r.revision) && r.revision >= 0 ? r : null;
  } catch { return null; }
}

const valid = (s: unknown) => typeof s === "string" && !!s.trim();
export function normalize(items: readonly ExternalRelation[]) {
  const unique = new Map<string, ExternalRelation>();
  if (Array.isArray(items)) for (const item of items) {
    try {
      const { id, source: a, target: b, kind, label } = item;
      const source = { hostId: a.hostId, agentId: a.agentId };
      const target = { hostId: b.hostId, agentId: b.agentId };
      if (![id, source.hostId, source.agentId, target.hostId, target.agentId].every(valid)) continue;
      unique.set(id, { id, source, target, kind: valid(kind) ? kind : undefined, label: valid(label) ? label : undefined });
    } catch { /* Skip malformed entries. */ }
  }
  return [...unique.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function registerRelationSource({ pluginId, sourceId }: { pluginId: string; sourceId: string }) {
  const r = registry();
  if (!r || !valid(pluginId) || !valid(sourceId)) return { replace(_items: readonly ExternalRelation[]) {}, dispose() {} };
  const key = JSON.stringify([pluginId, sourceId]);
  const entry: Source = { relations: [] };
  const previous = r.sources.get(key);
  r.sources.set(key, entry);
  function notify(store: Registry) {
    store.revision++;
    for (const listener of [...store.listeners]) {
      try { listener(); } catch { /* Isolate subscribers. */ }
    }
  }
  if (previous?.relations?.length) notify(r);
  return {
    replace(items: readonly ExternalRelation[]) {
      if (r.sources.get(key) !== entry) return;
      const next = normalize(items);
      if (JSON.stringify(next) === JSON.stringify(entry.relations) || r.sources.get(key) !== entry) return;
      entry.relations = next;
      notify(r);
    },
    dispose() {
      if (r.sources.get(key) !== entry) return;
      r.sources.delete(key);
      if (entry.relations.length) notify(r);
    },
  };
}
