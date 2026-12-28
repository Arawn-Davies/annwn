/**
 * Leicester Cathedral, St Martin's: a wide town church of parallel aisles with Raphael Brandon's tower (1862) and broach
 * spire (1867, 220 feet to its top) over the crossing. Along x from the west front to the chancel's east window, its
 * middle at the origin on y 0, and in plan as the map has it: north aisle, nave, south aisle and an outer south aisle,
 * the chancel past the tower with a chapel each side of it, the low vestries south of those, and Pearson's Vaughan Porch
 * (1896) out toward the gardens. The nave's roof is copper, gone green; the chancel's is dark lead.
 */
import * as THREE from "three";
import { Mason, type Opening, type P2, type P3, type Paint } from "./mason";

const STONE: Paint = { sheet: "stone", tint: 0x978a75, skin: "stoneSquared" };
const PALE: Paint = { sheet: "stone", tint: 0xaa9d86, skin: "stoneBlocks" }; // the tower's and the spire's smoother stone
const TRIM: Paint = { sheet: "stone", tint: 0xb7aa92, skin: "render" };
const COPPER: Paint = { sheet: "plain", tint: 0x86b39c };
const LEAD: Paint = { sheet: "plain", tint: 0x5a5652 };
const GREY: Paint = { sheet: "plain", tint: 0x6f7274 };
const DIAL: Paint = { sheet: "plain", tint: 0xece6d6 };
const GILT: Paint = { sheet: "plain", tint: 0xc9a13b };

const FOOT = -2; // (the ground falls away to one side: walls go on down past it)
/** The tower: its middle, half its width, and where the spire starts from. */
const TOWER = { x: 4.5, z: -5.7, half: 4.3, top: 35 };
const SPIRE = { foot: 35.35, tip: 66.2, half: 4.15 };
export const SPIRE_TOP = 67.1;

export function buildCathedral(): THREE.Group {
  const m = new Mason(TRIM);
  const lancets = (from: number, to: number, count: number, o: Omit<Opening, "at">): Opening[] => Array.from({ length: count }, (_, k) => ({ ...o, at: from + ((to - from) * (k + 0.5)) / count }));

  /** A roof along x with its ridge in the middle, with seams up it; and what's solid under it. */
  const pitched = (x0: number, x1: number, z0: number, z1: number, eaves: number, ridge: number, paint: Paint, over = 0.25) => {
    const mid = (z0 + z1) / 2, run = mid - z0, fall = (ridge - eaves) / run, low = eaves - fall * over;
    for (const s of [-1, 1]) {
      const edge = mid + s * (run + over);
      m.face([[x0, low, edge], [x1, low, edge], [x1, ridge, mid], [x0, ridge, mid]], paint, [0, 1, s]);
      for (let x = x0 + 0.6; x < x1; x += 1.2) seam([x, low, edge], [x, ridge, mid], paint);
    }
    m.solid(x0, z0 - over, x1, z1 + over, ridge, (_, z) => ridge - Math.abs(z - mid) * fall);
  };
  /** A lean-to roof along x: `high` up against the wall at z0, `low` at z1. */
  const leanTo = (x0: number, x1: number, z0: number, z1: number, high: number, low: number, paint: Paint) => {
    m.face([[x0, high, z0], [x1, high, z0], [x1, low, z1], [x0, low, z1]], paint, [0, 1, 0]);
    for (let x = x0 + 0.6; x < x1; x += 1.2) seam([x, high, z0], [x, low, z1], paint);
    m.solid(x0, Math.min(z0, z1), x1, Math.max(z0, z1), high, (_, z) => high + ((low - high) * Math.max(0, Math.min(1, (z - z0) / (z1 - z0)))));
  };
  const seam = (a: P3, b: P3, paint: Paint) => {
    const w = 0.04, h = 0.07;
    for (const s of [-1, 1]) m.face([[a[0] + s * w, a[1], a[2]], [b[0] + s * w, b[1], b[2]], [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]], paint, [s, 0.6, 0]);
  };
  /** A parapet along the top of a wall, with its coping. */
  const parapet = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => {
    m.box(x0, y0, z0, x1, y1, z1, STONE);
    m.box(x0 - 0.06, y1, z0 - 0.06, x1 + 0.06, y1 + 0.12, z1 + 0.06, TRIM);
    m.solid(x0 - 0.06, z0 - 0.06, x1 + 0.06, z1 + 0.06, y1 + 0.12);
  };

  // the nave: a row of small windows above the aisles, its west window and door, and the copper roof
  const naveTop = 12.6;
  m.wall([-25, -9.4], [-25, -1.9], FOOT, [[0, naveTop], [3.75, 16.6], [7.5, naveTop]], STONE, [
    { at: 3.75, width: 2.3, sill: 0, spring: 1.9, rise: 1.7, door: true },
    { at: 3.75, width: 4.4, sill: 5, spring: 8.4, rise: 3.6, lights: 5 },
  ]);
  const clerestory = { width: 1.9, sill: 10.4, spring: 11.4, rise: 0.8, lights: 2 };
  m.wall([-25, -1.9], [0.3, -1.9], 8, naveTop, STONE, lancets(0.4, 25, 6, clerestory));
  m.wall([0.3, -9.4], [-25, -9.4], 8, naveTop, STONE, lancets(0.4, 25, 6, clerestory));
  pitched(-25, 0.3, -9.4, -1.9, naveTop, 16.4, COPPER);

  // the north aisle, to Guildhall Lane's side
  const north = { width: 2.5, sill: 2.4, spring: 4.6, rise: 2, lights: 3 };
  m.wall([10.3, -16.6], [-25, -16.6], FOOT, 8, STONE, lancets(4.4, 34.6, 7, north));
  m.wall([-25, -16.6], [-25, -9.4], FOOT, [[0, 8], [7.2, 10]], STONE, [{ at: 3.6, width: 3, sill: 2.6, spring: 5, rise: 2.4, lights: 4 }]);
  m.wall([10.3, -9.4], [10.3, -16.6], FOOT, [[0, 10], [7.2, 8]], STONE);
  leanTo(-25, 10.3, -9.4, -16.6, 10, 8, LEAD);
  for (let k = 0; k <= 7; k++) m.buttress(10 - k * 4.95 + (k ? 0.2 : 0) - (k === 1 ? 0.6 : 0), -16.6, [0, -1], 0.6, 0.9, FOOT, 6.6, STONE);

  // the south aisle, and the outer one beside it: big windows between buttresses, and a parapet
  m.wall([-25, -1.9], [-25, 4.3], FOOT, [[0, 10.2], [6.2, 8.7]], STONE, [{ at: 3.1, width: 2.9, sill: 2.6, spring: 5.2, rise: 2.4, lights: 3 }]);
  leanTo(-25, 25.8, -1.9, 4.3, 10.2, 8.7, COPPER);
  m.wall([-24.95, 4.3], [-24.95, 11.7], FOOT, [[0, 8.7], [3.7, 11], [7.4, 8.7]], STONE, [{ at: 3.7, width: 3.4, sill: 2.6, spring: 5.4, rise: 2.8, lights: 4 }]);
  const south = { width: 2.8, sill: 2.4, spring: 4.8, rise: 2.3, lights: 4 };
  m.wall([-24.95, 11.7], [8.5, 11.7], FOOT, 8.7, STONE, [
    ...[2.7, 7.4, 17.8, 22.1].map((at) => ({ ...south, at })),
    { at: 28.9, width: 4.2, sill: 2.1, spring: 4.9, rise: 3.4, lights: 4 }, // (under the tower: the transept's)
  ]);
  m.wall([8.5, 11.7], [8.5, 4.3], FOOT, [[0, 8.7], [3.7, 11], [7.4, 8.7]], STONE);
  pitched(-24.95, 8.5, 4.3, 11.35, 8.7, 10.9, LEAD, 0);
  parapet(-24.95, 11.35, 8.5, 11.7, 8.7, 9.4);
  for (const x of [-24.6, -19.95, -15.3, -9.4, -5, -0.7, 8.1]) m.buttress(x, 11.7, [0, 1], 0.65, 1, FOOT, 7.6, STONE);

  // the Vaughan Porch: a steep gable, its great doorway, and its row of saints above it
  m.wall([-14.8, 16.1], [-9.9, 16.1], FOOT, [[0, 6.2], [2.45, 9.6], [4.9, 6.2]], PALE, [{ at: 2.45, width: 2.5, sill: 0, spring: 1.9, rise: 2.1, door: true }], 0.9);
  m.wall([-9.9, 16.1], [-9.9, 11.7], FOOT, 6.2, PALE, [{ at: 2.2, width: 1.7, sill: 2, spring: 3.4, rise: 1.2, lights: 2 }]);
  m.wall([-14.8, 11.7], [-14.8, 16.1], FOOT, 6.2, PALE, [{ at: 2.2, width: 1.7, sill: 2, spring: 3.4, rise: 1.2, lights: 2 }]);
  for (const s of [-1, 1]) m.face([[-12.35 + s * 2.65, 5.92, 16.2], [-12.35 + s * 2.65, 5.92, 11.7], [-12.35, 9.6, 11.7], [-12.35, 9.6, 16.2]], GREY, [s, 1, 0]);
  m.solid(-15, 11.7, -9.7, 16.2, 9.6, (x) => 9.6 - Math.abs(x + 12.35) * 1.388);
  for (let k = -3; k <= 3; k++) {
    const x = -12.35 + k * 0.56;
    m.box(x - 0.13, 4.75, 16.1, x + 0.13, 5.75, 16.32, TRIM); // a saint in his niche
    m.box(x - 0.09, 5.75, 16.1, x + 0.09, 5.98, 16.28, TRIM);
    m.box(x - 0.24, 6.1, 16.1, x + 0.24, 6.22, 16.36, TRIM);
  }
  m.box(-14.4, 4.55, 16.1, -10.3, 4.72, 16.35, TRIM);
  for (const x of [-14.8, -9.9]) pinnacle(m, x, 16.1, 0.36, FOOT, 7.2, 9.6);

  // the chancel past the tower, its east window, and its dark roof
  const chancelTop = 11;
  m.wall([26.8, -1.8], [26.8, -10.1], FOOT, [[0, chancelTop], [4.15, 15.2], [8.3, chancelTop]], STONE, [{ at: 4.15, width: 4.6, sill: 3.2, spring: 7.2, rise: 4, lights: 5 }]);
  const high = { width: 1.8, sill: 8.4, spring: 9.6, rise: 0.9, lights: 2 };
  m.wall([8.8, -1.8], [26.8, -1.8], FOOT, chancelTop, STONE, []);
  m.wall([26.8, -10.1], [8.8, -10.1], FOOT, chancelTop, STONE, [{ ...high, at: 2, sill: 3, spring: 6.4, rise: 1.4 }, { ...high, at: 6, sill: 3, spring: 6.4, rise: 1.4 }, { ...high, at: 11 }, { ...high, at: 15 }]);
  pitched(8.8, 26.8, -10.1, -1.8, chancelTop, 15, LEAD);
  for (const z of [-9.7, -2.2]) m.buttress(26.8, z, [1, 0], 0.8, 1, FOOT, 9.4, STONE);
  cross(m, 26.7, -5.95, 15, TRIM);
  cross(m, -24.9, -5.65, 16.4, TRIM);

  // the chapels each side of it, and the low vestries
  m.wall([17.7, -15.1], [10.3, -15.1], FOOT, 7, STONE, lancets(0.3, 7.1, 2, { width: 2.2, sill: 2, spring: 4.2, rise: 1.6, lights: 3 }));
  m.wall([17.7, -10.1], [17.7, -15.1], FOOT, [[0, 8.2], [5, 7]], STONE, [{ at: 2.5, width: 2.4, sill: 2, spring: 4.4, rise: 1.8, lights: 3 }]);
  leanTo(10.3, 17.7, -10.1, -15.1, 8.2, 7, LEAD);
  m.wall([25.8, 4.3], [25.8, -1.9], FOOT, [[0, 8.7], [6.2, 10.2]], STONE, [{ at: 3.1, width: 3, sill: 2.6, spring: 5.2, rise: 2.5, lights: 4 }]);
  m.wall([8.5, 4.3], [25.8, 4.3], 4, 8.7, STONE, lancets(0.6, 16.8, 5, { width: 1.8, sill: 5.7, spring: 7, rise: 0.8, lights: 2 }));
  const low = { width: 2.3, sill: 1.3, spring: 3, lights: 3 };
  m.wall([8.5, 15.1], [20.3, 15.1], FOOT, 4.4, STONE, lancets(0.4, 11.4, 3, low));
  m.wall([20.3, 15.1], [20.3, 17.1], FOOT, 4.4, STONE);
  m.wall([20.3, 17.1], [24.7, 17.1], FOOT, 4.4, STONE, [{ ...low, at: 2.2 }]);
  m.wall([24.7, 17.1], [24.7, 4.3], FOOT, 4.4, STONE, lancets(0.6, 12.2, 3, low));
  m.wall([8.5, 11.7], [8.5, 15.1], FOOT, 4.4, STONE, [{ at: 1.7, width: 1.1, sill: 0, spring: 1.6, rise: 0.6, door: true }]);
  m.face([[8.5, 4.4, 4.3], [24.7, 4.4, 4.3], [24.7, 4.4, 15.1], [8.5, 4.4, 15.1]], GREY, [0, 1, 0]);
  m.face([[20.3, 4.4, 15.1], [24.7, 4.4, 15.1], [24.7, 4.4, 17.1], [20.3, 4.4, 17.1]], GREY, [0, 1, 0]);
  m.solid(8.5, 4.3, 24.7, 15.1, 4.4);
  m.solid(20.3, 15.1, 24.7, 17.1, 4.4);
  parapet(8.5, 14.8, 20.3, 15.1, 4.4, 4.9);
  parapet(20.3, 16.8, 24.7, 17.1, 4.4, 4.9);
  parapet(24.4, 4.3, 24.7, 16.8, 4.4, 4.9);

  // the north porch
  m.wall([10.3, -18.6], [6.7, -18.6], FOOT, [[0, 3.8], [1.8, 5.8], [3.6, 3.8]], STONE, [{ at: 1.8, width: 1.8, sill: 0, spring: 1.8, rise: 1.4, door: true }], 0.6);
  m.wall([10.3, -16.6], [10.3, -18.6], FOOT, 3.8, STONE);
  m.wall([6.7, -18.6], [6.7, -16.6], FOOT, 3.8, STONE);
  for (const s of [-1, 1]) m.face([[8.5 + s * 2, 3.58, -18.7], [8.5 + s * 2, 3.58, -16.6], [8.5, 5.8, -16.6], [8.5, 5.8, -18.7]], GREY, [s, 1, 0]);
  m.solid(6.5, -18.7, 10.5, -16.6, 5.8, (x) => 5.8 - Math.abs(x - 8.5) * 1.11);

  tower(m);
  spire(m);
  return m.group("cathedral");
}

/** The tower over the roofs: buttressed at its corners, the clock to the gardens, tall belfry openings all round. */
function tower(m: Mason): void {
  const { x, z, half: h, top } = TOWER, l = h * 2;
  const sides: { a: P2; b: P2; clock: boolean }[] = [
    { a: [x - h, z + h], b: [x + h, z + h], clock: true },
    { a: [x + h, z + h], b: [x + h, z - h], clock: false },
    { a: [x + h, z - h], b: [x - h, z - h], clock: false },
    { a: [x - h, z - h], b: [x - h, z + h], clock: false },
  ];
  for (const { a, b, clock } of sides) {
    const r: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], o: P2 = [-r[1], r[0]];
    m.wall(a, b, 7.5, top, PALE, [
      ...[-1, 0, 1].map((k) => ({ at: h + k * 1.95, width: 1.3, sill: 26, spring: 31, rise: 1.5, lights: 2, louvres: true })),
      { at: h, width: 0.95, sill: 17.8, spring: 19.6, rise: 0.95, ...(clock ? {} : { lights: 1 }) },
    ], 0.55);
    const on = (s: number, y: number, d: number): P3 => [a[0] + r[0] * s + o[0] * d, y, a[1] + r[1] * s + o[1] * d];
    const out: P3 = [o[0], 0, o[1]];
    // the clasping buttresses at the corners, drawn in as they go up
    for (const [y0, y1, reach] of [[7.5, 16.6, 0.42], [16.6, 25, 0.3], [25, 34, 0.18]] as const)
      for (const s of [0.65, l - 0.65]) {
        const f = (d: number, y: number, e: number) => on(s + e * 0.65, y, d);
        m.face([f(reach, y0, -1), f(reach, y0, 1), f(reach, y1 - reach, 1), f(reach, y1 - reach, -1)], PALE, out);
        m.face([f(reach, y1 - reach, -1), f(reach, y1 - reach, 1), f(0, y1, 1), f(0, y1, -1)], TRIM, [out[0], 0.8, out[2]]);
        for (const e of [-1, 1]) m.face([f(0, y0, e), f(reach, y0, e), f(reach, y1 - reach, e), f(0, y1, e)], PALE, [r[0] * e, 0, r[1] * e]);
      }
    if (clock) dial(m, on, out, h, 22.6);
    // two roundels low down, as over the gable to the gardens
    if (clock) for (const s of [-1.1, 1.1]) disc(m, on, out, h + s, 15, 0.42, 0.05, { ...TRIM, tint: 0x5d5448 });
  }
  // the string courses, and the corbels and cornice the spire stands on
  for (const [y, reach, tall] of [[16.6, 0.5, 0.22], [25, 0.4, 0.25], [34.6, 0.45, 0.75]] as const) m.box(x - h - reach, y, z - h - reach, x + h + reach, y + tall, z + h + reach, TRIM);
  for (let s = -h; s <= h + 0.01; s += h / 6) for (const e of [-1, 1]) {
    m.box(x + s - 0.13, 34.2, z + e * (h + 0.2) - 0.2, x + s + 0.13, 34.6, z + e * (h + 0.2) + 0.2, TRIM);
    m.box(x + e * (h + 0.2) - 0.2, 34.2, z + s - 0.13, x + e * (h + 0.2) + 0.2, 34.6, z + s + 0.13, TRIM);
  }
  const wide = h + 0.45, slope = (SPIRE.tip - SPIRE.foot) / SPIRE.half;
  m.solid(x - wide, z - wide, x + wide, z + wide, SPIRE.tip, (px, pz) => {
    const dx = Math.abs(px - x), dz = Math.abs(pz - z), across = Math.max(dx, dz, (dx + dz) * Math.SQRT1_2);
    return Math.max(35.35, SPIRE.tip - across * slope, broachAt(dx, dz));
  });
}

type On = (s: number, y: number, d: number) => P3;
function disc(m: Mason, on: On, out: P3, s: number, y: number, r: number, d: number, paint: Paint): void {
  m.face(Array.from({ length: 20 }, (_, i) => on(s + r * Math.cos((i * Math.PI) / 10), y + r * Math.sin((i * Math.PI) / 10), d)), paint, out);
}
function dial(m: Mason, on: On, out: P3, s: number, y: number): void {
  disc(m, on, out, s, y, 1.22, 0.06, TRIM);
  disc(m, on, out, s, y, 1.05, 0.09, DIAL);
  const hand = (turn: number, long: number, wide: number, d: number, paint: Paint, from = 0) => {
    const c = Math.cos(turn), t = Math.sin(turn), p = (along: number, side: number) => on(s + t * along + c * side, y + c * along - t * side, d);
    m.face([p(from, -wide), p(from, wide), p(long, wide * 0.6), p(long, -wide * 0.6)], paint, out);
  };
  for (let k = 0; k < 12; k++) hand((k * Math.PI) / 6, 0.98, 0.035, 0.1, { ...DIAL, tint: 0x24231f }, 0.8);
  hand(0.9, 0.78, 0.04, 0.12, GILT, -0.15);
  hand(-1.05, 0.52, 0.055, 0.11, GILT, -0.1);
}

const TAN = Math.tan(Math.PI / 8);
const BROACH_TOP = 42.5;
/** How far the spire's eight faces are from its middle at height y. */
const faceAt = (y: number) => (SPIRE.half * (SPIRE.tip - y)) / (SPIRE.tip - SPIRE.foot);
/** How high the broach at a corner is, `dx`, `dz` from the spire's middle (each as a distance). */
function broachAt(dx: number, dz: number): number {
  const h = SPIRE.half, top = faceAt(BROACH_TOP) * Math.SQRT1_2;
  // its two slopes: each through the corner, a point on the eaves by it, and its top
  const slope = (u: number, v: number) => {
    const p = [h, h], q = [h, h * TAN], t = [top, top];
    const d = (q[1] - p[1]) * (t[0] - p[0]) - (q[0] - p[0]) * (t[1] - p[1]);
    return ((q[1] - p[1]) * (u - p[0]) - (q[0] - p[0]) * (v - p[1])) / d;
  };
  return dx > h || dz > h ? -Infinity : SPIRE.foot + (BROACH_TOP - SPIRE.foot) * Math.min(slope(dx, dz), slope(dz, dx));
}

/** The spire: eight-sided, broached out to the tower's four corners, three tiers of gabled windows up it, and its vane. */
function spire(m: Mason): void {
  const { x, z } = TOWER, { foot, tip, half } = SPIRE;
  const ring = (y: number) => Array.from({ length: 8 }, (_, k): P3 => {
    const a = (k * Math.PI) / 4 + Math.PI / 8, r = Math.max(0.05, faceAt(y)) / Math.cos(Math.PI / 8);
    return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
  });
  const levels = [foot, 41, 47, 53, 59, 64, tip];
  for (let i = 0; i + 1 < levels.length; i++) {
    const a = ring(levels[i]), b = ring(levels[i + 1]);
    for (let k = 0; k < 8; k++) {
      const n = (k + 1) % 8, mid = ((k + 1) * Math.PI) / 4;
      m.face([a[k], a[n], b[n], b[k]], PALE, [Math.cos(mid), 0.1, Math.sin(mid)]);
      // (a roll up each of its edges)
      const e = (k * Math.PI) / 4 + Math.PI / 8, w = 0.07, ex = Math.cos(e), ez = Math.sin(e);
      if (i < 5) for (const s of [-1, 1]) m.face([[a[k][0] - ez * w * s, a[k][1], a[k][2] + ex * w * s], [b[k][0] - ez * w * s, b[k][1], b[k][2] + ex * w * s], [b[k][0] + ex * w, b[k][1], b[k][2] + ez * w], [a[k][0] + ex * w, a[k][1], a[k][2] + ez * w]], TRIM, [-ez * s + ex, 0.1, ex * s + ez]);
    }
  }
  const t = faceAt(BROACH_TOP) * Math.SQRT1_2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const corner: P3 = [x + sx * half, foot, z + sz * half], peak: P3 = [x + sx * t, BROACH_TOP, z + sz * t];
    m.face([corner, [x + sx * half, foot, z + sz * half * TAN], peak], PALE, [sx, 0.3, 0]);
    m.face([corner, [x + sx * half * TAN, foot, z + sz * half], peak], PALE, [0, 0.3, sz]);
  }
  // the windows in it: on the square faces, then on the others, then on the square ones again
  for (const [y, wide, tall, turn] of [[36.2, 1.9, 4.6, 0], [46.5, 1.05, 2.7, 1], [54.5, 0.75, 1.7, 0]] as const)
    for (let k = 0; k < 4; k++) lucarne(m, y, wide, tall, (k * Math.PI) / 2 + (turn * Math.PI) / 4);
  // its finial, and the vane at the top
  const box = (r: number, y0: number, y1: number, paint: Paint) => m.box(x - r, y0, z - r, x + r, y1, z + r, paint);
  box(0.2, tip - 0.35, tip - 0.1, TRIM);
  box(0.035, tip - 0.1, SPIRE_TOP, GILT);
  m.box(x - 0.45, 66.6, z - 0.02, x + 0.45, 66.68, z + 0.02, GILT);
  m.box(x + 0.1, 66.82, z - 0.015, x + 0.55, 67.02, z + 0.015, GILT);
}
/** A gabled window standing out of the spire's side, at height `y`, facing `turn`. */
function lucarne(m: Mason, y: number, wide: number, tall: number, turn: number): void {
  const { x, z } = TOWER, ox = Math.cos(turn), oz = Math.sin(turn), front = faceAt(y) + 0.12, w = wide / 2, peak = y + tall + wide * 1.15;
  const at = (s: number, h: number, d: number): P3 => [x + ox * d - oz * s, h, z + oz * d + ox * s];
  const a = at(w, 0, front), b = at(-w, 0, front);
  m.wall([a[0], a[2]], [b[0], b[2]], y, [[0, y + tall], [w, peak], [wide, y + tall]], PALE, [{ at: w, width: wide * 0.62, sill: y + 0.35, spring: y + tall * 0.78, rise: wide * 0.62, lights: wide > 1 ? 2 : 1, louvres: true, plain: wide < 1 }], 0.3);
  const back = (h: number) => faceAt(h) - 0.05;
  for (const s of [-1, 1]) {
    m.face([at(s * w, y, front), at(s * w, y, back(y)), at(s * w, y + tall, back(y + tall)), at(s * w, y + tall, front)], PALE, [-oz * s, 0, ox * s]);
    m.face([at(s * (w + 0.1), y + tall - 0.12, front + 0.1), at(s * (w + 0.1), y + tall - 0.12, back(y + tall)), at(0, peak + 0.08, back(peak)), at(0, peak + 0.08, front + 0.1)], TRIM, [-oz * s, 0.8, ox * s]);
  }
}

/** A square shaft with a sharp point on it. */
function pinnacle(m: Mason, x: number, z: number, r: number, foot: number, top: number, tip: number): void {
  m.box(x - r, foot, z - r, x + r, top, z + r, PALE);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const c = (s: number): P3 => [x + (dx || s) * r, top, z + (dz || s) * r];
    m.face([c(-1), c(1), [x, tip, z]], TRIM, [dx, 0.2, dz]);
  }
  m.solid(x - r, z - r, x + r, z + r, tip, (px, pz) => tip - (Math.max(Math.abs(px - x), Math.abs(pz - z)) / r) * (tip - top));
}
/** A stone cross on a gable. */
function cross(m: Mason, x: number, z: number, y: number, paint: Paint): void {
  m.box(x - 0.09, y, z - 0.09, x + 0.09, y + 1.5, z + 0.09, paint);
  m.box(x - 0.08, y + 0.85, z - 0.45, x + 0.08, y + 1.05, z + 0.45, paint);
}
