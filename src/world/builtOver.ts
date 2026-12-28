import type { Landmark } from "../region/api";

/** The map's buildings (OSM ids) that a landmark's built over: one with its `site` given, where the building's own walls
 * would be in the way of what's there now (a stadium's stands). The others' footprints stay solid (the Clock Tower's). */
export const builtOver = (landmarks: readonly Landmark[]): Set<number> => new Set(landmarks.flatMap((l) => (l.site ? l.replaces ?? [] : [])));

type Solids = { footprints: number[][]; built: number; tops?: number[]; bottoms: number[] };
/** Baked solids without the buildings at `gone` (indices into the first `built`). */
export function withoutBuilt<T extends Solids>(s: T, gone: ReadonlySet<number>): T {
  if (!gone.size) return s;
  const keep = Array.from({ length: s.built }, (_, k) => k).filter((k) => !gone.has(k));
  return { ...s, footprints: [...keep.map((k) => s.footprints[k]), ...s.footprints.slice(s.built)], built: keep.length, tops: s.tops && keep.map((k) => s.tops![k]), bottoms: keep.map((k) => s.bottoms[k]) };
}
