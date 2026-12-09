import type { DecorationKind, DecorationsValues } from "../../shared/settings";

/** Remove decorations for deleted entities without rewriting an unchanged document. */
export function withoutDecorations(
  values: DecorationsValues,
  removals: readonly [DecorationKind, readonly string[]][],
): DecorationsValues | null {
  let changed = false;
  const next = { ...values };
  for (const [kind, keys] of removals) {
    const bucket = { ...next[kind] };
    for (const key of keys) {
      if (!(key in bucket)) continue;
      delete bucket[key];
      changed = true;
    }
    next[kind] = bucket;
  }
  return changed ? next : null;
}
