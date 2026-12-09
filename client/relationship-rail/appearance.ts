/**
 * Mid-tone family palette readable on both light and dark sidebars, intentionally avoiding
 * alert red (`#E5484D`) so relationship rails are never mistaken for error indicators.
 */
export const FAMILY_PALETTE = [
  "#0090FF", // blue
  "#12A594", // teal
  "#8E4EC6", // purple
  "#D6A100", // amber
  "#30A46C", // green
  "#3E63DD", // indigo
  "#D6409F", // rose
  "#E07A2F", // copper
] as const;

/** Deterministic family accent color derived from the parent agent key. */
export function familyColor(parentKey: string): string {
  let hash = 2166136261;
  for (let index = 0; index < parentKey.length; index++) {
    hash ^= parentKey.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return FAMILY_PALETTE[(hash >>> 0) % FAMILY_PALETTE.length];
}

/** Convert `#RRGGBB` to `rgba(r, g, b, alpha)` so translucent strokes never dilute opaque halos. */
export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length !== 6) return hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export type RailTone = "default" | "active" | "dimmed";

export function railStyleTokens(baseHex: string, tone: RailTone) {
  if (tone === "active") {
    return {
      stroke: 2,
      lineColor: baseHex,
      parentDotColor: baseHex,
      parentHaloColor: withAlpha(baseHex, 0.22),
      parentDotSize: 6.5,
      parentHaloSize: 9.5,
      childDotColor: baseHex,
      childDotSize: 4.5,
    };
  }
  if (tone === "dimmed") {
    return {
      stroke: 1.25,
      lineColor: withAlpha(baseHex, 0.28),
      parentDotColor: withAlpha(baseHex, 0.36),
      parentHaloColor: withAlpha(baseHex, 0.1),
      parentDotSize: 5.5,
      parentHaloSize: 8.5,
      childDotColor: withAlpha(baseHex, 0.34),
      childDotSize: 3.5,
    };
  }
  return {
    stroke: 1.5,
    lineColor: withAlpha(baseHex, 0.62),
    parentDotColor: withAlpha(baseHex, 0.85),
    parentHaloColor: withAlpha(baseHex, 0.16),
    parentDotSize: 6,
    parentHaloSize: 9,
    childDotColor: withAlpha(baseHex, 0.78),
    childDotSize: 4,
  };
}
