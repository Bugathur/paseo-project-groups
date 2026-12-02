import type { PluginSidebarViewProps, WorkspaceRef } from "@getpaseo/plugin/client";

/** Narrow DOM contracts: plugin TypeScript intentionally builds without DOM types. */
interface Element {
  getAttribute(name: string): string | null;
  getClientRects(): ArrayLike<unknown>;
  querySelectorAll(selector: string): ArrayLike<Element>;
  click(): void;
}
interface Browser {
  document: { body: Element };
  MutationObserver: new (callback: () => void) => {
    observe(target: Element, options: object): void;
    disconnect(): void;
  };
}

function elements(root: Element, testId: string): Element[] {
  // Compare attributes, not CSS interpolation: host/workspace IDs can contain quotes or slashes.
  return Array.from(root.querySelectorAll("[data-testid]"))
    .filter(element => element.getAttribute("data-testid") === testId);
}

function enabled(element: Element): boolean {
  return element.getAttribute("aria-disabled") !== "true" && element.getAttribute("data-menu-disabled") !== "true";
}

/** Resolve on DOM commit, before a menu's first paint; no sleeps or artificial keybindings. */
function waitFor<T>(browser: Browser, read: () => T | null, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      observer.disconnect();
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    const check = () => {
      try {
        const value = read();
        if (value !== null) { cleanup(); resolve(value); }
      } catch (error) { cleanup(); reject(error); }
    };
    const observer = new browser.MutationObserver(check);
    const timeout = setTimeout(() => { cleanup(); reject(new Error("Paseo's new-agent tab action is unavailable.")); }, 8000);
    signal.addEventListener("abort", abort, { once: true });
    observer.observe(browser.document.body, { childList: true, subtree: true, attributes: true });
    if (signal.aborted) abort(); else check();
  });
}

let pending: AbortController | null = null;

/**
 * SDK 0.17 exposes workspace navigation but not draft-tab actions. Invoke Paseo's real menu
 * controls by their stable test IDs instead of synthesizing a router popstate (which remounts
 * navigation). No React internals, translated labels, fixed shortcut keys or agent RPCs.
 */
export async function openWorkspaceChat(input: {
  reference: WorkspaceRef;
  navigation: PluginSidebarViewProps["navigation"];
  isActive: () => boolean;
  signal: AbortSignal;
}): Promise<void> {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const abort = () => controller.abort();
  input.signal.addEventListener("abort", abort, { once: true });
  if (input.signal.aborted) controller.abort();
  const browser = globalThis as unknown as Browser;
  let trigger: Element | null = null;
  let openedMenu = false;
  try {
    if (controller.signal.aborted) return;
    if (!input.isActive()) input.navigation.openWorkspace(input.reference);
    trigger = await waitFor(browser, () => {
      if (!input.isActive()) return null;
      const deck = elements(browser.document.body,
        `workspace-deck-entry-${input.reference.hostId}:${input.reference.id}`)
        .find(element => element.getClientRects().length > 0);
      if (!deck) return null;
      return elements(deck, "workspace-new-tab-button")
        .find(element => element.getClientRects().length > 0 && enabled(element)) ?? null;
    }, controller.signal);
    if (controller.signal.aborted || !input.isActive()) return;
    const alreadyOpen = trigger.getAttribute("aria-expanded") === "true";
    const oldItems = new Set(elements(browser.document.body, "workspace-new-tab-menu-agent"));
    // Reuse an already-open native new-tab menu; otherwise open the selected workspace's menu.
    if (!alreadyOpen) { trigger.click(); openedMenu = true; }
    const agent = await waitFor(browser, () => {
      if (!input.isActive()) throw new Error("The active workspace changed before opening the chat.");
      // The portal can still be measuring/hidden. Select as soon as it mounts, before painting.
      return elements(browser.document.body, "workspace-new-tab-menu-agent")
        .find(element => enabled(element) && (alreadyOpen || !oldItems.has(element))) ?? null;
    }, controller.signal);
    if (!controller.signal.aborted && input.isActive()) agent.click();
    openedMenu = false;
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (openedMenu && trigger?.getAttribute("aria-expanded") === "true") trigger.click();
    input.signal.removeEventListener("abort", abort);
    if (pending === controller) pending = null;
  }
}
