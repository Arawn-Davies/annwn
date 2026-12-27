import type * as THREE from "three";

/**
 * What you stand on is what's drawn. Roads, paths, streets and their pavements are drawn a little over the ground they're
 * laid on, and by more on a slope: walk by the ground alone and your feet are down in them. So the height underfoot is
 * looked up in the very triangles being drawn, there as soon as they are, not worked out again from the lists they were
 * made of. (The ground itself is drawn just as it's walked on; water you're meant to go into.) The native games look in
 * theirs the same way: ports/core/src/underfoot.cpp.
 */

/** The highest of those surfaces at (x, z) that's between two heights (NaN: none there). */
export type DrawnTop = (x: number, z: number, low: number, high: number) => number;

/** How far over the floor something drawn is still what you're standing on (metres): any higher, you're under it. */
const REACH = 1;

/** How far up from the floor to the top of what's drawn on it. */
export function liftOnto(top: DrawnTop | undefined, x: number, z: number, floor: number): number {
  const y = top ? top(x, z, floor, floor + REACH) : NaN;
  return y > floor ? y - floor : 0;
}

const CELL = 4; // metres: a mesh's triangles are filed by square, for looking up
/** A mesh's triangles by square: the ones over square k are list[start[k]] to list[start[k + 1]], each by its first corner. */
type Sheet = { at: ArrayLike<number>; corner: (k: number) => number; x0: number; z0: number; nx: number; nz: number; start: Uint32Array; list: Uint32Array };

function sheetOf(geometry: THREE.BufferGeometry): Sheet {
  const at = geometry.getAttribute("position").array, index = geometry.getIndex()?.array, n = index ? index.length : at.length / 3;
  const corner = index ? (k: number) => index[k] * 3 : (k: number) => k * 3;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < at.length; i += 3) (x0 = Math.min(x0, at[i])), (x1 = Math.max(x1, at[i])), (z0 = Math.min(z0, at[i + 2])), (z1 = Math.max(z1, at[i + 2]));
  const nx = at.length ? Math.floor((x1 - x0) / CELL) + 1 : 0, nz = at.length ? Math.floor((z1 - z0) / CELL) + 1 : 0;
  const start = new Uint32Array(nx * nz + 1);
  const each = (put: (square: number, first: number) => void) => {
    for (let k = 0; k + 2 < n; k += 3) {
      const a = corner(k), b = corner(k + 1), c = corner(k + 2);
      if (Math.abs((at[b] - at[a]) * (at[c + 2] - at[a + 2]) - (at[c] - at[a]) * (at[b + 2] - at[a + 2])) < 1e-7) continue; // (upright: a kerb's face)
      const i1 = Math.floor((Math.max(at[a], at[b], at[c]) - x0) / CELL), j1 = Math.floor((Math.max(at[a + 2], at[b + 2], at[c + 2]) - z0) / CELL);
      for (let j = Math.floor((Math.min(at[a + 2], at[b + 2], at[c + 2]) - z0) / CELL); j <= j1; j++)
        for (let i = Math.floor((Math.min(at[a], at[b], at[c]) - x0) / CELL); i <= i1; i++) put(j * nx + i, k);
    }
  };
  each((square) => start[square + 1]++);
  for (let k = 0; k < nx * nz; k++) start[k + 1] += start[k];
  const list = new Uint32Array(start[nx * nz]), next = start.slice();
  each((square, first) => (list[next[square]++] = first));
  return { at, corner, x0, z0, nx, nz, start, list };
}

/** Looks things up in the meshes being drawn (each moved into place, not turned): one's filed when it's first walked on. */
export function drawnTop(meshes: () => Iterable<THREE.Object3D>): DrawnTop {
  const sheets = new WeakMap<THREE.BufferGeometry, Sheet>();
  return (x, z, low, high) => {
    let top = NaN;
    for (const o of meshes()) {
      const { geometry, position: p } = o as THREE.Mesh;
      if (!geometry) continue;
      const box = geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox!), px = x - p.x, pz = z - p.z;
      if (px < box.min.x || px > box.max.x || pz < box.min.z || pz > box.max.z) continue;
      let s = sheets.get(geometry);
      if (!s) sheets.set(geometry, (s = sheetOf(geometry)));
      const { at, corner } = s, square = Math.floor((pz - s.z0) / CELL) * s.nx + Math.floor((px - s.x0) / CELL);
      for (let k = s.start[square]; k < s.start[square + 1]; k++) {
        const a = corner(s.list[k]), b = corner(s.list[k] + 1), c = corner(s.list[k] + 2);
        const ux = at[b] - at[a], uz = at[b + 2] - at[a + 2], vx = at[c] - at[a], vz = at[c + 2] - at[a + 2], qx = px - at[a], qz = pz - at[a + 2];
        const d = ux * vz - vx * uz, u = (qx * vz - vx * qz) / d, v = (ux * qz - qx * uz) / d;
        if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
        const y = p.y + at[a + 1] + u * (at[b + 1] - at[a + 1]) + v * (at[c + 1] - at[a + 1]);
        if (y >= low && y <= high && !(y <= top)) top = y;
      }
    }
    return top;
  };
}
