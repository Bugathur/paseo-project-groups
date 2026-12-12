# Project and workspace menu extensions v1

Client plugins sharing one JavaScript global can add actions to the main project and workspace menus. Either side can load first. `Symbol.for` alone cannot bridge isolated globals, devices or processes. No shared package or server calls are required.

## Example

Copy this TypeScript into your client plugin. Call `install(hostId)` once you know your installation's Paseo server ID. Return its cleanup from your contribution or call it during teardown. Replace the log with your own action. For a workspace action use `target: "workspace"` and read `ctx.workspaceId`.

```ts
const KEY = Symbol.for("paseo.project-groups.menu.v1");
type MenuContext = Readonly<{
  target: "project" | "workspace";
  hostId: string;
  projectId: string;
  projectKind?: string;
  workspaceId?: string;
}>;
type Item = {
  pluginId: string;
  id: string;
  hostId: string;
  target: MenuContext["target"];
  label: string;
  icon?: string;
  order?: number;
  when?: (ctx: MenuContext) => boolean;
  run: (ctx: MenuContext) => void | Promise<void>;
};
type Registry = {
  items: Map<string, Item>;
  listeners: Set<() => void>;
  revision: number;
};

export function register(input: Item): () => void {
  const scope = globalThis as unknown as Record<symbol, Registry | undefined>;
  const registry = scope[KEY] ??= {
    items: new Map<string, Item>(), listeners: new Set<() => void>(), revision: 0,
  };
  if (!(registry.items instanceof Map) || !(registry.listeners instanceof Set) ||
      !Number.isSafeInteger(registry.revision) || registry.revision < 0) return () => {};
  const item = { ...input };
  const key = JSON.stringify([item.hostId, item.target, item.pluginId, item.id]);
  function notify() {
    registry.revision++;
    for (const listener of [...registry.listeners]) {
      try { listener(); } catch { /* Continue notifying the other subscribers. */ }
    }
  }
  registry.items.set(key, item);
  notify();
  return () => {
    if (registry.items.get(key) !== item) return;
    registry.items.delete(key);
    notify();
  };
}

export function install(hostId: string) {
  return register({
    pluginId: "example-repositories", id: "repositories", hostId,
    target: "project", label: "Repositories", icon: "GitFork", order: 10,
    when: ctx => ctx.projectKind === "git",
    run: ctx => { console.log(ctx.hostId, ctx.projectId); },
  });
}
```

## Contract

- Use nonempty IDs and a localized label. Replace an action with a fresh object under the same key; never mutate it in place. Delete only your own current object. Increment `revision` and notify every listener after each change. Never clear the global registry on unload or overwrite an incompatible structure.
- Groups matches `hostId` and `target` before calling `when`. Keep this predicate synchronous and free of side effects. Invalid entries and throwing predicates are skipped. Rows sort by ascending finite `order` (default `0`), then by the serialized key. Unknown Lucide icons fall back to `Puzzle`.
- The frozen context describes the selected row, even if a different workspace is active. `projectKind` is the owning project's kind (`git`, `non_git`, `directory`) when known. Only workspace rows include `workspaceId`. No paths, clients, RPC handles or UI objects are provided.
- Groups checks registration identity and closes the menu before calling `run`. Exceptions and rejected promises show a localized error. Capture your own plugin services in the callback. Unregister on host disconnect or plugin unload.
