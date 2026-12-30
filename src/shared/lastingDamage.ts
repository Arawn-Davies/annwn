/**
 * The damage that lasts, the same in every game on a server (sharedWorld.ts carries it): the land a nuclear bomb's laid
 * waste, the buildings an earthquake's brought down and the ground it's split, the windows, lampposts, bins and trees
 * broken, what's burning, and the disasters themselves. Shared by the web game and the native ports.
 */
import type { createNuke } from "../combat/nuke";
import type { Building } from "../world/buildings";
import { type Devastation, FRONT_SPEED, devastation, restoreDevastation } from "../world/devastation";
import type { Fire } from "../world/explosions";
import type { Disaster, DisasterKind, createDisasterRun } from "../world/disasters";
import type { streetDamage } from "../world/breakables";
import type { windowDamage } from "../world/impacts";
import { fallen } from "../world/ruins";
import type { CrackAt, createUpheaval } from "../world/upheaval";
import { type Kind, newName, numbers, placeName, round } from "./sharedWorld";

export type DamageHost = {
  street: ReturnType<typeof streetDamage>;
  /** (made again as the buildings are) */
  windows: () => ReturnType<typeof windowDamage>;
  upheaval: ReturnType<typeof createUpheaval>;
  nuke: ReturnType<typeof createNuke>;
  disasters: ReturnType<typeof createDisasterRun>;
  buildings: () => readonly Building[];
  /** What's burning, by this clock, in seconds. */
  fires: () => Fire[];
  now: () => number;
  /** The game's own minutes, that a disaster goes by. */
  minutes: () => number;
  you: () => { x: number; z: number };
};

const DISASTERS: DisasterKind[] = ["surge", "earthquake", "gale"];
const NEAR_QUAKE = 6000; // metres within which someone else's earthquake is worth a word
const APART = 1.5; // metres: two fires nearer than that are the one

export function lastingDamage(o: DamageHost): Record<string, Kind> {
  const bombs = new Map<Devastation, string>(), fires = new WeakSet<Fire>();
  let disaster: Disaster | undefined;
  const down: Building[] = [], cracks: CrackAt[] = [];
  const open = new Set<string>(), ruins = new Map<string, Building>();
  const quakes = () => {
    const n = o.upheaval.news();
    down.push(...n.down), cracks.push(...n.cracks);
  };
  // (what's happened before now is this game's own, or what's saved: a bomb's is told of with the rest)
  o.street.news(), o.street.trees.news(), o.windows().news(), o.upheaval.news();
  return {
    // [x, y, z, how far it reaches]
    nuke: {
      place: [0, 2],
      news() {
        const out: ReturnType<Kind["news"]> = [];
        for (const d of devastation()) {
          if (bombs.has(d) || d.left !== undefined) continue;
          const name = newName();
          bombs.set(d, name);
          out.push([name, [round(d.x), 0, round(d.z), Math.round(d.r)], d.reach / FRONT_SPEED]);
        }
        for (const [d, name] of bombs) {
          if (d.left !== undefined) out.push([name, null]);
          if (d.left !== undefined || !devastation().includes(d)) bombs.delete(d);
        }
        return out;
      },
      put(name, value, ago) {
        const there = [...bombs].find(([, n]) => n === name)?.[0];
        if (value === null) {
          // (put back: all of it is, together)
          if (there) o.nuke.undo(), bombs.clear();
          return true;
        }
        const v = numbers(value, 4);
        if (!v || v[3] <= 0 || there) return true;
        const [x, y, z, r] = v, same = devastation().find((d) => Math.hypot(d.x - x, d.z - z) < 1 && d.left === undefined);
        bombs.set(same ?? (ago * FRONT_SPEED < r ? o.nuke.detonate({ x, y, z }, { r, ago }) : o.nuke.lay(x, z, r)), name);
        return true;
      },
      forget: () => (bombs.clear(), restoreDevastation([])),
    },
    // [which, when it began, how long, how strong, x, z]
    disaster: {
      place: [4, 5],
      news() {
        const d = o.disasters.current();
        if (d === disaster) return [];
        disaster = d;
        if (!d || d.theirs) return [];
        const you = o.you();
        d.at ??= { x: you.x, z: you.z };
        return [["now", [DISASTERS.indexOf(d.kind), round(d.start), round(d.length), d.magnitude ?? 0, Math.round(d.at.x), Math.round(d.at.z)]]];
      },
      put(_, value) {
        const v = numbers(value, 6), kind = v && DISASTERS[v[0]], now = o.minutes();
        if (!v || !kind || v[1] + v[2] <= now || v[2] > 600 || v[3] > 10) return true;
        const you = o.you(), quiet = kind === "earthquake" && Math.hypot(v[4] - you.x, v[5] - you.z) > NEAR_QUAKE;
        // (never started ahead of this game's clock, which would end it there and then)
        o.disasters.start({ kind, start: Math.min(v[1], now), length: v[2], ...(kind === "earthquake" ? { magnitude: v[3] } : {}), at: { x: v[4], z: v[5] }, theirs: true, quiet });
        disaster = o.disasters.current();
        return true;
      },
    },
    // a building down: [x, z] of its first corner. (There's only room for so many: the first's stood up again for the next)
    ruin: {
      place: [0, 1],
      within: 500,
      news() {
        quakes();
        const out: ReturnType<Kind["news"]> = [], still = new Set(fallen().map((b) => b.id));
        for (const [name, b] of ruins) if (!still.has(b.id)) ruins.delete(name), out.push([name, null]);
        for (const b of down.splice(0)) {
          const [x, z] = b.points, name = placeName(x, z);
          if (still.has(b.id)) ruins.set(name, b), out.push([name, [round(x), round(z)]]);
        }
        return out;
      },
      put(name, value, ago) {
        const had = ruins.get(name), v = numbers(value, 2);
        if (!v) return ruins.delete(name), had && o.upheaval.raised(had), true;
        const b = o.buildings().find(({ points: p }) => Math.abs(p[0] - v[0]) < 0.05 && Math.abs(p[1] - v[1]) < 0.05);
        if (!b) return false; // (its square of the map isn't loaded yet)
        o.upheaval.fell(b, ago);
        ruins.set(name, b);
        return true;
      },
    },
    // [x, z, its way, how long, how wide, seed]
    crack: {
      within: 500,
      place: [0, 1],
      news: () => (quakes(), cracks.splice(0)).map((c) => [(open.add(String(c.seed)), String(c.seed)), [round(c.x, 1e4), round(c.z, 1e4), round(c.heading, 1e6), round(c.length, 1e4), round(c.wide, 1e4), c.seed]]),
      put(name, value, ago) {
        const v = Array.isArray(value) && value.length === 6 && value.every((x) => Number.isFinite(x)) ? (value as number[]) : undefined;
        if (open.has(name)) return true;
        open.add(name);
        if (v && v[3] > 0 && v[3] < 200 && v[4] > 0 && v[4] < 6 && v[5] >= 1 && v[5] < 2147483647) o.upheaval.opened({ x: v[0], z: v[1], heading: v[2], length: v[3], wide: v[4], seed: Math.floor(v[5]) }, ago);
        return true;
      },
    },
    // a pane, as the shader has it: its middle, half its width (less than nought: gone), which way it runs, half its height, where it was hit
    pane: {
      within: 150,
      place: [0, 2],
      news: () => o.windows().news().map((p) => [`${placeName(p[0], p[2])}.${Math.round(p[1] * 100)}`, p.map((x) => round(x, 1000))]),
      put(_, value) {
        const v = numbers(value, 8);
        if (v && v[3] && Math.abs(v[3]) < 20 && Math.abs(v[6]) < 20) o.windows().put(v);
        return true;
      },
    },
    // a lamppost, a bin, a bench: [x, z, the way it fell, how far it slid, in pieces or not]
    prop: {
      within: 250,
      place: [0, 1],
      news: () => o.street.news().map(([name, x, z, way, slide, bits]) => [name, [round(x), round(z), round(way), round(slide), bits]]),
      put(name, value, ago) {
        const v = numbers(value, 5);
        if (v) o.street.fell(name, v[0], v[1], v[2], Math.min(8, Math.max(0, v[3])), v[4] === 1, ago);
        return true;
      },
    },
    tree: {
      within: 600,
      place: [0, 1],
      news: () => o.street.trees.news().map(([x, z, yaw]) => [placeName(x, z), [round(x, 1000), round(z, 1000), round(yaw)]]),
      put(_, value, ago) {
        const v = numbers(value, 3);
        if (v) o.street.trees.fell(v[0], v[1], v[2], ago);
        return true;
      },
    },
    // [x, z, y, how big, how many seconds it has left]
    fire: {
      within: 600,
      place: [0, 1],
      news() {
        const now = o.now(), out: ReturnType<Kind["news"]> = [];
        for (const f of o.fires()) {
          if (fires.has(f)) continue;
          fires.add(f);
          if (f.until - now > 2 && !f.car) out.push([newName(), [round(f.x, 10), round(f.z, 10), round(f.y, 10), round(f.size ?? 0), Math.round(f.until - now)]]);
        }
        return out;
      },
      put(_, value, ago) {
        const v = numbers(value, 5);
        if (!v || v[4] <= ago || v[4] > 600 || v[3] < 0 || v[3] > 12) return true;
        const [x, z, y, size, lasts] = v, all = o.fires();
        // (alight here already: what set it off's been seen here as well)
        if (all.some((f) => Math.hypot(f.x - x, f.z - z) < APART) || all.length > 80) return true;
        const f: Fire = { x, y, z, until: o.now() + lasts - ago, ...(size ? { size } : {}) };
        fires.add(f);
        all.push(f);
        return true;
      },
    },
  };
}
