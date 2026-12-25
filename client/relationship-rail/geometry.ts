export type RailFamily = { parent: { key: string }; children: readonly { key: string }[] };

export type Anchor = { center: number; top: number; bottom: number };

export interface RailChildPoint {
  readonly key: string;
  readonly y: number;
}

export interface RailSegment {
  readonly parentKey: string;
  readonly parent: number;
  readonly children: readonly RailChildPoint[];
  readonly lane: number;
  readonly top: number;
  readonly bottom: number;
}

export interface RailLayout {
  readonly rails: readonly RailSegment[];
  readonly laneCount: number;
}

/**
 * Refined metro-map rail geometry.
 * - `RAIL_BASE_X = 6`, `LANE_STEP = 8`, `RAIL_RADIUS = 4` (2x pitch-to-radius ratio leaves 4px
 *   of straight horizontal run between an outer curve and the adjacent lane).
 * - `gutterExtra = laneCount * LANE_STEP` puts every vertical lane and opaque `surface0` crossing
 *   bridge strictly inside the pure `surface0` left gutter before the row capsule (`gutterExtra + 4`).
 * - `elbowEndX = gutterExtra + RAIL_ELBOW_INSET` (`armEnd = gutterExtra + 16`) keeps the parent
 *   halo right edge (`gutterExtra + 20.75`) safely clear of both `pinned` (`gutterExtra + 22`)
 *   and `narrow` (`gutterExtra + 30`) workspace rows.
 */
export const RAIL_BASE_X = 6;

export const LANE_STEP = 8;

export const MAX_LANES = 3;

export const RAIL_RADIUS = 4;

export const RAIL_ELBOW_INSET = 17;

const LANE_GAP = 6;

export const EPSILON = 0.5;

export const CROSSING_HALO_PAD = 2;

export const EMPTY_LAYOUT: RailLayout = { rails: [], laneCount: 0 };

type Span = { top: number; bottom: number };

function overlapsSpan(a: Span, b: Span): boolean {
  return !(a.bottom + LANE_GAP < b.top || a.top > b.bottom + LANE_GAP);
}

function overlapAmount(a: Span, b: Span): number {
  const start = Math.max(a.top, b.top);
  const end = Math.min(a.bottom, b.bottom);
  return Math.max(0, end - start + LANE_GAP);
}

/**
 * Assign vertical lanes (capped at MAX_LANES to protect narrow mobile widths).
 * Places longer/enclosing spans on outer (smaller/left) lanes and shorter/nested spans on inner
 * (larger/right) lanes while reusing lanes whenever vertical intervals do not conflict, which
 * eliminates crossings for nested families and minimizes unavoidable bridge crossings.
 */
export function assignLanes(
  candidates: readonly {
    parentKey: string;
    parent: number;
    children: readonly RailChildPoint[];
    top: number;
    bottom: number;
  }[],
): RailLayout {
  if (!candidates.length) return EMPTY_LAYOUT;
  const sorted = [...candidates].sort(
    (a, b) =>
      (b.bottom - b.top) - (a.bottom - a.top) ||
      a.top - b.top ||
      a.parentKey.localeCompare(b.parentKey),
  );
  const laneSpans: Span[][] = [];
  const rails: RailSegment[] = [];
  for (const item of sorted) {
    const span: Span = { top: item.top, bottom: item.bottom };
    let lane = laneSpans.findIndex((existing) => existing.every((other) => !overlapsSpan(span, other)));
    if (lane === -1) {
      if (laneSpans.length < MAX_LANES) {
        lane = laneSpans.length;
        laneSpans.push([span]);
      } else {
        lane = 0;
        let bestOverlap = Infinity;
        for (let index = 0; index < laneSpans.length; index++) {
          const total = laneSpans[index].reduce((sum, other) => sum + overlapAmount(span, other), 0);
          if (total < bestOverlap) {
            bestOverlap = total;
            lane = index;
          }
        }
        laneSpans[lane].push(span);
      }
    } else {
      laneSpans[lane].push(span);
    }
    rails.push({
      parentKey: item.parentKey,
      parent: item.parent,
      children: item.children,
      lane,
      top: item.top,
      bottom: item.bottom,
    });
  }
  return { rails, laneCount: laneSpans.length };
}

export function sameLayout(left: RailLayout, right: RailLayout): boolean {
  if (left === right) return true;
  if (left.laneCount !== right.laneCount || left.rails.length !== right.rails.length) return false;
  for (let i = 0; i < left.rails.length; i++) {
    const a = left.rails[i];
    const b = right.rails[i];
    if (
      a.parentKey !== b.parentKey ||
      a.lane !== b.lane ||
      Math.abs(a.parent - b.parent) >= EPSILON ||
      a.children.length !== b.children.length
    ) {
      return false;
    }
    for (let j = 0; j < a.children.length; j++) {
      if (a.children[j].key !== b.children[j].key || Math.abs(a.children[j].y - b.children[j].y) >= EPSILON) {
        return false;
      }
    }
  }
  return true;
}

export function buildRailLayout(families: readonly RailFamily[], anchors: ReadonlyMap<string, Anchor>): RailLayout {
  const candidates = families.flatMap(family => {
    const parent = anchors.get(family.parent.key);
    if (!parent) return [];
    const children = family.children.flatMap(child => {
      const point = anchors.get(child.key);
      return point ? [{ key: child.key, y: point.center }] : [];
    });
    if (!children.length) return [];
    const ys = [parent.center, ...children.map(child => child.y)];
    return [{ parentKey: family.parent.key, parent: parent.center, children, top: Math.min(...ys), bottom: Math.max(...ys) }];
  });
  return assignLanes(candidates);
}
