import { findPackageJSON } from "node:module";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type Session = { id: string; parentID?: string; location: { directory: string }; time: { archived?: number } };
type Shell = { status: string; time: { started: number }; metadata: { sessionID?: string; callID?: string; background?: boolean } };
type Event = { type: string; location?: { directory: string }; data?: { sessionID?: string; info?: Shell } };
type Options = { signal: AbortSignal };
export interface OpenCodeReader {
  session: {
    active(options: Options): Promise<Record<string, unknown>>;
    list(input: { cursor?: string; limit: number }, options: Options): Promise<{ data: Session[]; cursor: { next?: string } }>;
    inbox: { list(input: { sessionID: string }, options: Options): Promise<unknown[]> };
  };
  shell: { list(input: { location: { directory: string } }, options: Options): Promise<{ data: Shell[] }> };
  event: { subscribe(options: Options): AsyncIterable<Event> };
}

// The host's client has import-only exports. Resolve those relative to the CLI, not the checkout.
export async function discover(): Promise<OpenCodeReader | undefined> {
  const file = findPackageJSON("@opencode/client", process.argv[1]);
  if (!file) return;
  const manifest = JSON.parse(await readFile(file, "utf8"));
  const load = (key: string) => import(new URL(manifest.exports[key].import, pathToFileURL(file)).href);
  const [{ Service }, { OpenCode }] = await Promise.all([load("./service"), load(".")]);
  const endpoint = await Service.discover({ version: (version: string) => version.startsWith("2.") });
  if (!endpoint || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(endpoint.url).hostname)) return;
  return OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
}

async function each<T>(items: T[], read: (item: T) => Promise<void>) {
  const queue = items.values();
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (const item of queue) await read(item);
  }));
}

// `background` identifies explicit launches only. Both those and foreground timeouts
// wake the session. Neither carries a service/one-shot flag.
const SHELL_WINDOW = 24 * 60 * 60_000;
export type Activity = { active: Set<string>; waiting: Set<string>; expired: Map<string, number> };
export function sessionReader(client: OpenCodeReader) {
  let index = new Map<string, { parent?: string; directory: string }>();
  let refresh = 0, offset = 0, directoryOffset = 0;
  const pending = new Set<string>();
  const changed = new Set<string>();
  const live = new Set<string>();
  return {
    invalidate(event: Event) {
      const id = event.data?.sessionID ?? event.data?.info?.metadata.sessionID;
      if (id) pending.add(id);
      if (event.location) changed.add(event.location.directory);
      if (event.type === "session.deleted" && id) index.delete(id);
    },
    async read(roots: Set<string>, signal: AbortSignal): Promise<Activity> {
      const options = { signal };
      // A single paged index avoids a children request per historical leaf. Keep only links.
      const full = Date.now() >= refresh;
      const next = full ? new Map<string, { parent?: string; directory: string }>() : index;
      let cursor: string | undefined;
      do {
        const page = await client.session.list({ limit: 100, cursor }, options);
        for (const s of page.data) {
          if (s.time.archived) next.delete(s.id);
          else next.set(s.id, { parent: s.parentID, directory: s.location.directory });
        }
        cursor = page.cursor.next;
      } while (full && cursor);
      index = next;
      if (full) refresh = Date.now() + 300_000;
      const owners = new Map<string, string>();
      const directories = new Set<string>();
      for (const [id, info] of index) {
        let root: string | undefined = id;
        const seen = new Set<string>();
        while (root && !roots.has(root) && !seen.has(root)) {
          seen.add(root);
          root = index.get(root)?.parent;
        }
        if (!root || !roots.has(root)) continue;
        owners.set(id, root);
        directories.add(info.directory);
      }
      const active = new Set<string>(), waiting = new Set<string>(), expired = new Map<string, number>();
      for (const id of Object.keys(await client.session.active(options))) {
        const root = owners.get(id);
        if (root) (id === root ? active : waiting).add(root);
      }
      // A cold location can take seconds to open. Limit cold reads per cycle;
      // always revisit known processes and locations named by events.
      const cold = [...directories];
      for (const id of pending) {
        const directory = index.get(id)?.directory;
        if (directory) changed.add(directory);
      }
      const check = new Set([...live, ...changed].filter(dir => directories.has(dir)));
      changed.clear();
      live.clear();
      for (let i = 0; i < Math.min(cold.length, 5); i++) check.add(cold[(directoryOffset + i) % cold.length]);
      directoryOffset = (directoryOffset + 5) % Math.max(cold.length, 1);
      await each([...check], async directory => {
        const request = { signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) };
        const shells = await client.shell.list({ location: { directory } }, request).catch(() => null);
        for (const shell of shells?.data ?? []) {
          const id = shell.metadata.sessionID;
          const root = id && owners.get(id);
          if (!root || shell.status !== "running" || !shell.metadata.callID) continue;
          live.add(directory);
          if (Date.now() - shell.time.started < SHELL_WINDOW) waiting.add(root);
          else if (root === id) expired.set(root, (expired.get(root) ?? 0) + 1);
        }
      });
      // Recheck signalled inboxes immediately and rotate through quiet sessions for missed events.
      const ids = [...owners.keys()];
      for (let i = 0; i < Math.min(ids.length, 12); i++) pending.add(ids[(offset + i) % ids.length]);
      offset = (offset + 12) % Math.max(ids.length, 1);
      await each([...pending], async sessionID => {
        pending.delete(sessionID);
        const root = owners.get(sessionID);
        if (!root) return;
        const queue = await client.session.inbox.list({ sessionID }, options).catch(() => []);
        if (queue.length) {
          waiting.add(root);
          pending.add(sessionID);
        }
      });
      signal.throwIfAborted();
      return { active, waiting, expired };
    },
  };
}
