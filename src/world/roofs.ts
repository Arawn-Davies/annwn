import { type Building, roofHeight } from "./buildings";
import { isRuined, rehouse } from "./ruins";

/**
 * The roofs you stand on. A solid is a footprint with one height, its top: for a building with a pitched roof that's
 * its ridge, and stood on as a flat one it left you in the air over the eaves. So a building's footprint knows its
 * building, and how high it is under you is asked of the roof as it's drawn.
 */
const over = new WeakMap<number[], Building>(), beneath = new WeakMap<Building, number[]>();
/** Footprint `f` is under `b`'s roof. */
export const setRoof = (f: number[], b: Building): void => {
  beneath.set(b, f);
  if (isRuined(b)) rehouse(b); // (come down: a heap, not a roof)
  else over.set(f, b);
};
/** The footprint that's under `b`'s roof, or its own corners. */
export const blockOf = (b: Building): number[] => beneath.get(b) ?? b.points;
/** What's on `f` is flat now, at its top: a building that's come down. */
export const clearRoof = (f: number[]): void => void over.delete(f);
/** Whether footprint `f` has a roof of its own shape (else it's flat, at its top). */
export const hasRoof = (f: number[]): boolean => over.has(f);
/** How high the solid on `f` is at (x, z): its roof there, or its `top`. */
export function heightOn(f: number[], x: number, z: number, top: number): number {
  const b = over.get(f);
  return b ? roofHeight(b, x, z) : top;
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
