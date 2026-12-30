/**
 * The same people, officers and traffic for everyone near each other. Each of them is run by one player's game at a time,
 * and that game tells the rest where they are and how; the others follow. Whoever does something to one that's not theirs
 * (shoots them, frightens them, talks to them, touches the car) has the running of them from then on, and so does
 * whoever's left near them when the one that ran them goes. Told apart by a number that's the same in every game: the
 * town's people are the same people everywhere (made from the same seeds), an officer and a car are given theirs when
 * they're first told of. The more times one's changed hands the newer the word of it; between equals, whoever's been on
 * the server longest has it.
 */
import { BURNS } from "../combat/ablaze";
import { type Aloft, kindOf } from "../combat/response";
import type { Actor } from "../npc/behaviour";
import { calmDown, sendFar } from "../npc/behaviour";
import { type PedestrianPose, type WalkGraph, pedestrianPoseInto, stranded } from "../npc/pedestrians";
import { newRagdoll } from "../npc/ragdoll";
import type { Vehicle } from "../npc/traffic";
import type { TrafficPose } from "../npc/trafficSystem";
import { CAR_KINDS, type CarKind } from "../player/carKinds";
import type { Together } from "./together";

export type StreetSeen = {
  /** Where the rest are measured from, metres. */
  o: [number, number];
  /** People, PERSON numbers each: which, times changed hands, x and z (tenths of a metre), facing (hundredths), health, FLAGS. */
  p: number[];
  /** Those of them who are down, DOWN numbers each: which, how they're flying (tenths of m/s), lying, and what's off them. */
  d?: number[];
  /** Cars, CAR numbers each: which, times changed hands, x, z, facing, speed (tenths of m/s), kind, colour. */
  c?: number[];
  /** Cars and people that were here lately, and have been taken away. */
  g?: number[];
  /** The aircraft sent after them, AIR numbers each: which of theirs (response.ts), x, height and z, facing and rolled over. */
  a?: number[];
};
const PERSON = 7, DOWN = 6, CAR = 8, AIR = 6;
const UNHURT = 1e6; // the health told of someone nothing hurts (who may have none)
const FLAG = { down: 1, police: 2, aims: 4, below: 8, post: 16, busy: 32, alight: 1024 }, SERVICE = 64, GUN = 256; // (two bits each)
const SERVICES = [undefined, "swat", "army", "raf"] as const, GUNS = [undefined, "pistol", "carbine", "assault_rifle"] as const;
const KINDS = Object.keys(CAR_KINDS) as CarKind[];
/** The named characters' numbers, those stood at a base, and officers and cars, from here on. */
const NAMED = 10_000, OTHERS = 100_000;
export const POSTED = 20_000;

const NEAR = 220, RUN = 260; // metres from someone else that they're told of; and from you, further than which you aren't running them
const PEOPLE = 110, CARS = 40, TAKEN = 60; // the most told of
const KEPT = 3; // seconds one that's gone is told of
const NEARER = 0.6, AWAY = 80; // the share of its owner's distance that makes one yours, and how far off they have to be

type Stood = { x: number; z: number; heading: number };
export type StreetGame = {
  /** Where you are. */
  you: { x: number; z: number };
  /** The town's people first, then the named ones, then whoever's in uniform. */
  actors: Actor[];
  town: number;
  named: number;
  graph: WalkGraph;
  nearest: (x: number, z: number) => number | undefined;
  /** Those who are walked, if that's not all of them. */
  walked?: () => readonly Actor[];
  /** The dealers' corners. */
  corners: Map<number, Stood>;
  /** Another's officer stood here (false: no room), or gone. */
  join(a: Actor): boolean;
  leave(a: Actor): void;
  /** Whether they're down in an underpass; and put there. */
  under?: { below(a: Actor, x: number, z: number): boolean; put(a: Actor, below: boolean): void };
  /** What's been sent up after you. */
  aircraft?: () => readonly Aloft[];
  /** One that's another's to run has lost `harm`, or limbs. */
  hurt?(a: Actor, stood: Stood, harm: number, off: number): void;
  traffic?: {
    vehicles: Vehicle[];
    poses(): TrafficPose[];
    /** Taken out of the traffic since this was last emptied. */
    taken: number[];
    join(v: Vehicle, at: TrafficPose): boolean;
    remove(i: number, quiet?: boolean): void;
    /** On along the road from where it is, driven by this game: false if there's no road there. */
    adopt(v: Vehicle): boolean;
  };
};

const whole = (v: unknown, each: number, most: number): number[] =>
  Array.isArray(v) && v.length % each === 0 && v.length <= each * most && v.every((x) => Number.isInteger(x) && Math.abs(x) <= 2 ** 31) ? (v as number[]) : [];
/** What another game says of the street: nothing taken on trust. */
export function streetFrom(raw: unknown): StreetSeen | undefined {
  const s = raw as Partial<Record<keyof StreetSeen, unknown>> | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.o) || s.o.length !== 2 || !s.o.every((x) => typeof x === "number" && Math.abs(x) <= 1e6)) return undefined;
  return { o: [s.o[0], s.o[1]], p: whole(s.p, PERSON, PEOPLE), d: whole(s.d, DOWN, PEOPLE), c: whole(s.c, CAR, CARS), g: whole(s.g, 1, TAKEN), a: whole(s.a, AIR, 6) };
}

/** Someone else's street, as it's heard: on the way from `a` to `b`, `k` of the way there; and where their map is on yours. */
export type StreetHeard = { a?: StreetSeen; b: StreetSeen; k: number; x: number; z: number };

const at = new WeakMap<number[], Map<number, number>>();
/** Where in a list each one is, by its number. */
const placesIn = (list: number[], each: number): Map<number, number> => {
  let m = at.get(list);
  if (!m) {
    at.set(list, (m = new Map()));
    for (let k = 0; k < list.length; k += each) m.set(list[k], k);
  }
  return m;
};
/** What's off a body, a bit for each limb. */
const offOf = (a: Actor) => a.down?.rag?.off?.reduce((bits: number, piece, l) => (piece ? bits | (1 << l) : bits), 0) ?? 0;
const newNumber = () => OTHERS + Math.floor(Math.random() * (2 ** 31 - OTHERS));
const mixAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

type Word = { by: string; came: number; list: number[]; k: number; times: number; street: StreetHeard };
type Telling = ReturnType<Together["here"]>;
type Followed<T> = { of: T; by: string; times: number };
type Person = Followed<Actor> & { health: number; down: boolean; off: number };

export function createStreet(o: { others: Pick<Together, "here" | "me">; game: () => StreetGame | undefined }) {
  let clock = 0, was: Actor[] | undefined, stamp: (StreetSeen | undefined)[] = [];
  const people = new Map<number, Person>(), cars = new Map<number, Followed<Vehicle>>();
  /** How many times each of the people has changed hands. */
  const times = new Map<number, number>();
  /** Those of yours the others were last told of. */
  let told = new Set<number>();
  const gone = new Map<number, number>(), pose = { x: 0, z: 0, heading: 0, fallen: 0 } as PedestrianPose;

  const numberOf = (g: StreetGame, a: Actor, i: number) => (i < g.town ? i : i < g.town + g.named ? NAMED + i - g.town : (a.id ??= newNumber()));
  const find = (g: StreetGame, id: number): Actor | undefined => {
    if (id < NAMED) return id < g.town ? g.actors[id] : undefined;
    if (id < POSTED) return id - NAMED < g.named ? g.actors[g.town + id - NAMED] : undefined;
    for (let i = g.town + g.named; i < g.actors.length; i++) if (g.actors[i].id === id) return g.actors[i];
    return undefined;
  };
  /** Left to themselves, from where they are. */
  const calm = (g: StreetGame, a: Actor) => {
    const corner = g.corners.get(g.actors.indexOf(a));
    if (corner && a.free && Math.hypot(corner.x - a.free.x, corner.z - a.free.z) < 3) a.free = { ...corner };
    else calmDown(a, g.graph, g.nearest);
  };
  /** This game's to run from now on. */
  const mine = (g: StreetGame, a: Actor, held = false) => {
    delete a.theirs;
    if (a.down) {
      if (a.health > 0 && a.down.lasts === Infinity) a.down.lasts = a.down.elapsed + 2;
    } else if (a.police) a.mood = "chase";
    else if (!a.mood && !held) calm(g, a);
  };
  const forget = () => (people.clear(), cars.clear(), times.clear(), gone.clear(), told.clear(), (stamp = []));

  /** Whether `a` has been on the server longer than `b`. */
  const before = (a: { came: number; by: string }, b: { came: number; by: string }) => a.came < b.came || (a.came === b.came && a.by < b.by);
  const you = () => ({ came: o.others.me()?.came ?? Infinity, by: o.others.me()?.key ?? "" });

  /** The newest word of each, from whoever's telling. */
  const newest = (which: "p" | "c", each: number, telling: Telling): Map<number, Word> => {
    const out = new Map<number, Word>();
    for (const t of telling) {
      const street = t.street!, list = street.b[which] ?? [];
      for (let k = 0; k < list.length; k += each) {
        const id = list[k], w: Word = { by: t.key, came: t.came, list, k, times: list[k + 1], street }, best = out.get(id);
        if (!best || w.times > best.times || (w.times === best.times && before(w, best))) out.set(id, w);
      }
    }
    return out;
  };

  const hearPeople = (g: StreetGame, telling: Telling) => {
    const word = newest("p", PERSON, telling), me = you();
    for (const [id, w] of word) {
      const { list, k } = w, health = list[k + 5] >= UNHURT ? Infinity : list[k + 5], flags = list[k + 6];
      let f = people.get(id), a = f?.of ?? find(g, id);
      const had = times.get(id) ?? 0;
      if (a && !f) {
        // (yours: is theirs the newer word? One that's nowhere near anyone else here is theirs for the asking)
        if (gone.has(id) || (told.has(id) && (w.times < had || (w.times === had && before(me, w))))) continue;
        // (dead is dead, whoever says otherwise)
        if (told.has(id) && a.health <= 0 && health > 0) {
          times.set(id, w.times + 1);
          continue;
        }
      }
      const t = w.street, x = list[k + 2] / 10 + t.b.o[0] + t.x, z = list[k + 3] / 10 + t.b.o[1] + t.z, heading = list[k + 4] / 100;
      if (!a) {
        if (!(flags & FLAG.police) || id < POSTED) continue;
        a = { from: 0, to: 0, t: 0, speed: 1.4, seed: id, id, health, police: true, service: SERVICES[(flags / SERVICE) & 3], free: { x, z, heading }, theirs: { by: w.by } };
        if (!g.join(a)) continue;
      }
      const stood = pedestrianPoseInto(a, g.graph, { x: 0, z: 0, heading: 0, fallen: 0 } as PedestrianPose), here = Math.hypot(stood.x - x, stood.z - z) < 30;
      if (!f) {
        people.set(id, (f = { of: a, by: w.by, times: w.times, health: a.health, down: false, off: 0 }));
        for (const key of ["mood", "moodLeft", "readyAt"] as const) delete a[key];
        if (a.down) f.down = !!(flags & FLAG.down);
      }
      a.theirs = { by: w.by };
      f.by = w.by;
      f.times = w.times;
      times.set(id, Math.max(w.times, had));
      a.gun = GUNS[(flags / GUN) & 3];
      a.aims = !!(flags & FLAG.aims);
      if (flags & FLAG.alight) (a.alight ??= { left: 0 }).left = BURNS.lasts;
      else if (a.alight) a.alight.left = 0;
      if (flags & FLAG.post) a.post ??= { x, z };
      if (g.under && g.under.below(a, x, z) !== !!(flags & FLAG.below)) g.under.put(a, !!(flags & FLAG.below));
      const lost = f.health - health, dl = t.b.d ?? [], d = flags & FLAG.down ? placesIn(dl, DOWN).get(id) : undefined;
      if (d !== undefined) {
        const [vx, vy, vz] = [dl[d + 1] / 10, dl[d + 2] / 10, dl[d + 3] / 10], still = Math.hypot(vx, vz) < 0.3;
        if (!a.down) {
          const rag = newRagdoll(x, 0, z, { x: vx, y: vy, z: vz }, id);
          if (still) rag.heading = dl[d + 4] / 100;
          a.down = { x, z, heading, elapsed: 0, lasts: Infinity, rag };
          delete a.free;
        }
        a.down.lasts = Infinity;
        const off = dl[d + 5], more = off & ~f.off;
        a.health = health;
        if (here ? lost > 0 || more : more) g.hurt?.(a, { x, z, heading: stood.heading }, here ? Math.max(0, lost) : 0, off);
        f.off = off | offOf(a);
      } else {
        if (a.down) delete a.down, (f.off = 0);
        a.free ??= { x, z, heading };
        a.health = health;
        if (here && lost > 0 && !(flags & FLAG.alight)) g.hurt?.(a, stood, lost, 0); // (burning's no bleeding)
      }
      f.down = !!a.down;
      f.health = health;
    }
    for (const [id, f] of people) {
      if (word.has(id)) continue;
      people.delete(id);
      const sent = telling.some((t) => t.key === f.by && t.street!.b.g?.includes(id));
      mine(g, f.of);
      if (sent && f.of.police) g.leave(f.of);
      else if (sent) sendFar(f.of, g.graph, g.you);
    }
  };

  const hearCars = (g: StreetGame, telling: Telling) => {
    const { traffic } = g;
    if (!traffic) return;
    const word = newest("c", CAR, telling), me = you();
    // (taken, whoever it was running them)
    const taken = new Set(telling.flatMap((t) => t.street!.b.g ?? []));
    for (let i = traffic.vehicles.length - 1; i >= 0; i--) {
      const { id } = traffic.vehicles[i];
      if (id !== undefined && taken.has(id)) traffic.remove(i, true), cars.delete(id);
    }
    for (const [id, w] of word) {
      if (gone.has(id) || taken.has(id)) continue;
      const { list, k } = w;
      let f = cars.get(id);
      const kind = KINDS[list[k + 6]], v = f?.of ?? traffic.vehicles.find((x) => x.id === id);
      if (!kind) continue;
      if (v && !f && (w.times < (v.times ?? 0) || (w.times === (v.times ?? 0) && before(me, w)))) continue;
      const t = w.street;
      const theirs = { by: w.by, x: list[k + 2] / 10 + t.b.o[0] + t.x, z: list[k + 3] / 10 + t.b.o[1] + t.z, heading: list[k + 4] / 100 };
      if (!f) {
        const it: Vehicle = v ?? { id, from: 0, to: 0, along: 0, speed: 0, parked: 0, kind, colour: list[k + 7] };
        it.theirs = theirs;
        it.parked = 0;
        delete it.off;
        if (!v && !traffic.join(it, theirs)) continue;
        cars.set(id, (f = { of: it, by: w.by, times: w.times }));
      }
      f.of.theirs!.by = f.by = w.by;
      f.of.times = f.times = w.times;
      f.of.speed = list[k + 5] / 10;
    }
    for (const [id, f] of cars) {
      if (word.has(id)) continue;
      cars.delete(id);
      const i = traffic.vehicles.indexOf(f.of);
      if (i >= 0 && !traffic.adopt(f.of)) traffic.remove(i, true);
    }
  };

  return {
    /** Everyone where they are now: before this game's own people and traffic are moved on. */
    step(dt: number) {
      clock += dt;
      const g = o.game();
      if (!g || g.actors !== was) {
        forget();
        was = g?.actors;
        if (!g) return;
      }
      for (const [id, until] of gone) if (clock > until) gone.delete(id);
      for (const id of g.traffic?.taken.splice(0) ?? []) gone.set(id, clock + KEPT), cars.delete(id);
      const here = o.others.here(), telling = here.filter((t) => t.street), byKey = new Map(here.map((t) => [t.key, t]));
      // (from where they were when they told of them: they're seen a moment later, and may have been elsewhere)
      const dist = ({ street: t, now: { at } }: (typeof here)[number], x: number, z: number) => (t ? Math.hypot(t.b.o[0] + t.x - x, t.b.o[1] + t.z - z) : Math.hypot(at[0] - x, at[2] - z));

      // what's been done here to those that aren't yours: they're yours now
      for (const [id, f] of people) {
        const a = f.of, them = byKey.get(f.by), p = a.free;
        const done = a.theirs?.taken || a.mood !== undefined || a.health < f.health || (!!a.down && !f.down) || (f.down && !!(offOf(a) & ~f.off));
        // (or you're the one that's near them, and whoever has them isn't)
        const left = !done && p && !a.police && them && !f.down && dist(them, p.x, p.z) > AWAY && Math.hypot(g.you.x - p.x, g.you.z - p.z) < NEARER * Math.min(...here.map((t) => dist(t, p.x, p.z)))
          && !((them.street?.b.p[(placesIn(them.street.b.p, PERSON).get(id) ?? -PERSON) + 6] ?? 0) & FLAG.busy);
        if (!done && !left) continue;
        people.delete(id);
        times.set(id, Math.max(f.times, times.get(id) ?? 0) + 1);
        mine(g, a, a.theirs?.taken);
      }
      for (const [id, f] of cars) {
        const v = f.of, them = byKey.get(f.by), p = v.theirs!;
        const left = them && dist(them, p.x, p.z) > AWAY && Math.hypot(g.you.x - p.x, g.you.z - p.z) < NEARER * Math.min(...here.map((t) => dist(t, p.x, p.z)));
        if (!v.parked && !v.off && !left) continue;
        cars.delete(id);
        v.times = f.times + 1;
        const { parked } = v;
        if (g.traffic!.adopt(v)) v.parked = parked;
        else g.traffic!.remove(g.traffic!.vehicles.indexOf(v), true), gone.set(id, clock + KEPT);
      }

      const now = telling.map((t) => t.street!.b);
      if (now.length !== stamp.length || now.some((s, i) => s !== stamp[i])) {
        stamp = now;
        hearPeople(g, telling);
        hearCars(g, telling);
      }

      // on the way from where they were to where they are
      const between = (t: StreetHeard, which: "p" | "c", each: number, id: number): Stood | undefined => {
        const list = t.b[which] ?? [], j = placesIn(list, each).get(id);
        if (j === undefined) return undefined;
        const x = list[j + 2] / 10 + t.b.o[0] + t.x, z = list[j + 3] / 10 + t.b.o[1] + t.z, heading = list[j + 4] / 100;
        const old = t.a?.[which] ?? [], i = t.k < 1 && t.a ? placesIn(old, each).get(id) : undefined;
        if (i === undefined) return { x, z, heading };
        const x0 = old[i + 2] / 10 + t.a!.o[0] + t.x, z0 = old[i + 3] / 10 + t.a!.o[1] + t.z;
        if (Math.hypot(x - x0, z - z0) > 40) return { x, z, heading };
        return { x: x0 + (x - x0) * t.k, z: z0 + (z - z0) * t.k, heading: mixAngle(old[i + 4] / 100, heading, t.k) };
      };
      for (const [id, f] of people) {
        const t = byKey.get(f.by)?.street, s = t && between(t, "p", PERSON, id), a = f.of;
        if (!s) continue;
        if (a.down) {
          const r = a.down.rag;
          if (!r) (a.down.x = s.x), (a.down.z = s.z);
          else {
            // (thrown as they were there; and to where they've come to rest)
            const e = r.settled ? 1 : Math.min(1, 3 * dt);
            (r.x += (s.x - r.x) * e), (r.z += (s.z - r.z) * e);
            (a.down.x = r.x), (a.down.z = r.z);
          }
        } else if (a.free) Object.assign(a.free, s);
        else a.free = s;
      }
      for (const [id, f] of cars) {
        const t = byKey.get(f.by)?.street, s = t && between(t, "c", CAR, id);
        if (s) Object.assign(f.of.theirs!, s);
      }
    },

    /** Those near someone else that this game's running, for the others. */
    tell(): StreetSeen | undefined {
      const g = o.game(), here = o.others.here();
      told.clear();
      if (!g || g.actors !== was || !here.some((t) => Math.hypot(t.now.at[0] - g.you.x, t.now.at[2] - g.you.z) < NEAR + RUN)) return undefined;
      const ox = Math.round(g.you.x), oz = Math.round(g.you.z), dm = (v: number) => Math.round(v * 10);
      const far = (x: number, z: number) => Math.min(...here.map((t) => Math.hypot(t.now.at[0] - x, t.now.at[2] - z)));
      const most = (list: { d: number; n: number[]; down?: number[] }[], n: number) => (list.length > n ? list.sort((a, b) => a.d - b.d).slice(0, n) : list);
      const walked = g.walked && new Set(g.walked()), found: { d: number; n: number[]; down?: number[] }[] = [], driven: { d: number; n: number[] }[] = [];
      g.actors.forEach((a, i) => {
        const named = i >= g.town && i < g.town + g.named;
        if (a.theirs || (walked && !a.police && !named && !walked.has(a)) || stranded(a, g.graph)) return;
        pedestrianPoseInto(a, g.graph, pose);
        if (!named && Math.hypot(pose.x - g.you.x, pose.z - g.you.z) > RUN) return;
        const d = far(pose.x, pose.z);
        if (!named && d > NEAR) return;
        const id = numberOf(g, a, i), { down } = a;
        const flags = (down ? FLAG.down : 0) | (a.police ? FLAG.police : 0) | (a.aims ? FLAG.aims : 0) | (g.under?.below(a, pose.x, pose.z) ? FLAG.below : 0) | (a.post ? FLAG.post : 0) | (a.mood || a.free ? FLAG.busy : 0) | (a.alight ? FLAG.alight : 0)
          | (Math.max(0, SERVICES.indexOf(a.service)) * SERVICE) | (Math.max(0, GUNS.indexOf(a.gun)) * GUN);
        const rag = down?.rag;
        found.push({ d: named ? 0 : d, n: [id, times.get(id) ?? 0, dm(pose.x - ox), dm(pose.z - oz), Math.round(pose.heading * 100), a.health < UNHURT ? Math.round(a.health) : UNHURT, flags],
          ...(down ? { down: [id, dm(rag?.vx ?? 0), dm(rag?.vy ?? 0), dm(rag?.vz ?? 0), Math.round(pose.heading * 100), offOf(a)] } : {}) });
      });
      const at = g.traffic?.poses() ?? [];
      g.traffic?.vehicles.forEach((v, i) => {
        const p = at[i];
        if (v.theirs || !p || Math.hypot(p.x - g.you.x, p.z - g.you.z) > RUN * 1.5) return;
        const d = far(p.x, p.z);
        if (d < NEAR * 1.5) driven.push({ d, n: [(v.id ??= newNumber()), v.times ?? 0, dm(p.x - ox), dm(p.z - oz), Math.round(p.heading * 100), dm(v.speed), Math.max(0, KINDS.indexOf(v.kind ?? "hatchback")), v.colour] });
      });
      const said = most(found, PEOPLE);
      told = new Set(said.map((e) => e.n[0]));
      return { o: [ox, oz], p: said.flatMap((e) => e.n), d: said.flatMap((e) => e.down ?? []), c: most(driven, CARS).flatMap((e) => e.n), g: [...gone.keys()].slice(-TAKEN),
        a: (g.aircraft?.() ?? []).slice(0, 6).flatMap((u) => [u.n, dm(u.x - ox), dm(u.y), dm(u.z - oz), Math.round(u.heading * 100), Math.round(u.roll * 100)]) };
    },

    /** One of the people sent away, there being too many about: the others are told, so they don't keep them. Not from
     * under someone's nose: false. */
    sent(i: number): boolean {
      const g = o.game(), a = g?.actors[i];
      if (!g || !a) return false;
      const p = pedestrianPoseInto(a, g.graph, pose);
      if (o.others.here().some((t) => Math.hypot(t.now.at[0] - p.x, t.now.at[2] - p.z) < 60)) return false;
      gone.set(numberOf(g, a, i), clock + KEPT);
      sendFar(a, g.graph, g.you);
      return true;
    },
    /** What's been sent up after the others, where it is now; `key`: whose. */
    aircraft: (): (Aloft & { key: string })[] => o.others.here().flatMap(({ key, street: t }) => {
      const list = t?.b.a ?? [], old = t?.a?.a ?? [];
      return [...placesIn(list, AIR)].flatMap(([n, j]) => {
        const kind = kindOf(n), i = placesIn(old, AIR).get(n);
        if (!kind || !t) return [];
        const now = { x: list[j + 1] / 10 + t.b.o[0] + t.x, y: list[j + 2] / 10, z: list[j + 3] / 10 + t.b.o[1] + t.z, heading: list[j + 4] / 100, roll: list[j + 5] / 100 };
        if (i === undefined || !t.a) return [{ key, n, kind, ...now }];
        const was = { x: old[i + 1] / 10 + t.a.o[0] + t.x, y: old[i + 2] / 10, z: old[i + 3] / 10 + t.a.o[1] + t.z }, k = Math.hypot(now.x - was.x, now.z - was.z) > 200 ? 1 : t.k, mix = (a: number, b: number) => a + (b - a) * k;
        return [{ key, n, kind, x: mix(was.x, now.x), y: mix(was.y, now.y), z: mix(was.z, now.z), heading: mixAngle(old[i + 4] / 100, now.heading, k), roll: mix(old[i + 5] / 100, now.roll) }];
      });
    }),
    /** How many are being followed: people, and cars. */
    following: () => [people.size, cars.size] as const,
  };
}
export type Street = ReturnType<typeof createStreet>;
