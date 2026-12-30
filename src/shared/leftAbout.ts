/**
 * What's about to be had, the same in every game on a server (sharedWorld.ts carries it): the bicycles, boats and aircraft
 * where whoever last had them left them, gone from where they were found; the police's and the army's parked vehicles
 * once they're taken; and the packets, weapons and money that have been picked up. Shared by the web game and the native
 * ports. (Cars are each player's own, or whoever's near: sharedCars.ts.)
 */
import type { Parked, createAirport } from "../air/airport";
import type { Aircraft } from "../air/flight";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import { BOATS, type BoatKind } from "../boats/boat";
import type { Boats } from "../boats/boatSystem";
import type { createLoot } from "../game/loot";
import type { createRobberies } from "../game/robbery";
import type { createParked } from "../player/parkedForces";
import { type Kind, newName, numbers, round } from "./sharedWorld";

/** A bicycle, a motorbike or a BMX, as both games keep them: not seen while it's ridden. */
export type Bike = { x: number; z: number; heading: number; mesh: { visible: boolean; userData: Record<string, unknown> }; motor?: boolean; bmx?: boolean; key?: string; home?: { x: number; z: number }; slide?: unknown };
export type LeftHost<B extends Bike> = {
  bikes: () => B[];
  /** What it's painted; one put there; and one taken away. */
  bikeColour: (b: B) => number;
  putBike: (kind: "bike" | "motorbike" | "bmx", x: number, z: number, heading: number, colour: number) => B;
  dropBike: (b: B) => void;
  boats: () => Boats | undefined;
  /** The boat you're in, or -1; and the aircraft you're flying. */
  boating: () => number;
  airport: () => ReturnType<typeof createAirport> | undefined;
  flying: () => Aircraft | undefined;
  forces: () => ReturnType<typeof createParked> | undefined;
  loot: () => ReturnType<typeof createLoot> | undefined;
  robberies: ReturnType<typeof createRobberies>;
  /** Whether there's anyone else about: with nobody, what's taken comes back as it does playing alone. */
  others: () => boolean;
};

const BIKES = ["bike", "motorbike", "bmx"] as const, BOAT_KINDS = Object.keys(BOATS) as BoatKind[], PLANES = Object.keys(AIRCRAFT) as AircraftKind[];
const BACK = 600; // seconds after which another of what was taken may be stood there again
const MOVED = 1.5; // metres
type News = ReturnType<Kind["news"]>;

/** Things that are left about, told of as they're taken and left: `of` is what one's known by here. */
function lying<T extends object>(value: (t: T) => number[]) {
  const names = new Map<T, string>(), said = new Map<T, number[]>();
  return {
    names,
    /** `there`: those lying about now, but for those where they were found. What's new of them. */
    news(there: readonly T[]): News {
      const out: News = [], now = new Set(there);
      for (const [t, name] of names) if (!now.has(t)) out.push([name, null]), names.delete(t), said.delete(t);
      for (const t of there) {
        const v = value(t), had = said.get(t);
        // (a boat rides at its mooring: it's not told of again for that)
        if (had && Math.hypot(v[0] - had[0], v[1] - had[1]) < MOVED && v.slice(3).every((x, i) => x === had[i + 3])) continue;
        if (!names.has(t)) names.set(t, newName());
        said.set(t, v);
        out.push([names.get(t)!, v]);
      }
      return out;
    },
    find: (name: string): T | undefined => [...names].find(([, n]) => n === name)?.[0],
    /** One another player's left. */
    put(t: T, name: string) {
      names.set(t, name);
      said.set(t, value(t));
    },
    let(t: T) {
      names.delete(t);
      said.delete(t);
    },
  };
}

export function leftAbout<B extends Bike>(o: LeftHost<B>): { kinds: Record<string, Kind>; /** Whether the bike of that key has been taken from where it's kept. */ bikeGone: (key: string) => boolean } {
  const bikesGone = new Set<string>(), boatsOut = new Set<object>(), flown = new Set<Aircraft>();
  const news = { bikes: [] as string[], boats: [] as string[], planes: [] as string[] };
  const atHome = (b: B) => !!b.key && !!b.home && b.x === b.home.x && b.z === b.home.z;
  const bikes = lying<B>((b) => [round(b.x), round(b.z), round(b.heading), b.motor ? 1 : b.bmx ? 2 : 0, o.bikeColour(b)]);
  type Entry = Boats["list"][number];
  const boats = lying<Entry>((e) => [round(e.boat.x), round(e.boat.z), round(e.boat.heading), BOAT_KINDS.indexOf(e.boat.kind)]);
  const planes = lying<Parked>(({ craft: c }) => [round(c.x), round(c.z), round(c.heading), round(c.y), PLANES.indexOf(c.kind), c.wrecked ? 1 : 0]);
  const slotOf = (f: Parked) => o.airport()?.parkingSlots.findIndex((s) => Math.hypot(s.x - f.craft.x, s.z - f.craft.z) < 2) ?? -1;
  const moneyOf = new Map<object, string>();

  const seeBikes = () => {
    const about: B[] = [];
    for (const b of o.bikes()) {
      if (atHome(b) && b.mesh.visible) continue;
      if (b.key && !bikesGone.has(b.key)) bikesGone.add(b.key), news.bikes.push(b.key);
      if (b.mesh.visible && !atHome(b) && !b.slide) about.push(b);
      else if (b.mesh.visible && b.slide && bikes.names.has(b)) about.push(b);
    }
    return about;
  };
  const seeBoats = () => {
    const all = o.boats()?.list ?? [], mine = o.boating(), about: Entry[] = [];
    all.forEach((e, i) => {
      if (e.taken) return;
      if (i === mine && !boatsOut.has(e)) {
        boatsOut.add(e);
        if (e.mooring >= 0) news.boats.push(String(e.mooring));
      }
      if (i !== mine && (e.mooring < 0 || boatsOut.has(e))) about.push(e);
    });
    return about;
  };
  const seePlanes = () => {
    const mine = o.flying(), about: Parked[] = [];
    for (const f of o.airport()?.fleet ?? []) {
      const c = f.craft, slot = flown.has(c) ? -1 : slotOf(f);
      if (c === mine || c.wrecked) {
        if (!flown.has(c)) {
          flown.add(c);
          // (from where it stood when it was last seen)
          if (slot >= 0) news.planes.push(String(slot));
        }
        if (c === mine) continue;
      }
      if (slot >= 0 || !(c.grounded || c.wrecked)) continue;
      about.push(f);
    }
    return about;
  };

  const kinds: Record<string, Kind> = {
    bikeGone: {
      news: () => (seeBikes(), news.bikes.splice(0).map((k) => [k, 1])),
      put(key) {
        bikesGone.add(key);
        const b = o.bikes().find((x) => x.key === key && atHome(x) && x.mesh.visible);
        if (b) o.dropBike(b);
        return true;
      },
    },
    // [x, z, its way, which kind, its paint]
    bike: {
      within: 500,
      place: [0, 1],
      news: () => bikes.news(seeBikes()),
      put(name, value) {
        const had = bikes.find(name), v = numbers(value, 5), kind = v && BIKES[v[3]];
        if (had) bikes.let(had), o.dropBike(had);
        if (v && kind) bikes.put(o.putBike(kind, v[0], v[1], v[2], v[4]), name);
        return true;
      },
    },
    boatGone: {
      news: () => (seeBoats(), news.boats.splice(0).map((k) => [k, 1])),
      put(name) {
        const e = o.boats()?.list.find((x) => x.mooring === Number(name));
        if (e && !boatsOut.has(e)) e.taken = true;
        return !!e;
      },
    },
    // [x, z, its way, which kind]
    boat: {
      within: 1500,
      place: [0, 1],
      news: () => boats.news(seeBoats()),
      put(name, value) {
        const had = boats.find(name), v = numbers(value, 4), kind = v && BOAT_KINDS[v[3]], all = o.boats();
        if (!all) return false;
        if (had && v && had.boat.kind === kind) return Object.assign(had.boat, { x: v[0], z: v[1], heading: v[2], speed: 0 }), boats.put(had, name), true;
        if (had) boats.let(had), (had.taken = true);
        if (v && kind) boats.put(all.left(kind, v[0], v[1], v[2]), name);
        return true;
      },
    },
    planeGone: {
      // (another's brought out to it in time, and that may be taken too)
      news: () => (seePlanes(), news.planes.splice(0).map((k) => [k, newName()])),
      put(name, _, ago) {
        const port = o.airport(), f = port?.fleet.find((x) => !flown.has(x.craft) && slotOf(x) === Number(name));
        if (f && ago < BACK) port!.gone(f);
        return !!port;
      },
    },
    // [x, z, its way, height, which kind, wrecked or not]
    plane: {
      within: 3000,
      place: [0, 1],
      news: () => planes.news(seePlanes()),
      put(name, value, ago) {
        const port = o.airport(), v = numbers(value, 6), kind = v && PLANES[v[4]], had = planes.find(name);
        if (!port) return false;
        if (had && v && v[5] && !had.craft.wrecked) return (had.craft.wrecked = true), planes.put(had, name), true;
        if (had) planes.let(had), port.gone(had);
        if (!v || !kind || (v[5] && ago > 60)) return true; // (a wreck's cleared away after a minute)
        // (a bomb wrecks the same ones in every game: that's this one, not another on top of it)
        const same = port.fleet.find((x) => x.craft.kind === kind && x.craft !== o.flying() && Math.hypot(x.craft.x - v[0], x.craft.z - v[1]) < MOVED);
        const f = same ?? port.left(kind, v[0], v[3], v[1], v[2]);
        flown.add(f.craft);
        if (v[5]) f.craft.wrecked = true;
        planes.put(f, name);
        return true;
      },
    },
    parked: {
      news: () => (o.forces()?.news() ?? []).map((k) => (o.others() && o.forces()!.gone(k, BACK), [k, newName()])),
      put(key, _, ago) {
        const forces = o.forces();
        if (ago < BACK) forces?.gone(key, BACK - ago);
        return !!forces;
      },
    },
    loot: {
      news: () => (o.loot()?.news() ?? []).map((k) => [k, 1]),
      put(key) {
        o.loot()?.gone(key);
        return !!o.loot();
      },
    },
    // the tills robbed: when, in the game's own minutes
    till: {
      news: () => o.robberies.news(),
      put(name, value) {
        if (typeof value === "number") o.robberies.emptied(name, value);
        return true;
      },
      forget: () => o.robberies.restore(undefined),
    },
    // money dropped: [x, z, how much]
    money: {
      within: 400,
      place: [0, 1],
      news() {
        const out: News = [];
        for (const d of o.loot()?.cashDrops ?? []) {
          if ((d as { key?: string }).key) continue;
          const name = moneyOf.get(d);
          if (d.taken) {
            if (name) out.push([name, null]), moneyOf.delete(d);
          } else if (!name) {
            const n = newName();
            moneyOf.set(d, n);
            out.push([n, [round(d.x), round(d.z), d.amount]]);
          }
        }
        return out;
      },
      put(name, value) {
        const loot = o.loot(), had = [...moneyOf].find(([, n]) => n === name)?.[0] as { taken: boolean } | undefined, v = numbers(value, 3);
        if (!loot) return false;
        if (had && value === null) (had.taken = true), moneyOf.delete(had);
        if (!had && v && v[2] > 0 && v[2] <= 1000) {
          const d = { x: v[0], z: v[1], amount: Math.round(v[2]), taken: false };
          loot.cashDrops.push(d);
          moneyOf.set(d, name);
        }
        return true;
      },
    },
  };
  return { kinds, bikeGone: (key) => bikesGone.has(key) };
}
