export type MenuContext = Readonly<{
  target: "project" | "workspace";
  hostId: string;
  projectId: string;
  projectKind?: string;
  workspaceId?: string;
}>;
type Item = {
  pluginId: string; id: string; hostId: string; target: MenuContext["target"];
  label: string; icon?: string; order?: number;
  when?: (ctx: MenuContext) => boolean;
  run: (ctx: MenuContext) => void | Promise<void>;
};
type Registry = { items: Map<string, Item>; listeners: Set<() => void>; revision: number };
const KEY = Symbol.for("paseo.project-groups.menu.v1");

export function getMenuRegistry(): Registry | null {
  try {
    const scope = globalThis as unknown as Record<symbol, Registry | undefined>;
    const registry = scope[KEY] ??= { items: new Map<string, Item>(), listeners: new Set<() => void>(), revision: 0 };
    // Brand checks also accept collections created in another realm.
    Map.prototype.has.call(registry.items, "");
    Set.prototype.has.call(registry.listeners, null);
    return Number.isSafeInteger(registry.revision) && registry.revision >= 0 ? registry : null;
  } catch { return null; }
}

export function createMenuStore() {
  const registry = getMenuRegistry();
  const owned = new Set<() => void>();
  let disposed = false;
  return {
    registry,
    snapshot: () => registry?.revision ?? 0,
    subscribe(listener: () => void) {
      if (!registry || disposed) return () => {};
      owned.add(listener);
      registry.listeners.add(listener);
      return () => { owned.delete(listener); registry.listeners.delete(listener); };
    },
    dispose() {
      disposed = true;
      for (const listener of owned) registry?.listeners.delete(listener);
      owned.clear();
    },
  };
}

const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
export function menuItems(registry: Registry | null, ctx: MenuContext) {
  const rows = [];
  for (const [key, item] of registry?.items ?? []) {
    try {
      if (!item || typeof item !== "object" || item.hostId !== ctx.hostId || item.target !== ctx.target) continue;
      const { pluginId, id, label, icon, order = 0, when, run } = item;
      if (![pluginId, id, label, item.hostId].every(text) || !Number.isFinite(order) || typeof run !== "function" ||
          (icon !== undefined && typeof icon !== "string") || key !== JSON.stringify([ctx.hostId, ctx.target, pluginId, id])) continue;
      if (when !== undefined && (typeof when !== "function" || when(ctx) !== true)) continue;
      rows.push({ key, item, label, icon, order, run });
    } catch { /* A faulty extension must not break the built-in actions. */ }
  }
  return rows.sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
