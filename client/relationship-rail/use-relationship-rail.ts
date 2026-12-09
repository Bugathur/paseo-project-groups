import type { AgentRef } from "@getpaseo/plugin/client";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Platform, View, type ScrollView } from "react-native";
import type { RelationshipFamily } from "../relationship-model";
import {
  type MeasurableNode,
  readSyncRect,
  isRectHidden,
  anchorFromRects,
  measureRelative,
  measureInWindowOf,
} from "./measurement";
import { type Anchor, EMPTY_LAYOUT, type RailLayout, sameLayout, buildRailLayout, LANE_STEP } from "./geometry";

const SCROLL_MARGIN = 8;

const laneCountCache = new Map<string, number>();

export function clearLaneCountCache() { laneCountCache.clear(); }

function rememberLaneCount(key: string, count: number) {
  laneCountCache.delete(key);
  laneCountCache.set(key, count);
  if (laneCountCache.size > 32) laneCountCache.delete(laneCountCache.keys().next().value!);
}

type FrameHandle = { kind: "raf"; id: number } | { kind: "timer"; id: ReturnType<typeof setTimeout> };

function scheduleFrame(callback: () => void): FrameHandle {
  if (typeof requestAnimationFrame === "function") {
    return { kind: "raf", id: requestAnimationFrame(callback) };
  }
  return { kind: "timer", id: setTimeout(callback, 0) };
}

function cancelFrame(handle: FrameHandle) {
  if (handle.kind === "raf" && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(handle.id);
  } else if (handle.kind === "timer") {
    clearTimeout(handle.id);
  }
}

function focusAnchorOnWeb(node: MeasurableNode) {
  if (Platform.OS !== "web") return;
  const focusable = node.querySelector?.("[data-pg-nav]") ?? node;
  focusable.focus?.({ preventScroll: true });
}

/**
 * Compute the minimal scroll offset to bring `point` into `[scrollY, scrollY + viewportHeight]`,
 * or `null` when it is already visible inside the viewport.
 */
function minimalScrollTarget(point: Anchor, scrollY: number, viewportHeight: number, wasCollapsed: boolean): number | null {
  if (viewportHeight > 0) {
    if (point.top >= scrollY && point.bottom <= scrollY + viewportHeight) return null;
    if (point.top < scrollY) return Math.max(0, point.top - SCROLL_MARGIN);
    return Math.max(0, point.bottom - viewportHeight + SCROLL_MARGIN);
  }
  return wasCollapsed ? Math.max(0, point.top - SCROLL_MARGIN) : null;
}

export function useRelationshipRail(
  families: readonly RelationshipFamily[],
  content: RefObject<View | null>,
  scroll: RefObject<ScrollView | null>,
  options?: { layoutKey?: string; hasVisibleFamily?: boolean },
) {
  const cacheKey = JSON.stringify([options?.layoutKey, families.map(family => [family.parent.key, family.children.map(child => child.key)])]);
  const optionsRef = useRef({ ...options, cacheKey });
  optionsRef.current = { ...options, cacheKey };
  const nodes = useRef(new Map<string, View>());
  const focusTarget = useRef<{ key: string; focus: boolean; wasCollapsed: boolean; id: number } | null>(null);
  const frame = useRef<FrameHandle | null>(null);
  const request = useRef(0);
  const revealId = useRef(0);
  const mounted = useRef(true);
  const scrollYRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const familiesRef = useRef<readonly RelationshipFamily[]>(families);
  familiesRef.current = families;
  const trackedKeysRef = useRef<Set<string>>(new Set());
  const hidden = useRef(false);
  const [state, setState] = useState({ layout: EMPTY_LAYOUT, measured: false });
  const { layout } = state;
  const layoutRef = useRef(state);
  const effectiveLaneCount = !families.length ? 0 : state.measured ? layout.laneCount :
    laneCountCache.get(cacheKey) ?? (options?.hasVisibleFamily ? 1 : 0);
  const effectiveCountRef = useRef(effectiveLaneCount);
  effectiveCountRef.current = effectiveLaneCount;

  const tracked = new Set<string>();
  for (const family of families) {
    tracked.add(family.parent.key);
    for (const child of family.children) tracked.add(child.key);
  }
  trackedKeysRef.current = tracked;

  const updateLayout = useCallback((next: RailLayout) => {
    if (familiesRef.current.length) rememberLaneCount(optionsRef.current.cacheKey, next.laneCount);
    if (sameLayout(layoutRef.current.layout, next) && (layoutRef.current.measured || effectiveCountRef.current === next.laneCount)) return;
    const updated = { layout: next, measured: true };
    layoutRef.current = updated;
    setState(updated);
  }, []);

  // DOM measurements in a layout effect update the gutter before the browser paints.
  // Hidden sidebars retain the previous layout rather than caching zero-sized rows.
  const measureSyncNow = useCallback(() => {
    const container = content.current as MeasurableNode | null;
    if (Platform.OS !== "web" || !container?.getBoundingClientRect) return false;
    const rect = readSyncRect(container);
    if (isRectHidden(rect)) { hidden.current = true; return true; }
    hidden.current = false;
    const byKey = new Map<string, Anchor>();
    const byNode = new Map<MeasurableNode, Anchor | null>();
    const keys = new Set(familiesRef.current.flatMap(family => [family.parent.key, ...family.children.map(child => child.key)]));
    for (const key of keys) {
      const node = nodes.current.get(key) as MeasurableNode | undefined;
      if (!node) continue;
      if (!node.getBoundingClientRect) return false;
      if (!byNode.has(node)) byNode.set(node, anchorFromRects(readSyncRect(node), rect));
      const anchor = byNode.get(node);
      if (anchor) byKey.set(key, anchor);
    }
    if (keys.size && !byNode.size && optionsRef.current.hasVisibleFamily !== false) return false;
    if (frame.current) { cancelFrame(frame.current); frame.current = null; }
    request.current++;
    updateLayout(buildRailLayout(familiesRef.current, byKey));
    return !focusTarget.current;
  }, [content, updateLayout]);

  const measure = useCallback((agent: AgentRef | string): Promise<Anchor | null> => {
    const key = typeof agent === "string" ? agent : agent.key;
    const node = nodes.current.get(key) as MeasurableNode | undefined;
    const container = content.current as MeasurableNode | null;
    if (!node || !container) return Promise.resolve(null);
    return measureRelative(node, container);
  }, [content]);

  const refresh = useCallback(() => {
    if (frame.current !== null) cancelFrame(frame.current);
    const revision = ++request.current;
    frame.current = scheduleFrame(() => {
      frame.current = null;
      if (!mounted.current) return;
      const container = content.current as MeasurableNode | null;
      if (!container) return;
      if (container.getBoundingClientRect) hidden.current = isRectHidden(readSyncRect(container));
      if (hidden.current) return;
      const target = focusTarget.current;
      if (target) {
        void measure(target.key).then((point) => {
          if (!mounted.current || !point || focusTarget.current?.id !== target.id) return;
          focusTarget.current = null;
          const nextY = minimalScrollTarget(point, scrollYRef.current, viewportHeightRef.current, target.wasCollapsed);
          if (nextY !== null) {
            scroll.current?.scrollTo({ y: nextY, animated: false });
          }
          if (target.focus) {
            const node = nodes.current.get(target.key) as MeasurableNode | undefined;
            if (node) focusAnchorOnWeb(node);
          }
        });
      }
      const activeFamilies = familiesRef.current;
      if (!activeFamilies.length) {
        updateLayout(EMPTY_LAYOUT);
        return;
      }
      // Measure every referenced row anchor once per batched frame.
      const keys = new Set<string>();
      for (const family of activeFamilies) {
        keys.add(family.parent.key);
        for (const child of family.children) keys.add(child.key);
      }
      const keyList = [...keys];
      const byNode = new Map<View, Promise<Anchor | null>>();
      const pending = keyList.map(key => {
        const node = nodes.current.get(key);
        if (!node) return Promise.resolve(null);
        if (!byNode.has(node)) byNode.set(node, measure(key));
        return byNode.get(node)!;
      });
      if (!byNode.size && optionsRef.current.hasVisibleFamily !== false) return;
      void Promise.all([measureInWindowOf(container), Promise.all(pending)]).then(([hostRect, anchors]) => {
        if (!mounted.current || request.current !== revision || hidden.current) return;
        if (container.getBoundingClientRect && isRectHidden(readSyncRect(container))) return;
        if (hostRect && isRectHidden(hostRect)) return;
        const byKey = new Map<string, Anchor>();
        keyList.forEach((key, index) => {
          const anchor = anchors[index];
          if (anchor) byKey.set(key, anchor);
        });
        updateLayout(buildRailLayout(activeFamilies, byKey));
      });
    });
  }, [content, measure, scroll, updateLayout]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
      if (frame.current !== null) cancelFrame(frame.current);
      frame.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!measureSyncNow()) refresh();
  }, [families, cacheKey, measureSyncNow, refresh]);

  const register = useCallback((key: string, node: View | null) => {
    const previous = nodes.current.get(key);
    if (previous === (node ?? undefined)) return;
    if (node) nodes.current.set(key, node);
    else nodes.current.delete(key);
    const relevant = focusTarget.current?.key === key || trackedKeysRef.current.has(key);
    if (relevant && (node !== null || previous !== undefined)) refresh();
  }, [refresh]);

  const revealAgent = useCallback((key: string, options?: { focus?: boolean; wasCollapsed?: boolean }) => {
    focusTarget.current = {
      key,
      focus: options?.focus ?? false,
      wasCollapsed: options?.wasCollapsed ?? false,
      id: ++revealId.current,
    };
    refresh();
  }, [refresh]);

  const onScroll = useCallback((y: number) => {
    scrollYRef.current = y;
  }, []);

  const onViewportHeight = useCallback((height: number) => {
    viewportHeightRef.current = height;
  }, []);

  const gutterExtra = effectiveLaneCount * LANE_STEP;
  const refreshSync = useCallback(() => { if (!measureSyncNow()) refresh(); }, [measureSyncNow, refresh]);
  const onContentLayout = useCallback((width: number, height: number) => {
    hidden.current = width <= 0 || height <= 0;
    if (hidden.current) {
      if (frame.current) { cancelFrame(frame.current); frame.current = null; }
      request.current++;
    } else refreshSync();
  }, [refreshSync]);

  return {
    register,
    refresh,
    refreshSync,
    onContentLayout,
    revealAgent,
    onScroll,
    onViewportHeight,
    rails: families.length ? layout.rails : EMPTY_LAYOUT.rails,
    laneCount: effectiveLaneCount,
    gutterExtra: families.length ? gutterExtra : 0,
  };
}
