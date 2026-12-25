import type { PluginClientContext } from "@getpaseo/plugin/client";
import { activityChanged, type Snapshot } from "../shared/rpc";
import type { NavigationCache } from "./navigation-cache";

// Like sync installations, each host bundle contributes to the selected sidebar.
function registry() {
  const snapshots = new Map<symbol, Snapshot>();
  const caches = new Set<NavigationCache>();
  function update() {
    const hosts = new Map([...snapshots.values()].map(s => [s.serverId, s.agents]));
    for (const cache of caches) cache.setActivity(hosts);
  }
  return { snapshots, caches, update };
}
const key = "__paseo_project_groups_activity_1__";
export function registerActivity(client: PluginClientContext, cache: NavigationCache) {
  const shared = (globalThis as typeof globalThis & { [key]?: ReturnType<typeof registry> })[key] ??= registry();
  shared.caches.add(cache);
  shared.update();
  const token = Symbol();
  let generation = 0;
  let timer: ReturnType<typeof setTimeout>;
  let release: (() => void) | undefined;
  function subscribe() {
    const current = ++generation;
    release?.();
    if (shared.snapshots.delete(token)) shared.update();
    function retry(ms: number) {
      if (current !== generation) return;
      clearTimeout(timer);
      timer = setTimeout(subscribe, ms);
    }
    retry(25000);
    const subscription = client.subscribe(activityChanged, {}, snapshot => {
      if (current !== generation) return;
      retry(25000);
      if (JSON.stringify(shared.snapshots.get(token)) === JSON.stringify(snapshot)) return;
      shared.snapshots.set(token, snapshot);
      shared.update();
    });
    release = subscription;
    subscription.ready.catch(() => retry(6000));
  }
  subscribe();
  return () => {
    generation++;
    clearTimeout(timer);
    release?.();
    shared.caches.delete(cache);
    shared.snapshots.delete(token);
    shared.update();
  };
}
