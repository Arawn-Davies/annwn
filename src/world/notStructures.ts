/**
 * Structures a region's map was built with that aren't there: a laser scan's treetops and earth taken for masonry. The
 * region says where (Region.notStructures), and what's there of a structure is left out: undrawn, and nothing in your
 * way. Its buildings stay. (No map's built again for it.)
 */
export type Patch = { x0: number; z0: number; x1: number; z1: number };

/** Whether a structure over `s` is one of `list`: its middle's inside. */
export const notStructure = (list: readonly Patch[] | undefined, s: Patch): boolean => {
  const x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
  return !!list?.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
};

/** Whether footprint `f` is a structure's cell: a square on whole metres, corner by corner as they're laid (world.ts
 * buildStructure). A building's is hardly ever one a metre across. */
const isCell = (f: ArrayLike<number>): boolean =>
  f.length === 8 && Number.isInteger(f[0]) && Number.isInteger(f[1]) &&
  f[2] === f[0] + 1 && f[3] === f[1] && f[4] === f[2] && f[5] === f[1] + 1 && f[6] === f[0] && f[7] === f[5];

type Solids = { footprints: number[][]; built: number; fenced: number; tops?: number[]; bottoms: number[] };
/** Baked solids without the cells of those in `list`; `at`: how far these are still to be moved. */
export function withoutThem<T extends Solids>(s: T, list: readonly Patch[] | undefined, at = { x: 0, z: 0 }): T {
  if (!list?.length) return s;
  const keep: number[] = [];
  for (let k = 0; k < s.built; k++) {
    const f = s.footprints[k];
    if (isCell(f) && notStructure(list, { x0: f[0] + at.x, z0: f[1] + at.z, x1: f[4] + at.x, z1: f[5] + at.z })) continue;
    keep.push(k);
  }
  if (keep.length === s.built) return s;
  return { ...s, footprints: [...keep.map((k) => s.footprints[k]), ...s.footprints.slice(s.built)], built: keep.length, tops: s.tops && keep.map((k) => s.tops![k]), bottoms: keep.map((k) => s.bottoms[k]) };
}
