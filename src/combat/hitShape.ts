/**
 * What a bullet meets of a vehicle: its drawn surface, so a hole lies in the panel or the window it went into. Its
 * triangles are sorted once by where they are seen from the side, and a shot tries only those in the squares it crosses.
 */
import * as THREE from "three";

const CELL = 0.2; // metres
type V3 = { x: number; y: number; z: number };

/** `panes`: which of its triangles are glass. */
export type HitShape = { tris: Float32Array; panes: Uint8Array; cells: Map<number, number[]>; box: THREE.Box3; middle: THREE.Vector3; radius: number };

/** Something that can be shot: its shape, and where it is now (undefined: it's gone). `key`: the same one, the next time asked. */
export type Shootable = { key: object; shape: HitShape; matrix(): THREE.Matrix4 | undefined;
  /** Where what a hole in it goes with is, if not `matrix`. */
  rides?(): THREE.Matrix4 | undefined;
  /** Whether the window at `at`, facing `n` (both its own, the shape's), is out: shot through. */
  open?(at: V3, n: V3): boolean };

const cellOf = (y: number, z: number) => Math.floor(z / CELL) * 4096 + Math.floor(y / CELL);

export function hitShape(parts: { geometry: THREE.BufferGeometry; matrix?: THREE.Matrix4; pane?: boolean }[]): HitShape {
  const out: number[] = [], panes: number[] = [], v = new THREE.Vector3(), box = new THREE.Box3();
  for (const { geometry, matrix, pane } of parts) {
    const p = geometry.getAttribute("position"), index = geometry.index, n = index ? index.count : p.count;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(p, index ? index.getX(i) : i);
      if (matrix) v.applyMatrix4(matrix);
      box.expandByPoint(v);
      out.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < n; i += 3) panes.push(pane ? 1 : 0);
  }
  const tris = new Float32Array(out), cells = new Map<number, number[]>();
  for (let t = 0; t < tris.length; t += 9) {
    const y0 = Math.floor(Math.min(tris[t + 1], tris[t + 4], tris[t + 7]) / CELL), y1 = Math.floor(Math.max(tris[t + 1], tris[t + 4], tris[t + 7]) / CELL);
    const z0 = Math.floor(Math.min(tris[t + 2], tris[t + 5], tris[t + 8]) / CELL), z1 = Math.floor(Math.max(tris[t + 2], tris[t + 5], tris[t + 8]) / CELL);
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) {
        const list = cells.get(z * 4096 + y);
        if (list) list.push(t);
        else cells.set(z * 4096 + y, [t]);
      }
  }
  const middle = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
  return { tris, panes: new Uint8Array(panes), cells, box, middle, radius: box.isEmpty() ? 0 : box.getSize(v).length() / 2 };
}

const back = new THREE.Matrix4(), o = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Vector3();
const a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), out = new THREE.Vector3();
const line = new THREE.Ray(), flat = new THREE.Matrix3();

/** Where a shot from `origin` along unit vector `dir` meets `target` within `range`, and which way it faces there. */
export function meets(target: Shootable, origin: V3, dir: V3, range: number): { distance: number; facing: V3 } | undefined {
  const m = target.matrix(), { shape } = target;
  if (!m || !shape.tris.length) return undefined;
  // (nowhere near it: most of them)
  c.copy(shape.middle).applyMatrix4(m);
  const dx = c.x - origin.x, dy = c.y - origin.y, dz = c.z - origin.z, r = shape.radius * m.getMaxScaleOnAxis();
  const along = Math.max(0, Math.min(range, dx * dir.x + dy * dir.y + dz * dir.z));
  if ((dx - dir.x * along) ** 2 + (dy - dir.y * along) ** 2 + (dz - dir.z * along) ** 2 > r * r) return undefined;
  // from here on in the vehicle's own space, where `dir` may be no unit vector: distances along it stay the same
  back.copy(m).invert();
  o.set(origin.x, origin.y, origin.z).applyMatrix4(back);
  d.set(origin.x + dir.x, origin.y + dir.y, origin.z + dir.z).applyMatrix4(back).sub(o);
  let from = 0, to = range;
  for (const k of ["x", "y", "z"] as const) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] < shape.box.min[k] || o[k] > shape.box.max[k]) return undefined;
      continue;
    }
    const p = (shape.box.min[k] - o[k]) / d[k], q = (shape.box.max[k] - o[k]) / d[k];
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  if (from > to) return undefined;
  const { tris } = shape;
  let best = Infinity, hit = -1;
  line.origin.copy(o);
  line.direction.copy(d);
  // square by square, as they're crossed
  for (let t = from; ; ) {
    const y = o.y + d.y * (t + 1e-6), z = o.z + d.z * (t + 1e-6);
    const nextY = d.y ? ((Math.floor(y / CELL) + (d.y > 0 ? 1 : 0)) * CELL - o.y) / d.y : Infinity;
    const nextZ = d.z ? ((Math.floor(z / CELL) + (d.z > 0 ? 1 : 0)) * CELL - o.z) / d.z : Infinity;
    const next = Math.max(t + 1e-6, Math.min(nextY, nextZ));
    for (const i of shape.cells.get(cellOf(y, z)) ?? []) {
      a.fromArray(tris, i);
      b.fromArray(tris, i + 3);
      e.fromArray(tris, i + 6);
      if (!line.intersectTriangle(a, b, e, false, out)) continue;
      const far = out.sub(o).dot(d) / d.lengthSq();
      if (far >= best || far > range) continue;
      if (shape.panes[i / 9] && target.open) {
        const n = b.sub(a).cross(e.sub(a)).normalize();
        if (target.open({ x: o.x + d.x * far, y: o.y + d.y * far, z: o.z + d.z * far }, n)) continue;
      }
      best = far;
      hit = i;
    }
    if (best <= next || next >= to) break;
    t = next;
  }
  if (hit < 0) return undefined;
  a.fromArray(tris, hit);
  b.fromArray(tris, hit + 3).sub(a);
  e.fromArray(tris, hit + 6).sub(a);
  out.crossVectors(b, e).applyMatrix3(flat.getNormalMatrix(m)).normalize();
  if (out.x * dir.x + out.y * dir.y + out.z * dir.z > 0) out.negate();
  return { distance: best, facing: { x: out.x, y: out.y, z: out.z } };
}
