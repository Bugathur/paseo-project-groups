import { canonicalJson, isEmptyConfig, relation, type SyncRead, type SyncSnapshot } from "../shared/sync";

export interface SyncEndpoint {
  read(): Promise<SyncRead>;
  apply(input: { revision: string; snapshot: SyncSnapshot; replace: boolean }): Promise<SyncRead>;
  initialize(input: { revision: string; observed: SyncSnapshot[] }): Promise<SyncRead>;
  restore(input: { revision: string; index: number }): Promise<SyncRead>;
}
export interface SyncPeer {
  key: string;
  state: SyncRead | null;
  error: string | null;
}
export interface CoordinatorState {
  peers: readonly SyncPeer[];
  retained: readonly SyncSnapshot[];
  conflict: boolean;
  busy: boolean;
  error: string | null;
}
interface Registration { key: string; endpoint: SyncEndpoint; state: SyncRead | null; error: string | null }

function message(error: unknown) { return error instanceof Error ? error.message : String(error); }

/** Preserve every concurrent branch, including equal clocks with different revision IDs. */
export function maximalSnapshots(snapshots: readonly SyncSnapshot[]): SyncSnapshot[] {
  const result: SyncSnapshot[] = [];
  for (const snapshot of snapshots) {
    if (result.some((item) => ["equal", "newer"].includes(relation(item, snapshot)))) continue;
    for (let i = result.length - 1; i >= 0; i--) {
      if (relation(snapshot, result[i]!) === "newer") result.splice(i, 1);
    }
    result.push(snapshot);
  }
  return result;
}

/** No React dependency: independently evaluated bundles share just this object's interface. */
export function createSyncCoordinator() {
  const registrations = new Set<Registration>();
  const listeners = new Set<() => void>();
  let retained: SyncSnapshot[] = [];
  let sequence = 0;
  let tail: Promise<unknown> = Promise.resolve();
  let refreshing: Promise<void> | null = null;
  let dirty = false;
  let busy = false;
  let error: string | null = null;
  let state: CoordinatorState = { peers: [], retained: [], conflict: false, busy: false, error: null };

  function publish() {
    state = {
      peers: [...registrations].map(({ key, state: value, error: problem }) => ({ key, state: value, error: problem })),
      retained: [...retained], conflict: retained.length > 1, busy, error,
    };
    for (const listener of listeners) {
      try { listener(); } catch { /* A UI listener cannot break delivery to other installations. */ }
    }
  }
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = tail.then(async () => {
      busy = true; error = null; publish();
      try { return await work(); }
      catch (problem) { error = message(problem); throw problem; }
      finally { busy = false; publish(); }
    });
    tail = result.catch(() => undefined);
    return result;
  }
  async function collect() {
    await Promise.all([...registrations].map(async (peer) => {
      try {
        const value = await peer.endpoint.read();
        if (!registrations.has(peer)) return;
        peer.state = value;
        peer.error = null;
      } catch (problem) {
        if (registrations.has(peer)) peer.error = message(problem);
      }
    }));
    retained = maximalSnapshots([
      ...retained,
      ...[...registrations].flatMap((peer) => peer.state?.snapshot ? [peer.state.snapshot] : []),
    ]);
    publish();
  }
  async function deliver(snapshot: SyncSnapshot, replace: boolean, expected: Map<Registration, SyncRead>) {
    // Expected revisions are from one collection. Never re-read and overwrite a concurrent edit.
    for (const [peer, previous] of expected) {
      if (!registrations.has(peer) || peer.error) continue;
      if (previous.snapshot && relation(snapshot, previous.snapshot) === "equal") continue;
      if (!replace && !previous.snapshot && !isEmptyConfig(previous.config)) continue;
      try {
        const value = await peer.endpoint.apply({ revision: previous.revision, snapshot, replace });
        if (registrations.has(peer)) { peer.state = value; peer.error = null; }
      } catch (problem) { if (registrations.has(peer)) peer.error = message(problem); }
    }
    publish();
  }
  const expectedStates = () => new Map([...registrations].flatMap((peer) =>
    peer.state && !peer.error ? [[peer, peer.state] as const] : []));

  function refresh(): Promise<void> {
    dirty = true;
    if (refreshing) return refreshing;
    refreshing = enqueue(async () => {
      // Bound bursts of subscription events. The periodic retry picks up further changes.
      for (let round = 0; dirty && round < 3; round++) {
        dirty = false;
        await collect();
        if (retained.length === 1) await deliver(retained[0]!, false, expectedStates());
      }
    }).catch(() => undefined).finally(() => { refreshing = null; });
    return refreshing;
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    register(endpoint: SyncEndpoint) {
      const peer: Registration = { key: `installation-${++sequence}`, endpoint, state: null, error: null };
      registrations.add(peer); publish(); void refresh();
      return () => { registrations.delete(peer); publish(); };
    },
    refresh,
    ingest(snapshots: readonly SyncSnapshot[]) {
      const merged = maximalSnapshots([...retained, ...snapshots]);
      if (canonicalJson(merged) === canonicalJson(retained)) return;
      retained = merged; publish(); void refresh();
    },
    /** Explicitly use this server's contents on every currently reachable installation. */
    useSource(serverId: string): Promise<void> {
      return enqueue(async () => {
        await collect();
        const expected = expectedStates();
        const source = [...expected.keys()].find((peer) => peer.state?.serverId === serverId);
        if (!source?.state) throw new Error("Source server is unavailable.");
        const selected = await source.endpoint.initialize({ revision: source.state.revision, observed: retained });
        if (!registrations.has(source)) throw new Error("Source installation was reloaded; retry.");
        source.state = selected;
        if (!selected.snapshot) throw new Error("Source returned no snapshot.");
        retained = [selected.snapshot];
        expected.set(source, selected);
        await deliver(selected.snapshot, true, expected);
        // Failed writes may contain a newer branch. Preserve it instead of hiding the conflict.
        await collect();
      });
    },
    restore(serverId: string, index = 0): Promise<void> {
      return enqueue(async () => {
        await collect();
        const peer = [...registrations].find((item) => item.state?.serverId === serverId && !item.error);
        if (!peer?.state) throw new Error("Server is unavailable.");
        const result = await peer.endpoint.restore({ revision: peer.state.revision, index });
        if (!registrations.has(peer)) throw new Error("Installation was reloaded; retry.");
        peer.state = result;
        await collect();
        if (retained.length === 1) await deliver(retained[0]!, false, expectedStates());
      });
    },
  };
}

export type SyncCoordinator = ReturnType<typeof createSyncCoordinator>;
const KEY = "__paseo_project_groups_sync_protocol_1__" as const;
type SharedGlobal = typeof globalThis & { [KEY]?: SyncCoordinator };
export function getSyncCoordinator(): SyncCoordinator {
  return ((globalThis as SharedGlobal)[KEY] ??= createSyncCoordinator());
}
