/**
 * The shadows a nuclear bomb leaves of people, burnt into the ground where they stood: a dark outline of them, thrown
 * away from where it went off. Those who died near you are where they were (devastation.ts `dead`, in the saved
 * game); everywhere else in the waste they lie along the pavements, the same ones every time you come by. Only the
 * nearest few are drawn, each its own mesh, laid point by point on what's drawn there (over a kerb, down a slope);
 * one's laid a frame, and the native games are sent one again only when it's been laid afresh (userData.drape).
 */
import * as THREE from "three";
import type { WalkGraph } from "../npc/pedestrians";
import { devastation, passes, wastedBy } from "../world/devastation";

const RANGE = 60; // metres
export const MOST = 12;
const REPICK = 6; // metres you go before they're picked again
const APART = 38; // metres of pavement to each place someone may have stood
const SHARE = 0.55; // how many of those somebody did
const LIFT = 0.045, EDGE_LIFT = 0.034; // metres clear of the ground: the shadow, and its soft edge under it
const TALL = 1.8;

type Limb = [x0: number, y0: number, r0: number, x1: number, y1: number, r1: number];
/** Someone's head, neck and body, leaning `by` metres to the side at the shoulders. */
const trunk = (by = 0): Limb[] => [
  [by * 1.1, 1.67, 0.1, by * 1.1, 1.71, 0.095], [by * 1.05, 1.5, 0.05, by * 1.1, 1.6, 0.05],
  [by - 0.15, 1.43, 0.065, by + 0.15, 1.43, 0.065], [by * 0.9, 1.33, 0.165, by * 0.4, 1.08, 0.125], [by * 0.4, 1.08, 0.125, 0, 0.94, 0.14],
];
/** A leg from the hip by its knee to its ankle, and the foot. */
const leg = (hip: number, kneeX: number, kneeY: number, footX: number, footY: number, toe: number): Limb[] => [
  [hip, 0.92, 0.085, kneeX, kneeY, 0.066], [kneeX, kneeY, 0.066, footX, footY, 0.05], [footX, footY - 0.015, 0.046, footX + toe, footY - 0.03, 0.042],
];
const arm = (x: number, elbowX: number, elbowY: number, handX: number, handY: number): Limb[] => [
  [x, 1.42, 0.06, elbowX, elbowY, 0.052], [elbowX, elbowY, 0.052, handX, handY, 0.046], [handX, handY, 0.054, handX, handY, 0.054],
];
/** People's outlines, their feet at 0 and 1.8 m to the top of their heads. */
export const OUTLINES: Limb[][] = [
  // standing
  [...trunk(), ...arm(-0.18, -0.3, 1.14, -0.36, 0.86), ...arm(0.18, 0.3, 1.14, 0.36, 0.86), ...leg(-0.08, -0.12, 0.5, -0.15, 0.06, -0.09), ...leg(0.08, 0.12, 0.5, 0.15, 0.06, 0.09)],
  // walking
  [...trunk(0.03), ...arm(-0.13, -0.29, 1.16, -0.34, 0.9), ...arm(0.19, 0.33, 1.2, 0.47, 1.03), ...leg(-0.05, -0.15, 0.52, -0.33, 0.13, 0.05), ...leg(0.05, 0.19, 0.53, 0.25, 0.06, 0.12)],
  // an arm up against the light
  [...trunk(-0.03), ...arm(-0.2, -0.33, 1.15, -0.34, 0.88), ...arm(0.14, 0.39, 1.5, 0.27, 1.76), ...leg(-0.08, -0.13, 0.5, -0.18, 0.06, -0.09), ...leg(0.08, 0.15, 0.5, 0.17, 0.06, 0.1)],
  // running from it
  [...trunk(0.12), ...arm(-0.05, -0.27, 1.27, -0.4, 1.08), ...arm(0.27, 0.42, 1.2, 0.52, 1.42), ...leg(-0.05, -0.16, 0.56, -0.47, 0.42, 0.02), ...leg(0.06, 0.3, 0.63, 0.26, 0.2, 0.12)],
  // crouched, arms over their head
  [[0.06, 0.95, 0.1, 0.08, 0.99, 0.1], [0.03, 0.78, 0.15, -0.1, 0.45, 0.17], [0.13, 0.8, 0.055, 0.31, 0.92, 0.048], [0.31, 0.92, 0.046, 0.15, 1.12, 0.042], [-0.1, 0.8, 0.055, -0.18, 1.0, 0.048], [-0.18, 1.0, 0.046, 0, 1.13, 0.042],
    [-0.08, 0.4, 0.1, 0.27, 0.5, 0.068], [0.27, 0.5, 0.066, 0.2, 0.08, 0.045], [0.2, 0.05, 0.04, 0.33, 0.035, 0.035], [-0.14, 0.38, 0.09, -0.24, 0.07, 0.05], [-0.24, 0.05, 0.04, -0.12, 0.035, 0.035]],
];

const CELL = 0.065, X0 = -0.74, Y0 = -0.18, NX = 24, NY = 34; // the grid they're cut from, metres of the person
export const SOFT = 0.035; // metres the soft edge goes out round them

/** What's cut from the grid inside `edge` metres of an outline: each point between two of the grid's (`t` of the way), and its triangles. */
type Cut = { from: number[]; to: number[]; t: number[]; triangles: number[] };
type Outline = { core: Cut; rim: Cut; need: number[] };

/** Cut one out: the grid's triangles, each clipped where it crosses the edge. */
export function cutOut(limbs: Limb[], edge: number): Cut {
  const far: number[] = [];
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      const x = X0 + i * CELL, y = Y0 + j * CELL;
      far.push(Math.min(...limbs.map(([x0, y0, r0, x1, y1, r1]) => {
        const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0;
        return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) - r0 - (r1 - r0) * t;
      })) - edge);
    }
  const cut: Cut = { from: [], to: [], t: [], triangles: [] }, known = new Map<number, number>();
  const point = (a: number, b: number): number => {
    if (a > b) [a, b] = [b, a];
    const key = a * NX * NY + b, had = known.get(key);
    if (had !== undefined) return had;
    known.set(key, cut.from.length);
    cut.from.push(a);
    cut.to.push(b);
    cut.t.push(a === b ? 0 : far[a] / (far[a] - far[b]));
    return cut.from.length - 1;
  };
  const clip = (corners: number[]) => {
    const kept: number[] = [];
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % 3];
      if (far[a] < 0) kept.push(point(a, a));
      if (far[a] < 0 !== far[b] < 0) kept.push(point(a, b));
    });
    for (let k = 2; k < kept.length; k++) cut.triangles.push(kept[0], kept[k - 1], kept[k]);
  };
  for (let j = 0; j < NY - 1; j++)
    for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
      // (split one way and the other by turns, or every edge leans the same way)
      if ((i + j) % 2) clip([a, c, b]), clip([b, c, d]);
      else clip([a, c, d]), clip([a, d, b]);
    }
  return cut;
}
/** Points and triangles' corners in the biggest of them. */
export const ROOM = { core: { points: 409, corners: 1638 }, rim: { points: 463, corners: 2022 } };
const shapes: Outline[] = [];
/** The k-th outline, cut out the first time it's laid (one's laid a frame: all of them at once was a jolt on a console). */
const outline = (k: number): Outline => (shapes[k] ??= (() => {
  const limbs = OUTLINES[k], core = cutOut(limbs, 0), rim = cutOut(limbs, SOFT), need = new Set<number>();
  // (the grid's points it's laid by, and those next to them)
  for (const n of [...rim.from, ...rim.to])
    for (const dj of [-1, 0, 1]) for (const di of [-1, 0, 1]) {
      const i = (n % NX) + di, j = Math.floor(n / NX) + dj;
      if (i >= 0 && i < NX && j >= 0 && j < NY) need.add(j * NX + i);
    }
  return { core, rim, need: [...need] };
})());

/** 0 to 1 for a place, always the same. */
function lot(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 4), 0x85ebca6b) ^ Math.imul(Math.round(z * 4), 0xc2b2ae35) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

type Streets = { graph: Pick<WalkGraph, "x" | "z" | "neighbours">; townNodes(x: number, z: number): number[] };
/** Where people stood along the pavements near (x, z). */
export function stoodAbout(streets: Streets, x: number, z: number): { x: number; z: number }[] {
  const g = streets.graph, out: { x: number; z: number }[] = [], done = new Set<string>();
  for (const n of streets.townNodes(x, z))
    for (const m of g.neighbours(n)) {
      if (done.has(`${m},${n}`)) continue;
      done.add(`${n},${m}`);
      // (from the same end whichever it's come to by)
      const [a, b] = g.x(n) < g.x(m) || (g.x(n) === g.x(m) && g.z(n) <= g.z(m)) ? [n, m] : [m, n];
      const x0 = g.x(a), z0 = g.z(a), dx = g.x(b) - x0, dz = g.z(b) - z0, long = Math.hypot(dx, dz);
      const slots = long / APART;
      for (let k = 0; k < slots; k++) {
        const mx = x0 + dx / 2, mz = z0 + dz / 2;
        // (a short piece of pavement has its share of a place)
        if (lot(mx, mz, k * 3 + 1) > SHARE * Math.min(1, slots - k)) continue;
        const t = (k + lot(mx, mz, k * 3 + 2) * Math.min(1, slots - k)) / slots, side = (lot(mx, mz, k * 3 + 3) - 0.5) * 1.2;
        out.push({ x: x0 + dx * t - (dz / (long || 1)) * side, z: z0 + dz * t + (dx / (long || 1)) * side });
      }
    }
  return out;
}

type Laid = { mesh: THREE.Mesh; fresh: boolean };
type Slot = { key: string; core: Laid; rim: Laid; seen: number[] };
type Place = { x: number; z: number; key: string; ax: number; az: number; long: number; wide: number; kind: number };

export function bodyShadows(o: {
  add: (m: THREE.Object3D) => void;
  streets: Streets;
  /** The height of what's drawn on the ground at (x, z). */
  surface: (x: number, z: number) => number;
  /** Where there's nothing to burn one into: water. */
  bare?: (x: number, z: number) => boolean;
}) {
  let slots: Slot[] | undefined; // (made when there's a first one to draw)
  let waiting: Place[] = [];
  let at = { x: Infinity, z: Infinity }, seen = "", wait = 0;
  const raw = new Float64Array(NX * NY), high = new Float64Array(NX * NY);

  const make = (name: string, material: THREE.Material, which: "core" | "rim"): Laid => {
    // (all the one size, whoever's laid in it: the ports fill the buffers they have)
    const { points, corners } = ROOM[which];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(points * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(corners), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 7);
    const laid: Laid = { mesh: new THREE.Mesh(g, material), fresh: false };
    laid.mesh.name = name;
    laid.mesh.visible = false;
    laid.mesh.userData.cullRadius = 5;
    laid.mesh.userData.drape = () => laid.fresh && !(laid.fresh = false);
    o.add(laid.mesh);
    return laid;
  };
  const where = (p: Place, n: number, up: number): [number, number] => {
    const across = (X0 + n * CELL) * p.wide, along = ((Y0 + up * CELL) / TALL) * p.long;
    return [p.az * across + p.ax * along, -p.ax * across + p.az * along];
  };
  /** The ground at its feet, its middle and its head: laid again if that's changed (the map come in finer). */
  const feel = (p: Place) => [0, 0.5, 1].map((t) => o.surface(p.x + p.ax * p.long * t, p.z + p.az * p.long * t));

  const lay = (slot: Slot, p: Place) => {
    const shape = outline(p.kind);
    slot.key = p.key;
    slot.seen = feel(p);
    const foot = slot.seen[0];
    const there = Number.isFinite(foot);
    slot.core.mesh.visible = slot.rim.mesh.visible = there;
    if (!there) return;
    raw.fill(NaN);
    for (const n of shape.need) {
      const [dx, dz] = where(p, n % NX, Math.floor(n / NX));
      raw[n] = o.surface(p.x + dx, p.z + dz) - foot;
    }
    // by a step (a kerb) all round it's as high as the top of it, so that it goes over the edge and not through it
    for (const n of shape.need) {
      let top = raw[n];
      const i = n % NX, j = Math.floor(n / NX);
      for (let b = Math.max(0, j - 1); b <= Math.min(NY - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(NX - 1, i + 1); a++) if (raw[b * NX + a] > top) top = raw[b * NX + a];
      high[n] = top - raw[n] > 0.03 ? top : raw[n];
    }
    for (const [laid, cut, lift] of [[slot.core, shape.core, LIFT], [slot.rim, shape.rim, EDGE_LIFT]] as const) {
      const g = laid.mesh.geometry, pos = g.getAttribute("position") as THREE.BufferAttribute, index = g.getIndex()!;
      const xyz = pos.array as Float32Array, corners = index.array as Uint32Array;
      for (let k = 0; k < cut.from.length; k++) {
        const a = cut.from[k], b = cut.to[k], t = cut.t[k];
        const [dx, dz] = where(p, (a % NX) + ((b % NX) - (a % NX)) * t, Math.floor(a / NX) + (Math.floor(b / NX) - Math.floor(a / NX)) * t);
        const y = high[a] + (high[b] - high[a]) * t;
        xyz[k * 3] = dx;
        xyz[k * 3 + 1] = Number.isFinite(y) ? y + lift : 1e6;
        xyz[k * 3 + 2] = dz;
      }
      corners.fill(0);
      for (let k = 0; k < cut.triangles.length; k += 3) {
        const [a, b, c] = [cut.triangles[k], cut.triangles[k + 1], cut.triangles[k + 2]];
        const ys = [xyz[a * 3 + 1], xyz[b * 3 + 1], xyz[c * 3 + 1]];
        // (off the edge of a wall, or up one: not there)
        if (Math.max(...ys) - Math.min(...ys) > 0.35 || Math.max(...ys) > 2 || Math.min(...ys) < -2) continue;
        corners[k] = a;
        corners[k + 1] = b;
        corners[k + 2] = c;
      }
      for (let k = 0; k < cut.from.length; k++) if (xyz[k * 3 + 1] > 1e5) xyz[k * 3 + 1] = 0;
      pos.needsUpdate = index.needsUpdate = true;
      g.userData.triangles = undefined; // (the ports' copy of them)
      laid.mesh.position.set(p.x, foot, p.z);
      laid.fresh = true;
    }
  };

  const pick = (x: number, z: number) => {
    const places = stoodAbout(o.streets, x, z);
    for (const d of devastation()) for (let i = 0; i + 1 < (d.dead?.length ?? 0); i += 2) places.push({ x: d.x + d.dead![i] / 10, z: d.z + d.dead![i + 1] / 10 });
    const near = places.map((p) => ({ ...p, off: Math.hypot(p.x - x, p.z - z) })).filter((p) => p.off < RANGE).sort((a, b) => a.off - b.off);
    const wanted: Place[] = [];
    for (const p of near) {
      if (wanted.length >= MOST) break;
      const by = wastedBy(p.x, p.z);
      if (!by || o.bare?.(p.x, p.z)) continue;
      // away from the middle, and the longer the further off it was: the light came in lower
      const far = Math.hypot(p.x - by.x, p.z - by.z), ax = far > 0.5 ? (p.x - by.x) / far : 1, az = far > 0.5 ? (p.z - by.z) / far : 0;
      wanted.push({ x: p.x, z: p.z, key: `${p.x.toFixed(1)} ${p.z.toFixed(1)}`, ax, az, long: Math.min(3.6, 1.8 + far / 4000), wide: 1 + lot(p.x, p.z, 92) * 0.15, kind: Math.floor(lot(p.x, p.z, 91) * OUTLINES.length) });
    }
    waiting = [];
    if (!wanted.length && !slots) return;
    if (!slots) {
      const dark = new THREE.MeshStandardMaterial({ color: 0x120d0a, roughness: 1 });
      const soft = new THREE.MeshBasicMaterial({ color: 0x120d0a, transparent: true, opacity: 0.35, depthWrite: false });
      slots = Array.from({ length: MOST }, (_, i) => ({ key: "", core: make(`body shadow:${i}`, dark, "core"), rim: make(`body shadow's edge:${i}`, soft, "rim"), seen: [] }));
    }
    const keys = new Map(wanted.map((p) => [p.key, p]));
    for (const slot of slots) {
      const p = keys.get(slot.key);
      if (p) {
        const now = feel(p);
        if (now.every((y, i) => Math.abs(y - slot.seen[i]) < 0.02 || (Number.isNaN(y) && Number.isNaN(slot.seen[i])))) keys.delete(slot.key);
      } else if (slot.key) {
        slot.key = "";
        slot.core.mesh.visible = slot.rim.mesh.visible = false;
      }
    }
    waiting = [...keys.values()];
  };
  return {
    /** Each frame: those round (x, z). Nothing to do with no bomb gone off. */
    update(x: number, z: number, dt: number) {
      const all = devastation();
      if (!all.length && !slots?.some((s) => s.key)) return;
      wait -= dt;
      // (as a front comes over they're there behind it; and gone again with the waste, if it's put back)
      const now = `${all.length} ${passes(x, z)} ${wastedBy(x, z) ? 1 : 0} ${all.reduce((n, d) => n + (d.dead?.length ?? 0), 0)}`;
      if (Math.hypot(x - at.x, z - at.z) >= REPICK || now !== seen || wait <= 0) {
        at = { x, z };
        seen = now;
        wait = 2;
        pick(x, z);
      }
      const p = waiting.shift(), slot = p && (slots!.find((s) => s.key === p.key) ?? slots!.find((s) => !s.key));
      if (slot) lay(slot, p!);
    },
  };
}
