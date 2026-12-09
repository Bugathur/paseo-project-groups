import { type Anchor } from "./geometry";

export interface MeasurableNode {
  measureLayout?: (
    relativeTo: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void,
  ) => void;
  measureInWindow?: (callback: (x: number, y: number, width: number, height: number) => void) => void;
  getBoundingClientRect?: () => { top: number; height: number; width?: number };
  querySelector?: (selector: string) => { focus?: (options?: { preventScroll?: boolean }) => void } | null;
  focus?: (options?: { preventScroll?: boolean }) => void;
}

export function isRectHidden(rect: { width?: number; height: number } | null | undefined): boolean {
  return !rect || rect.height <= 0 || (typeof rect.width === "number" && rect.width <= 0);
}

export type SyncRect = { top: number; height: number; width?: number };

export function readSyncRect(node: MeasurableNode | null): SyncRect | null {
  try { return node?.getBoundingClientRect?.() ?? null; } catch { return null; }
}

export function anchorFromRects(child: SyncRect | null, host: SyncRect | null): Anchor | null {
  if (!child || !host || isRectHidden(child) || isRectHidden(host)) return null;
  const top = child.top - host.top;
  return { center: top + child.height / 2, top, bottom: top + child.height };
}

export function measureInWindowOf(node: MeasurableNode): Promise<{ y: number; width: number; height: number } | null> {
  if (typeof node.measureInWindow !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      node.measureInWindow!((_x, y, width, height) => resolve({ y, width, height }));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Measure a row anchor relative to the scroll content container. Prefers `measureLayout`, then
 * falls back to `measureInWindow` deltas (native & web) and DOM rects (web) so measurement stays
 * reliable across React Native Paper/Fabric and react-native-web.
 */
export async function measureRelative(node: MeasurableNode, container: MeasurableNode): Promise<Anchor | null> {
  if (typeof node.measureLayout === "function") {
    const layout = await new Promise<Anchor | null>((resolve) => {
      try {
        node.measureLayout!(
          container,
          (_x, y, _width, height) => {
            resolve(height > 0 ? { center: y + height / 2, top: y, bottom: y + height } : null);
          },
          () => resolve(null),
        );
      } catch {
        resolve(null);
      }
    });
    if (layout) return layout;
  }

  if (typeof node.measureInWindow === "function" && typeof container.measureInWindow === "function") {
    const [childRect, hostRect] = await Promise.all([measureInWindowOf(node), measureInWindowOf(container)]);
    if (childRect && hostRect && !isRectHidden(childRect) && !isRectHidden(hostRect)) {
      const top = childRect.y - hostRect.y;
      return { center: top + childRect.height / 2, top, bottom: top + childRect.height };
    }
  }

  if (typeof node.getBoundingClientRect === "function" && typeof container.getBoundingClientRect === "function") {
    return anchorFromRects(readSyncRect(node), readSyncRect(container));
  }

  return null;
}
