import type { PluginServerContext } from "@getpaseo/plugin/server";
import { activityChanged, type Snapshot } from "../shared/rpc";
import type { DaemonConnection } from "./daemon";
import { discover, sessionReader, type Activity } from "./opencode-activity";

export interface Agent {
  id: string; workspaceId: string; provider: string; archivedAt?: string; status: string;
  runtimeInfo?: { sessionId?: string }; waitingOn?: number; backgroundWork?: { count: number; runningCount?: number };
  pendingPermissions?: unknown[];
}

export function summarize(agents: Agent[], activity?: Activity): Snapshot["agents"] {
  const result: Snapshot["agents"] = [];
  for (const agent of agents) {
    if (!agent.workspaceId || agent.archivedAt || agent.status === "closed") continue;
    const root = agent.provider === "opencode" && agent.runtimeInfo?.sessionId;
    const count = agent.backgroundWork?.runningCount ?? agent.backgroundWork?.count ?? 0;
    const expired = root ? activity?.expired.get(root) ?? 0 : 0;
    const state = agent.pendingPermissions?.length ? "needs_input"
      : root && activity?.active.has(root) ? "running"
      : (root && activity?.waiting.has(root)) || Math.max(count, agent.waitingOn ?? 0) > expired ? "waiting"
      : expired ? "expired" : null;
    if (state) result.push({ id: agent.id, workspaceId: agent.workspaceId, state });
  }
  return result;
}

export function observe(daemon: DaemonConnection, publish: (snapshot: Snapshot) => void) {
  const lifetime = new AbortController();
  let stream: AbortController | undefined;
  let reader: ReturnType<typeof sessionReader> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scheduledAt = Infinity;
  let reading = false, dirty = false;
  let deferred = false;
  function schedule(delay = 450) {
    if (lifetime.signal.aborted) return;
    if (reading) { dirty = true; return; }
    if (Date.now() + delay >= scheduledAt) return;
    scheduledAt = Date.now() + delay;
    clearTimeout(timer);
    timer = setTimeout(tick, delay);
  }
  function reset() {
    stream?.abort();
    reader = undefined;
  }
  async function connect() {
    const client = await discover();
    if (!client || lifetime.signal.aborted) return;
    reader = sessionReader(client);
    stream = new AbortController();
    const signal = stream.signal;
    void (async () => {
      try {
        for await (const event of client.event.subscribe({ signal })) {
          if (signal.aborted) return;
          if (/^(experimental\.job\.updated|shell\.(created|exited|deleted)|session\.(execution\.|inbox\.|created|deleted)|server\.connected)/.test(event.type)) {
            reader?.invalidate(event);
            schedule();
          }
        }
      } catch { /* Rediscover the service on the next snapshot. */ }
      finally { if (!signal.aborted) { reset(); schedule(2000); } }
    })();
  }
  async function tick() {
    scheduledAt = Infinity;
    reading = true;
    dirty = false;
    try {
      const { serverId, agents } = await daemon.run(async (client, call) => {
        const agents: Agent[] = [];
        let cursor: string | undefined;
        do {
          const page = await call(() => client.fetchAgents({ includeBackground: true, page: { limit: 200, cursor } }));
          for (const { agent } of page.entries) if (!agent.archivedAt && agent.status !== "closed") agents.push(agent);
          cursor = page.pageInfo.nextCursor ?? undefined;
        } while (cursor);
        return { serverId: client.getLastServerInfoMessage()?.serverId, agents };
      });
      if (!serverId || lifetime.signal.aborted) return;
      const roots = new Set(agents.flatMap(a => a.provider === "opencode" && a.runtimeInfo?.sessionId ? [a.runtimeInfo.sessionId] : []));
      let activity: Activity | undefined;
      try {
        if (!roots.size) reset();
        else {
          if (!reader) await connect();
          if (reader && stream) activity = await reader.read(roots, AbortSignal.any([stream.signal, AbortSignal.timeout(8000)]));
        }
      } catch { reset(); }
      // An event may have arrived between active() and shell.list(). Retry once
      // before displaying a mixed snapshot, without starving a busy host.
      if (dirty && !deferred) { deferred = true; return; }
      deferred = false;
      if (!lifetime.signal.aborted) publish({ serverId, agents: summarize(agents, activity) });
    } catch { /* Client leases expire if Paseo remains unavailable. */ }
    finally { reading = false; schedule(dirty ? 450 : 6000); }
  }
  schedule(0);
  return () => { lifetime.abort(); reset(); clearTimeout(timer); };
}

export function registerActivity(server: PluginServerContext, daemon: DaemonConnection) {
  const listeners = new Set<(value: Snapshot) => void>();
  let stop: (() => void) | undefined;
  let latest: { value: Snapshot; at: number } | undefined;
  server.handle(activityChanged, async (_, context) => {
    if (context.signal.aborted) return;
    let sending = false;
    let queued: Snapshot | undefined;
    const send = async (value: Snapshot) => {
      queued = value;
      if (sending) return;
      sending = true;
      try {
        while (queued && !context.signal.aborted) {
          const next = queued;
          queued = undefined;
          await context.push(next);
        }
      } catch { /* The client renews a stalled subscription. */ }
      finally { sending = false; }
    };
    listeners.add(send);
    if (latest && Date.now() - latest.at < 8000) void send(latest.value);
    stop ??= observe(daemon, value => {
      latest = { value, at: Date.now() };
      for (const listener of listeners) listener(value);
    });
    await new Promise<void>(resolve => context.signal.addEventListener("abort", () => resolve(), { once: true }));
    listeners.delete(send);
    if (!listeners.size) { stop?.(); stop = undefined; latest = undefined; }
  });
  return () => { stop?.(); listeners.clear(); };
}
