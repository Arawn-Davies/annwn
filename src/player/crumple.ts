/**
 * Bodywork pressed in where it's hit. A vehicle's own frame throughout: metres, its nose along -z, y up from the ground.
 */
export type V3 = { x: number; y: number; z: number };
/** Where it was hit, the way in from there (a unit vector), how deep at the middle of it, and how far out it reaches. */
export type Press = { at: V3; into: V3; depth: number; reach: number };

/** Metres: as far as any point of it is ever pushed from where it was made. */
export const MOST = 0.62;
const ZONE = 2.4, LEAST = 0.12; // how far in behind the dent it's all squashed up: so many times its depth, and this
const CREASE = 0.24; // how uneven it is, as a share of its depth

/** Three numbers in [-1, 1) for a point of the bodywork, the same for every corner made at that point. */
function crease(x: number, y: number, z: number, out: Float64Array): void {
  const s = Math.round(x * 100) * 12.9898 + Math.round(y * 100) * 78.233 + Math.round(z * 100) * 37.719;
  for (let k = 0; k < 3; k++) {
    const v = Math.sin(s + k * 1.7) * 43758.5453;
    out[k] = (v - Math.floor(v)) * 2 - 1;
  }
}

/**
 * Press `p` into a shape: its points and their normals moved in place, never more than MOST from `rest` (as it was made).
 * What sticks out furthest goes furthest, and what's behind it is squashed up, less and less (a crumple zone), so
 * nothing passes through what's behind it. Whether any of it moved.
 */
export function press(points: Float32Array, normals: Float32Array, rest: ArrayLike<number>, p: Press, from = 0, to = points.length / 3): boolean {
  const { at, into, depth, reach } = p, zone = depth * ZONE + LEAST, r2 = reach * reach;
  if (!(depth > 0) || !(reach > 0)) return false;
  const odd = new Float64Array(3);
  let any = false;
  for (let k = from * 3; k < to * 3; k += 3) {
    const dx = points[k] - at.x, dy = points[k + 1] - at.y, dz = points[k + 2] - at.z;
    const along = dx * into.x + dy * into.y + dz * into.z;
    if (along >= zone || along < -reach) continue;
    const ax = dx - into.x * along, ay = dy - into.y * along, az = dz - into.z * along;
    const s = 1 - (ax * ax + ay * ay + az * az) / r2;
    if (s <= 0) continue;
    const w = s * s, back = 1 - along / zone;
    crease(rest[k], rest[k + 1], rest[k + 2], odd);
    const d = depth * w * back * (1 + odd[0] * CREASE);
    let x = points[k] + into.x * d, y = points[k + 1] + into.y * d, z = points[k + 2] + into.z * d;
    const ox = x - rest[k], oy = y - rest[k + 1], oz = z - rest[k + 2], off = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (off > MOST) {
      const f = MOST / off;
      (x = rest[k] + ox * f), (y = rest[k + 1] + oy * f), (z = rest[k + 2] + oz * f);
    }
    (points[k] = x), (points[k + 1] = y), (points[k + 2] = z);
    any = true;
    // which way it faces now, from how the push falls off across it and into it; and the creases
    const across = (-4 * depth * back * s) / r2, inward = (-depth * w) / zone;
    const gx = ax * across + into.x * inward, gy = ay * across + into.y * inward, gz = az * across + into.z * inward;
    const nx = normals[k], ny = normals[k + 1], nz = normals[k + 2];
    const f = (nx * into.x + ny * into.y + nz * into.z) / Math.max(0.2, 1 + inward), rough = w * Math.min(1, depth * 6) * 0.35;
    const mx = nx - gx * f + odd[0] * rough, my = ny - gy * f + odd[1] * rough, mz = nz - gz * f + odd[2] * rough, l = Math.sqrt(mx * mx + my * my + mz * mz) || 1;
    (normals[k] = mx / l), (normals[k + 1] = my / l), (normals[k + 2] = mz / l);
  }
  return any;
}

/** How far from where it's hit any of `p` is felt. */
export const farthest = (p: Press): number => Math.hypot(p.reach, Math.max(p.reach, p.depth * ZONE + LEAST));

/** How deep a hit at `speed` (m/s, into it) goes: nothing for a bump, a foot at 35 mph, no more than MOST. */
export const depthOf = (speed: number): number => Math.min(MOST, Math.max(0, speed - 2.5) * 0.03);

/** Where a vehicle `width` by `length` is hit by something flat coming at it along (ix, iz) in its own frame: the middle of
 * its side that meets it, or its corner; and how far across that reaches. */
export function metAt(width: number, length: number, ix: number, iz: number): { at: V3; reach: number } {
  let x = 0, z = 0, n = 0, far = -Infinity;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: (a * width) / 2, z: (b * length) / 2 }));
  for (const c of corners) far = Math.max(far, -(c.x * ix + c.z * iz));
  for (const c of corners) if (far + c.x * ix + c.z * iz < 0.3) (x += c.x), (z += c.z), n++;
  return { at: { x: x / n, y: 0.55, z: z / n }, reach: n > 1 ? 1.35 : 0.95 };
}
