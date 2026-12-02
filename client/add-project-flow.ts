interface Element {
  getAttribute(name: string): string | null;
  getClientRects(): ArrayLike<unknown>;
  querySelectorAll(selector: string): ArrayLike<Element>;
  click(): void;
}
export interface AddProjectBrowser {
  document: { body: Element };
  location: { pathname: string; search: string };
  MutationObserver: new (callback: () => void) => {
    observe(target: Element, options: object): void;
    disconnect(): void;
  };
}

export type AddProjectState = {
  id: number;
  groupId: string;
  phase: "opening" | "choosing" | "result" | "error";
  result?: { hostId: string; projectId: string };
  error?: string;
} | null;

function find(browser: AddProjectBrowser, id: string): Element | undefined {
  return Array.from(browser.document.body.querySelectorAll("[data-testid]"))
    .find(element => element.getAttribute("data-testid") === id && element.getClientRects().length > 0);
}

/** Native AddProjectFlow's successful exit is /new?serverId=…&projectId=…. */
export function addedProjectRoute(location: AddProjectBrowser["location"]): { hostId: string; projectId: string } | null {
  if (location.pathname.replace(/\/$/, "") !== "/new") return null;
  const search = new URLSearchParams(location.search);
  const hostId = search.get("serverId")?.trim();
  const projectId = search.get("projectId")?.trim();
  return hostId && projectId ? { hostId, projectId } : null;
}

/**
 * One explicit native flow at a time. Retains the exact result across sidebar unmount/remount;
 * never infers it from a new project in the host's list. The installation disposes observers.
 */
export function createAddProjectFlow(browser: () => AddProjectBrowser) {
  let state: AddProjectState = null;
  let sequence = 0;
  let stop = () => {};
  const listeners = new Set<() => void>();
  const publish = (next: AddProjectState) => { state = next; for (const listener of [...listeners]) listener(); };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state,
    consume(id: number) { if (state?.id === id) { stop(); publish(null); } },
    dispose() { stop(); publish(null); },
    start(groupId: string) {
      if (state) return; // A second click must not retarget an already-open native flow.
      const current: NonNullable<AddProjectState> = { id: ++sequence, groupId, phase: "opening" };
      const host = browser();
      if (find(host, "add-project-flow")) return; // Do not adopt a flow opened elsewhere.
      let seen = false;
      let submitted = false;
      let pressedAdd = false;
      let finished = false;
      let overflow: Element | undefined;
      let openedOverflow = false;
      let closeTimer: ReturnType<typeof setTimeout> | undefined;
      const initialRoute = `${host.location.pathname}${host.location.search}`;
      const clear = () => {
        observer.disconnect();
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        if (openedOverflow && overflow?.getAttribute("aria-expanded") === "true") overflow.click();
      };
      const finish = (next: AddProjectState) => {
        if (finished) return;
        finished = true;
        clear();
        publish(next);
      };
      const success = (): boolean => {
        const result = addedProjectRoute(host.location);
        const changed = `${host.location.pathname}${host.location.search}` !== initialRoute;
        if (!result || (!changed && !submitted)) return false;
        finish({ ...current, phase: "result", result });
        return true;
      };
      const check = () => {
        if (finished) return;
        try {
          const modal = find(host, "add-project-flow");
          if (modal) {
            seen = true;
            clearTimeout(openTimer);
            clearTimeout(closeTimer);
            closeTimer = undefined;
            submitted ||= !!find(host, "add-project-flow-progress");
            if (state?.phase !== "choosing") publish({ ...current, phase: "choosing" });
            return;
          }
          if (seen) {
            if (success()) return;
            // onClose runs before router.push in native AddProjectFlow. Allow its React commit,
            // then discard a cancellation, rather than capturing the next unrelated project.
            closeTimer ??= setTimeout(() => { if (!finished && !success()) finish(null); }, 100);
            return;
          }
          if (pressedAdd) return;
          const add = find(host, "sidebar-add-project");
          if (add && add.getAttribute("aria-disabled") !== "true") {
            pressedAdd = true;
            add.click();
            return;
          }
          if (!overflow) {
            overflow = find(host, "sidebar-footer-overflow");
            if (overflow && overflow.getAttribute("aria-expanded") !== "true") {
              openedOverflow = true;
              overflow.click();
            }
          }
        } catch (error) {
          finish({ ...current, phase: "error", error: error instanceof Error ? error.message : String(error) });
        }
      };
      const observer = new host.MutationObserver(check);
      const openTimer = setTimeout(() => finish({ ...current, phase: "error", error: "Paseo's Add project action is unavailable." }), 8000);
      stop = () => { finished = true; clear(); };
      publish(current);
      observer.observe(host.document.body, { childList: true, subtree: true, attributes: true });
      check();
    },
  };
}

// Module lifetime is the installed plugin's lifetime, not the sidebar component's lifetime.
export const addProjectFlow = createAddProjectFlow(() => globalThis as unknown as AddProjectBrowser);
