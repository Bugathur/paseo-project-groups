# External chat relations v1

Copy this entire block into a client TypeScript module. Both sides use the same `globalThis[Symbol.for("paseo.project-groups.relations.v1")]`. No imports, RPC, shared package, or open sidebar required.

```ts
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
```

## Installation and updates

```ts
import { registerRelationSource, type ExternalRelation } from "./relation-registry";

// Once per installation, after obtaining the Paseo server ID.
export function install() {
  const publisher = registerRelationSource({ pluginId: "example-links", sourceId: "host-a" });
  const first: ExternalRelation = {
    id: "step-1", source: { hostId: "host-a", agentId: "agent-1" },
    target: { hostId: "host-b", agentId: "agent-2" },
    kind: "continuation", label: "Continue implementation",
  };
  publisher.replace([first]);
  return {
    update(next: ExternalRelation[]) { publisher.replace(next); }, // entire current set
    clear() { publisher.replace([]); }, // keep registration
    dispose() { publisher.dispose(); }, // call on plugin teardown
  };
}
```

Call `install()` once, retain the result, call `update` after changes and `clear` on reset. Stop your own observers and call `dispose()` when unloading. Publish from the client that displays Project Groups. Supply Paseo server IDs (`ref.hostId`) and chat IDs (`ref.id`), never display names or workspace keys.

## Protocol and lifecycle

- The registry shape above is complete. `sources` keys are `JSON.stringify([pluginId, sourceId])`. Use your stable plugin ID and a stable feed identifier. A feed may span any servers. All IDs are nonblank, case-sensitive strings. Relation IDs are stable within a feed. Last valid duplicate ID wins. Optional `kind` is opaque; `label` is plain tooltip text.
- Registering replaces the previous entry with a fresh empty object. Publish immediately to avoid a gap. Entry identity is the ownership token: stale writes and cleanup are ignored. Replace swaps the whole copied array before notification. Invalid entries are skipped; order and identical replays do not trigger updates. Do not mutate registry data directly.
- Each effective change increments `revision` once and synchronously calls a snapshot of `listeners`. Publishers may load first. Consumer teardown removes only its subscriptions; remount reads existing entries. Publishers must dispose obsolete source IDs. A full client restart clears all entries; republish from your own data. No persistence or group sync.
- Compatible v1 extensions must preserve these types, ownership and notification rules and tolerate missing optional fields. Use a new versioned symbol for incompatible changes. Never overwrite another version or an invalid registry.

## Display and limits

Only plugins sharing a JavaScript global can communicate. Isolated globals, processes, devices and server plugins cannot exchange links this way. Cross-host links refer to hosts available in the same client. This is a cooperative interface for trusted plugins, without authentication or sandboxing.

In project view enable **Relationship lines** and **External relationship lines**. Dashed links use visible workspace rows, including for hidden tabs. Offline, missing, background or unavailable agents and folded rows have no visible connecting line. Links resolve again as data returns. No per-chat fetches. Same-workspace edges are omitted. One line per unordered workspace pair, native first, otherwise first encountered direction and label. Hover highlights immediate neighbors; row hints show up to three labels (160 characters total). Dense graphs share the existing three lanes and may overlap. Native counts, navigation and By relation remain independent.
