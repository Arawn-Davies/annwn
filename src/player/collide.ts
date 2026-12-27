/**
 * Vehicles running into each other: each an oblong with a weight, how it's moving and turning. Both are thrown by it, as
 * heavy as each is, and turned by a hit off their middles.
 */
export type Moving = {
  x: number; z: number;
  /** 0 north (-z), positive turns left. */
  heading: number;
  length: number; width: number;
  /** m/s over the ground; radians a second, positive turning left. */
  vx: number; vz: number; spin: number;
  /** Kilograms. */
  mass: number;
};
/** Two of them touching: the way from the first to the second, how far they're into each other, and where. */
export type Meeting = { nx: number; nz: number; depth: number; x: number; z: number };

type P = { x: number; z: number };
const axes = (m: Pick<Moving, "heading">) => {
  const s = Math.sin(m.heading), c = Math.cos(m.heading);
  return { f: { x: -s, z: -c }, r: { x: c, z: -s } };
};
const corners = (m: Moving): P[] => {
  const { f, r } = axes(m), l = m.length / 2, w = m.width / 2;
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => ({ x: m.x + f.x * l * a + r.x * w * b, z: m.z + f.z * l * a + r.z * w * b }));
};
const within = (m: Moving, p: P): boolean => {
  const { f, r } = axes(m), dx = p.x - m.x, dz = p.z - m.z;
  return Math.abs(dx * f.x + dz * f.z) <= m.length / 2 + 1e-6 && Math.abs(dx * r.x + dz * r.z) <= m.width / 2 + 1e-6;
};

/** How `a` and `b` are touching, or undefined if they aren't. */
export function meeting(a: Moving, b: Moving): Meeting | undefined {
  const dx = b.x - a.x, dz = b.z - a.z, reach = (Math.hypot(a.length, a.width) + Math.hypot(b.length, b.width)) / 2;
  if (dx * dx + dz * dz >= reach * reach) return undefined;
  const A = axes(a), B = axes(b);
  let depth = Infinity, nx = 0, nz = 0;
  const half = (m: Moving, at: typeof A, u: P) => (Math.abs(at.f.x * u.x + at.f.z * u.z) * m.length + Math.abs(at.r.x * u.x + at.r.z * u.z) * m.width) / 2;
  for (const u of [A.f, A.r, B.f, B.r]) {
    const apart = dx * u.x + dz * u.z, into = half(a, A, u) + half(b, B, u) - Math.abs(apart);
    if (into <= 0) return undefined;
    if (into < depth) (depth = into), (nx = apart < 0 ? -u.x : u.x), (nz = apart < 0 ? -u.z : u.z);
  }
  const touching = [...corners(a).filter((p) => within(b, p)), ...corners(b).filter((p) => within(a, p))];
  if (!touching.length) touching.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
  return { nx, nz, depth, x: touching.reduce((s, p) => s + p.x, 0) / touching.length, z: touching.reduce((s, p) => s + p.z, 0) / touching.length };
}

const BOUNCE = 0.12, SCRAPE = 0.35;
const inertia = (m: Moving) => (m.mass * (m.length * m.length + m.width * m.width)) / 12;

/**
 * The hit where `a` and `b` meet: how fast they were closing there (m/s; 0 if they weren't), both of them thrown and
 * turned by it. One of infinite weight isn't moved.
 */
export function knock(a: Moving, b: Moving, m: Meeting): number {
  const rax = m.x - a.x, raz = m.z - a.z, rbx = m.x - b.x, rbz = m.z - b.z;
  // (turning left at w, a point (x, z) from the middle moves at (w z, -w x))
  const vx = b.vx + b.spin * rbz - a.vx - a.spin * raz, vz = b.vz - b.spin * rbx - a.vz + a.spin * rax;
  const closing = -(vx * m.nx + vz * m.nz);
  if (closing <= 0) return 0;
  const ia = 1 / a.mass, ib = 1 / b.mass, ja = 1 / inertia(a), jb = 1 / inertia(b);
  const push = (nx: number, nz: number, want: number) => {
    const ta = raz * nx - rax * nz, tb = rbz * nx - rbx * nz;
    return want / (ia + ib + ta * ta * ja + tb * tb * jb || 1);
  };
  const apply = (nx: number, nz: number, j: number) => {
    (a.vx -= nx * j * ia), (a.vz -= nz * j * ia), (a.spin -= (raz * nx - rax * nz) * j * ja);
    (b.vx += nx * j * ib), (b.vz += nz * j * ib), (b.spin += (rbz * nx - rbx * nz) * j * jb);
  };
  const j = push(m.nx, m.nz, closing * (1 + BOUNCE));
  // their sides scraping past each other, as hard as they're pressed together
  const tx = -m.nz, tz = m.nx, past = vx * tx + vz * tz, drag = Math.max(-SCRAPE * j, Math.min(SCRAPE * j, push(tx, tz, -past)));
  apply(m.nx, m.nz, j);
  apply(tx, tz, drag);
  return closing;
}

/** How hard that was on the first of two, as a speed into a wall: all of it against something far heavier, little of it against something light. */
export const shareOf = (closing: number, own: number, other: number): number => (other === Infinity ? closing : (closing * 1.15 * other) / (own + other));
