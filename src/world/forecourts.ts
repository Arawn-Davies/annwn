/**
 * Petrol stations' forecourts: a canopy over two pumps where there's room for one in front of the shop, or the pumps
 * alone under a canopy the map has there already. Stop by a pump in anything with a tank and it's filled, a little at a
 * time, and paid for as you go. Shared by the web game and the native ports: each made as you come near, one a frame.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { GodState } from "../game/god";
import { type Filling, fillUp, settle } from "../game/fuel";
import { type Building, isCanopy, roofOf } from "./buildings";
import { devastated } from "./devastation";
import { type ObstacleIndex, addToIndex, removeFromIndex } from "./obstacles";
import { isRuined } from "./ruins";
import type { Front } from "./shopFronts";

const LONG = 11, DEEP = 7.4, HIGH = 4.6; // metres: the canopy, along the shop's front and out from it, and its underside
const COMES = 350, GOES = 450; // metres of you
export const REACH = 4.2; // metres from a pump that its hose goes

/** One laid out: its middle, the way its long side runs (a unit x, z), whether its canopy's ours to draw, and its pumps. */
export type Forecourt = { id: number; x: number; z: number; ax: number; az: number; own: boolean; pumps: { x: number; z: number }[] };

/** Where a shop's goes: `free` is whether there's nothing at (x, z) (no wall, road or water), `taken` whether it's road or water. Undefined: no room. */
export function layForecourt(f: Front, canopies: Building[], free: (x: number, z: number) => boolean, ground: (x: number, z: number) => number, taken: (x: number, z: number) => boolean = () => false): Forecourt | undefined {
  const [dx, dz] = f.door, ox = Math.sin(f.facing), oz = Math.cos(f.facing);
  // the map's own canopy, if it's out here
  let best: Forecourt | undefined, near = 32;
  for (const c of canopies) {
    const { a0, a1, b0, b1, at } = roofOf(c).rect, w = a1 - a0, d = b1 - b0;
    if (Math.min(w, d) < 4 || Math.max(w, d) > 45) continue;
    const mid = at((a0 + a1) / 2, (b0 + b1) / 2, 0), off = Math.hypot(mid[0] - dx, mid[2] - dz);
    if (off >= near) continue;
    const end = w >= d ? at(a1, (b0 + b1) / 2, 0) : at((a0 + a1) / 2, b1, 0), half = Math.max(w, d) / 2;
    const ax = (end[0] - mid[0]) / half, az = (end[2] - mid[2]) / half;
    const pumps = [-1, 1].map((e) => ({ x: mid[0] + ax * e * half * 0.45, z: mid[2] + az * e * half * 0.45 })).filter((p) => !taken(p.x, p.z)); // (the canopy itself is a block there: over them)
    if (!pumps.length) continue;
    near = off;
    best = { id: f.building.id, x: mid[0], z: mid[2], ax, az, own: false, pumps };
  }
  if (best) return best;
  const ax = oz, az = -ox;
  for (let out = DEEP / 2 + 3; out <= 17; out += 1.5)
    for (const side of [0, 3, -3, 6, -6, 9, -9]) {
      const x = dx + ox * out + ax * side, z = dz + oz * out + az * side;
      let low = Infinity, high = -Infinity, room = true;
      for (let i = 0; room && i <= 8; i++)
        for (let j = 0; room && j <= 6; j++) {
          const a = (i / 8 - 0.5) * (LONG + 1.6), b = (j / 6 - 0.5) * (DEEP + 1.6), px = x + ax * a + ox * b, pz = z + az * a + oz * b, y = ground(px, pz);
          low = Math.min(low, y);
          high = Math.max(high, y);
          room = free(px, pz) && high - low < 0.9;
        }
      if (room) return { id: f.building.id, x, z, ax, az, own: true, pumps: [-2.6, 2.6].map((a) => ({ x: x + ax * a, z: z + az * a })) };
    }
  return undefined;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number) => {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c = new THREE.Color(colour), n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
};
const WHITE = 0xf2f1ec, RED = 0xb3261e, GREY = 0x8d9094, DARK = 0x23262a;
let shapes: { canopy: THREE.BufferGeometry; pump: THREE.BufferGeometry; material: THREE.Material } | undefined;
const POSTS = [-4.6, 4.6];
const made = () => (shapes ??= {
  canopy: mergeGeometries([
    box(LONG, 0.5, DEEP, 0, HIGH, 0, WHITE), box(LONG + 0.06, 0.16, DEEP + 0.06, 0, HIGH + 0.1, 0, RED),
    // (down into the ground: it may fall away under one end)
    ...POSTS.map((x) => box(0.3, HIGH + 1, 0.3, x, -1, 0, GREY)),
  ])!,
  pump: mergeGeometries([
    box(2.4, 0.5, 1, 0, -0.36, 0, GREY), box(0.9, 1.5, 0.5, 0, 0.14, 0, WHITE), box(0.92, 0.26, 0.52, 0, 1.4, 0, RED),
    ...[-1, 1].flatMap((e) => [box(0.6, 0.34, 0.02, 0, 0.98, e * 0.26, DARK), box(0.09, 0.3, 0.1, -0.28, 0.6, e * 0.3, DARK), box(0.09, 0.3, 0.1, 0, 0.6, e * 0.3, 0x2f7d3a), box(0.09, 0.3, 0.1, 0.28, 0.6, e * 0.3, DARK)]),
  ])!,
  material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
});
/** A block `long` by `deep`, lying the forecourt's way. */
const solidAt = (f: Forecourt, x: number, z: number, long: number, deep: number) =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [x + (f.ax * a * long - f.az * b * deep) / 2, z + (f.az * a * long + f.ax * b * deep) / 2]);

type Placed = Forecourt & { group: THREE.Group; solids: number[][] };
export type Tanked = { x: number; z: number } & Parameters<typeof fillUp>[1];

export function createForecourts(o: {
  add: (m: THREE.Object3D) => void;
  remove: (m: THREE.Object3D) => void;
  ground: (x: number, z: number) => number;
  /** Whether (x, z) is road, or water. */
  taken: (x: number, z: number) => boolean;
  inside: (x: number, z: number) => boolean;
  /** What's walked and driven into, as it is now: the pumps and posts are put in it. */
  solids: () => ObstacleIndex | undefined;
  say: (text: string) => void;
}) {
  let fronts: Front[] = [], canopies: Building[] = [], filed: ObstacleIndex | undefined;
  const placed = new Map<number, Placed>(), none = new Set<number>();
  let filling: Filling | undefined;
  const drop = (p: Placed) => {
    placed.delete(p.id);
    o.remove(p.group);
    if (filed) removeFromIndex(filed, p.solids);
  };
  const put = (f: Forecourt) => {
    const { canopy, pump, material } = made(), group = new THREE.Group(), mesh = (g: THREE.BufferGeometry, name: string) => {
      const m = new THREE.Mesh(g, material);
      m.name = name;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const y = Math.max(...[-1, 0, 1].map((e) => o.ground(f.x + f.ax * e * 4.6, f.z + f.az * e * 4.6)));
    group.name = "forecourt";
    group.position.set(f.x, y, f.z);
    group.rotation.y = Math.atan2(-f.az, f.ax);
    if (f.own) mesh(canopy, "forecourt canopy");
    for (const p of f.pumps) mesh(pump, "petrol pump").position.set((p.x - f.x) * f.ax + (p.z - f.z) * f.az, o.ground(p.x, p.z) - y, 0);
    const solids = [...f.pumps.map((p) => solidAt(f, p.x, p.z, 2.4, 1)), ...(f.own ? POSTS.map((a) => solidAt(f, f.x + f.ax * a, f.z + f.az * a, 0.3, 0.3)) : [])];
    placed.set(f.id, { ...f, group, solids });
    o.add(group);
    if (filed) addToIndex(filed, solids);
  };
  return {
    placed: (): readonly Forecourt[] => [...placed.values()],
    /** The shops about, and the map's buildings: again whenever they change. */
    set(all: Front[], buildings: Building[]) {
      fronts = all.filter((f) => f.trade === "petrol");
      canopies = fronts.length ? buildings.filter((b) => isCanopy(b) && fronts.some((f) => Math.hypot(b.points[0] - f.door[0], b.points[1] - f.door[1]) < 60)) : [];
      none.clear();
      const ids = new Set(fronts.map((f) => f.building.id));
      for (const p of [...placed.values()]) if (!ids.has(p.id)) drop(p);
    },
    /** Each frame, with you at `me`, and what you're driving (if it's something with a tank). */
    step(dt: number, me: { x: number; z: number }, car: Tanked | undefined, wallet: { cash: number }, god: GodState) {
      const index = o.solids();
      if (index !== filed) {
        // (made afresh, a sector of the map come or gone: they go in the new one)
        filed = index;
        if (index) for (const p of placed.values()) addToIndex(index, p.solids);
      }
      const gone = (f: Front) => isRuined(f.building) || devastated(f.door[0], f.door[1]);
      let next: Front | undefined, off = COMES;
      for (const f of fronts) {
        const d = Math.hypot(f.door[0] - me.x, f.door[1] - me.z), here = placed.get(f.building.id);
        if (here) {
          if (d > GOES || gone(f)) drop(here);
        } else if (d < off && !none.has(f.building.id) && !gone(f)) (next = f), (off = d);
      }
      if (next && index) {
        const f = layForecourt(next, canopies, (x, z) => !o.taken(x, z) && !o.inside(x, z), o.ground, o.taken);
        if (f) put(f);
        else none.add(next.building.id);
      }
      // by a pump, stopped
      const by = car && Math.abs(car.speed) < 0.3 && [...placed.values()].some((f) => f.pumps.some((p) => Math.hypot(p.x - car.x, p.z - car.z) < REACH));
      if (filling && (!by || filling.tank !== car)) {
        const said = settle(filling, wallet, god);
        filling = undefined;
        if (said) o.say(said);
      }
      if (!by || dt <= 0) return;
      filling ??= { tank: car, still: 0, taken: 0, done: false };
      const said = fillUp(filling, car, dt, wallet, god);
      if (said) o.say(said);
    },
  };
}
