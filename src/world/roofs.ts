import { type Building, buildBuildingGeometries, roofHeight } from "./buildings";
import { devastated, devastation, rubbleTop, wasteVersion } from "./devastation";
import { rehouse } from "./ruins";

/**
 * The roofs you stand on. A solid is a footprint with one height, its top: for a building with a pitched roof that's
 * its ridge, and stood on as a flat one it left you in the air over the eaves. So a building's footprint knows its
 * building, and how high it is under you is asked of the roof as it's drawn.
 */
const over = new WeakMap<number[], Building>(), beneath = new WeakMap<Building, number[]>();
/** Footprint `f` is under `b`'s roof. */
export const setRoof = (f: number[], b: Building): void => {
  beneath.set(b, f);
  // (come down by itself: a heap, not a roof, till it's stood up again, obstacles.ts lowerBlock. One a bomb's been over has
  // its roof all the same: it's all put back at once, and what was read meanwhile was left flat at the height of its ridge)
  if (!rehouse(b)) over.set(f, b);
};
/** The footprint that's under `b`'s roof, or its own corners. */
export const blockOf = (b: Building): number[] => beneath.get(b) ?? b.points;
/** Footprint `f` has a top of its own shape, `height` at a place on it: a landmark's (landmarks.ts). */
export const setShape = (f: number[], height: (x: number, z: number) => number): void => void shaped.set(f, height);
const shaped = new WeakMap<number[], (x: number, z: number) => number>();
/** What's on `f` is flat now, at its top: a building that's come down. */
export const clearRoof = (f: number[]): void => void (over.delete(f), shaped.delete(f));
/** Whether footprint `f` has a roof of its own shape (else it's flat, at its top). */
export const hasRoof = (f: number[]): boolean => over.has(f) || shaped.has(f);
/** How high the solid on `f` is at (x, z): its roof there, or its `top`; or what a bomb's left of it. */
export function heightOn(f: number[], x: number, z: number, top: number): number {
  const b = over.get(f), left = leftOf(f), own = shaped.get(f);
  if (left === "none") return rubbleTop(x, z);
  if (own) return left === "part" && devastated(x, z) ? rubbleTop(x, z) : own(x, z);
  if (left === "part") return b ? slopeOn(f, b, x, z) : devastated(x, z) ? rubbleTop(x, z) : top;
  return b ? roofHeight(b, x, z) : top;
}

/** What's left standing of the solid on `f` where bombs have been: a small one's edge can stop halfway along a building.
 * (Asked of everything near you, every step: worked out once, till the bombs' circles change.) */
export function leftOf(f: number[]): "all" | "part" | "none" {
  if (!devastation().length) return "all";
  const now = wasteVersion(), known = lefts.get(f);
  if (known?.when === now) return known.left;
  let gone = 0;
  for (let i = 0; i < f.length; i += 2) if (devastated(f[i], f[i + 1])) gone++;
  const left = !gone ? "all" : gone * 2 === f.length ? "none" : "part";
  if (known) (known.when = now), (known.left = left);
  else lefts.set(f, { when: now, left });
  return left;
}
const lefts = new WeakMap<number[], { when: number; left: "all" | "part" | "none" }>();

/** A half-fallen building's roof as it's drawn: each corner of it down on the rubble or up where it was, as the shaders
 * have it (devastation.ts wastePlace), so a slope from one to the other. Nine numbers a triangle. */
const slopes = new WeakMap<number[], { when: string; at: Float32Array }>();
let circlesAt = { version: -1, when: "" };
function slopeOn(f: number[], b: Building, x: number, z: number): number {
  if (circlesAt.version !== wasteVersion()) circlesAt = { version: wasteVersion(), when: devastation().map((d) => `${d.x},${d.z},${Math.round(d.reach / 4)}`).join(" ") };
  const { when } = circlesAt;
  let s = slopes.get(f);
  if (s?.when !== when) {
    const made = buildBuildingGeometries([b], 1, () => []), at = Float32Array.from(made.roofs.getAttribute("position").array);
    for (const g of Object.values(made)) g.dispose();
    for (let i = 0; i < at.length; i += 3) if (devastated(at[i], at[i + 2])) at[i + 1] = Math.min(at[i + 1], rubbleTop(at[i], at[i + 2]));
    slopes.set(f, (s = { when, at }));
  }
  let best = -Infinity;
  const t = s.at;
  for (let i = 0; i < t.length; i += 9) {
    const ux = t[i + 3] - t[i], uz = t[i + 5] - t[i + 2], vx = t[i + 6] - t[i], vz = t[i + 8] - t[i + 2], den = ux * vz - uz * vx;
    if (Math.abs(den) < 1e-9) continue;
    const px = x - t[i], pz = z - t[i + 2], p = (px * vz - pz * vx) / den, q = (ux * pz - uz * px) / den;
    if (p < -1e-4 || q < -1e-4 || p + q > 1.0001) continue;
    best = Math.max(best, t[i + 1] + (t[i + 4] - t[i + 1]) * p + (t[i + 7] - t[i + 1]) * q);
  }
  // (between its corners, off the edge of what's drawn)
  return best > -Infinity ? best : devastated(x, z) ? rubbleTop(x, z) : roofHeight(b, x, z);
}

/** Which of `footprints` (as the baked map has them, in 32 bits) each building's `corners` are, or -1. */
export function matchRoofs(footprints: number[][], corners: number[][]): number[] {
  const f32 = Math.fround, byFirst = new Map<number, number[]>();
  const key = (x: number, z: number) => x * 4194304 + z;
  footprints.forEach((f, k) => {
    const at = key(f[0], f[1]), list = byFirst.get(at);
    if (list) list.push(k);
    else byFirst.set(at, [k]);
  });
  return corners.map((p) => {
    const list = byFirst.get(key(f32(p[0]), f32(p[1]))) ?? [];
    const at = list.findIndex((k) => {
      const f = footprints[k];
      if (f.length !== p.length) return false;
      for (let i = 0; i < f.length; i++) if (f[i] !== f32(p[i])) return false;
      return true;
    });
    return at < 0 ? -1 : list.splice(at, 1)[0]; // (each once: two buildings can stand on the very same corners)
  });
}
export { roofHeight };
