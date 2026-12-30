import { bikesByRoad } from "../items/bikes";
import type { Road } from "../world/roads";
import type { createLoose, Placed } from "./loose";
import { type CarKind, sizeOf } from "./carKinds";

/**
 * Police cars stood at the kerb in the towns, and the army's vehicles on the airfields' aprons: nobody in them, and yours
 * for the taking. The same places every time.
 */
export type Post = Placed & { key: string };
type Named = { name: string; x: number; z: number; kind: string };

const TOWNS: Record<string, { cars: number; within: number }> = { city: { cars: 6, within: 1100 }, town: { cars: 3, within: 650 }, village: { cars: 1, within: 350 } };
const VILLAGES = 4; // one village in this many has one
const KERB = 0.3; // metres past the edge of the road their middle is: two wheels up on the kerb, out of the traffic's way
const APART = 45;

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return (Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296;
};

export function policePosts(roads: Road[], places: readonly Named[]): Post[] {
  const towns = places.filter((p) => TOWNS[p.kind] && (p.kind !== "village" || hash(p.name) < 1 / VILLAGES));
  if (!towns.length) return [];
  const found = towns.map(() => [] as (Post & { order: number })[]);
  for (const b of bikesByRoad(roads.filter((r) => !r.bridge && r.width >= 5), 4, 71, KERB)) {
    let best = -1, bestD = Infinity;
    towns.forEach((t, k) => {
      const d = Math.hypot(t.x - b.x, t.z - b.z);
      if (d < TOWNS[t.kind].within && d < bestD) (bestD = d), (best = k);
    });
    // (nearer the middle of it, more often)
    if (best >= 0) found[best].push({ key: `police:${b.key}`, kind: "police", x: b.x, z: b.z, heading: b.heading, order: hash(b.key) + bestD / TOWNS[towns[best].kind].within });
  }
  return found.flatMap((all, k) => {
    const out: Post[] = [];
    for (const { order: _, ...p } of all.sort((a, b) => a.order - b.order)) {
      if (out.length >= TOWNS[towns[k].kind].cars) break;
      if (out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= APART)) out.push(p);
    }
    return out;
  });
}

const BASE = 4000; // metres: aprons this near each other are one airfield's
const LINE_UP: CarKind[] = ["jeep", "tank", "apc", "jeep", "jeep", "apc", "tank", "jeep"];
const EDGE = 9, GAP = 11, CLEAR_OF_PLANES = 17;

const areaOf = (p: number[]) => {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a) / 2;
};
const inside = (p: number[], x: number, z: number) => {
  let is = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) is = !is;
  return is;
};

/** On the `aprons`, along their edges, facing in, and clear of the aircraft stood at `planes`. A civil airport has them only if the map has nowhere else. */
export function armyPosts(aprons: readonly number[][], places: readonly Named[], planes: readonly { x: number; z: number }[]): Post[] {
  const middle = (p: number[]) => {
    let x = 0, z = 0;
    for (let i = 0; i < p.length; i += 2) (x += p[i]), (z += p[i + 1]);
    return { x: (x * 2) / p.length, z: (z * 2) / p.length };
  };
  const fields = places.filter((p) => p.kind === "aerodrome");
  const civil = (p: number[]) => {
    const m = middle(p), near = fields.map((f) => ({ f, d: Math.hypot(f.x - m.x, f.z - m.z) })).filter((n) => n.d < BASE).sort((a, b) => a.d - b.d)[0];
    return !!near && /airport|maes awyr/i.test(near.f.name) && !/\bRAF\b/.test(near.f.name); // (RAF y Fali is Maes Awyr Môn too)
  };
  const big = aprons.filter((a) => areaOf(a) > 2500), forces = big.filter((a) => !civil(a));
  const bases: { x: number; z: number; count: number }[] = [], out: Post[] = [];
  for (const apron of [...(forces.length ? forces : big)].sort((a, b) => areaOf(b) - areaOf(a))) {
    const m = middle(apron);
    let base = bases.find((b) => Math.hypot(b.x - m.x, b.z - m.z) < BASE);
    if (!base) bases.push((base = { ...m, count: 0 }));
    let here = 0;
    for (let i = 0; i < apron.length && here < 5 && base.count < LINE_UP.length; i += 2) {
      const ax = apron[i], az = apron[i + 1], bx = apron[(i + 2) % apron.length], bz = apron[(i + 3) % apron.length], len = Math.hypot(bx - ax, bz - az);
      if (len < 24) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, side = inside(apron, (ax + bx) / 2 - uz * 2, (az + bz) / 2 + ux * 2) ? 1 : -1, nx = -uz * side, nz = ux * side;
      for (let d = 12; d < len - 12 && here < 5 && base.count < LINE_UP.length; d += GAP) {
        const x = ax + ux * d + nx * EDGE, z = az + uz * d + nz * EDGE, kind = LINE_UP[base.count], { length, width } = sizeOf(kind), l = length / 2 + 0.5, w = width / 2 + 0.5;
        if (![[l, w], [l, -w], [-l, w], [-l, -w]].every(([f, r]) => inside(apron, x + nx * f + ux * r, z + nz * f + uz * r))) continue;
        if (planes.some((p) => Math.hypot(p.x - x, p.z - z) < CLEAR_OF_PLANES) || out.some((p) => Math.hypot(p.x - x, p.z - z) < GAP - 1)) continue;
        out.push({ key: `army:${Math.round(x)},${Math.round(z)}`, kind, x, z, heading: Math.atan2(-nx, -nz) });
        base.count++;
        here++;
      }
    }
  }
  return out;
}

const COMES = 340, GOES = 420; // metres: put there when you're this near, taken in again past this
const BACK = 700; // and one that's been taken or wrecked is there again once you've been this far from it

/** The `posts` near you kept stood there. `fits`: whether there's room and it's level, once the place is loaded. */
export function createParked(loose: Pick<ReturnType<typeof createLoose>, "list" | "put" | "gone">, fits: (p: Post) => boolean) {
  let posts: Post[] = [], next = 0;
  // (each till so many seconds from now, at the soonest)
  const used = new Map<string, number>(), news: string[] = [];
  let time = 0;
  const use = (place: string) => void (used.has(place) || (used.set(place, 0), news.push(place)));
  return {
    set(all: Post[]) {
      posts = all;
      next = 0;
    },
    posts: (): readonly Post[] => posts,
    step(dt: number, me: { x: number; z: number }) {
      time += dt;
      const stood = new Map<string, ReturnType<typeof loose.list>[number]>();
      for (const l of loose.list()) {
        if (!l.place) continue;
        // (moved, or knocked about: no longer parked there, and cleared away as anything else left about)
        if (l.age > 0.5 && (l.damage > 0 || l.burnt || l.vx || l.vz || l.air || l.look.battered)) {
          use(l.place);
          l.place = undefined;
        } else stood.set(l.place, l);
      }
      if ((next -= dt) > 0) return;
      next = 0.4;
      for (const p of posts) {
        const d = Math.hypot(p.x - me.x, p.z - me.z), there = stood.get(p.key);
        if (there) {
          if (d > GOES) loose.gone(there);
        } else if (used.has(p.key)) {
          if (d > BACK && time > used.get(p.key)!) used.delete(p.key);
        } else if (d < COMES && fits(p)) loose.put({ ...p, place: p.key });
      }
    },
    /** That one's been taken. */
    taken(place: string | undefined) {
      if (place) use(place);
    },
    /** Those taken or knocked about here since it was last asked; and one taken (perhaps in another player's game), not
     * to be there again for `seconds`. */
    news: () => news.splice(0),
    gone(place: string, seconds: number) {
      used.set(place, time + seconds);
      const l = loose.list().find((x) => x.place === place);
      if (l) loose.gone(l);
    },
    clear() {
      used.clear();
      next = 0;
    },
  };
}
