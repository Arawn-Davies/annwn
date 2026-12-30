import type * as THREE from "three";
import type { SoundName } from "../audio/catalogue";
import { type Devastation, FRONT_SPEED, MILE, NUKE_RADIUS, devastate, devastated, devastation, healDevastation, stepDevastation } from "../world/devastation";
import { createExplosions } from "../world/explosions";

/**
 * A nuclear bomb going off: the flash, the sound, the cloud climbing for a minute and more, the ground shaking as the
 * front goes over you, and everyone and everything it reaches gone as it gets there. What it leaves of the land is
 * world/devastation.ts. The web game's and the native games' alike.
 */
type V3 = { x: number; y: number; z: number };
export type Toll = { people: number; vehicles: number };

const FLASH = 0.35, FADE = 3; // seconds of white, and when it's gone
const CLIMBS = 90; // seconds the cloud's fed from below
const PUFFS = 230, EVERY = 0.1, FIREBALL = 45; // how many at once, seconds between them, and how many there are from the first
const LOOKS = 0.2; // seconds between looks at what the front's reached
const SHAKES = 14; // seconds the ground shakes once it's over you

/** What's driven, flown or sailed that a front has been over: wrecked. How many. */
export function razeVehicles(o: {
  cars: () => readonly V3[];
  wreckCar: (i: number) => void;
  parked: () => readonly (V3 & { wreck: () => void })[];
  /** What runs to a timetable, but for the one you're aboard. */
  trains: { done?: boolean; cars: THREE.Object3D[] }[];
  coaches: { done?: boolean; mesh: THREE.Object3D }[];
  aboard?: { train?: number; coach?: number };
  explode: (x: number, y: number, z: number) => void;
}): number {
  let n = 0;
  const cars = [...o.cars()];
  for (let i = cars.length - 1; i >= 0; i--) if (devastated(cars[i].x, cars[i].z)) o.wreckCar(i), n++;
  for (const p of o.parked()) if (devastated(p.x, p.z)) p.wreck(), n++;
  const stop = (of: { done?: boolean }, meshes: THREE.Object3D[]) => {
    const { x, y, z } = meshes[0].position;
    if (of.done || !devastated(x, z)) return;
    of.done = true;
    for (const m of meshes) m.visible = false;
    o.explode(x, y + 1, z);
    n++;
  };
  o.trains.forEach((t, k) => k !== o.aboard?.train && stop(t, t.cars));
  o.coaches.forEach((c, k) => k !== o.aboard?.coach && stop(c, [c.mesh]));
  return n;
}

/** The land put back (`undo`): what's burnt out about the place cleared away, and what's parked there stood there again. */
export function clearWrecks<L extends { burnt: boolean }>(o: {
  loose?: { list: () => readonly L[]; gone: (l: L) => void };
  forces?: { clear: () => void };
  fleet: readonly { craft: { wrecked: boolean }; wreckedAt?: number }[];
  fires?: unknown[];
}): void {
  for (const l of [...(o.loose?.list() ?? [])]) if (l.burnt) o.loose!.gone(l);
  o.forces?.clear();
  if (o.fires) o.fires.length = 0;
  for (const f of o.fleet) if (f.craft.wrecked) f.wreckedAt = -Infinity; // (the airport sees to the rest)
}

export function createNuke(o: {
  add: (m: THREE.Object3D) => void;
  remove: (m: THREE.Object3D) => void;
  ground: (x: number, z: number) => number;
  you: () => { x: number; z: number };
  /** How far the next one reaches, in miles (the Debug menu's): twenty-five if it isn't said. */
  miles?: () => number;
  /** Whatever's where a front has been, killed and wrecked: how many it was this time. */
  raze: () => Toll;
  /** Its front has reached you. */
  caught: () => void;
  /** Undone (God Mode), and everything's back where it was: whatever was wrecked can be put right. */
  healed?: () => void;
  /** It's over: `toll` in all. */
  after?: (toll: Toll) => void;
  sound: (name: SoundName, at: V3) => void;
  say: (text: string) => void;
}) {
  let smoke: ReturnType<typeof createExplosions> | undefined;
  const clouds: { at: V3; age: number; next: number; turn: number; big: number }[] = [];
  const later: { at: number; name: SoundName; from: V3 }[] = [];
  let clock = 0, white = Infinity, shook = Infinity, look = 0, wide = 25, toll: Toll = { people: 0, vehicles: 0 };
  let going = false, looked = false, healing = false, yours = false;
  const safe = new Set<object>(); // (those that have been over you, or were done before you came)

  /** One more puff of a cloud `c.age` seconds old: into its cap, rolling over, or up its stem. */
  const feed = (c: (typeof clouds)[number]) => {
    const t = c.age, n = c.turn++, a = n * 2.39996, k = (n * 0.618) % 1;
    const top = 220 + 2700 * (1 - Math.exp(-t / 11)), climbs = 245 * Math.exp(-t / 11), wide = 230 + 1050 * (1 - Math.exp(-t / 13));
    const hot = 2.2 * Math.max(0, 1 - t / 9), light = 0.05 + 0.13 * Math.min(1, t / 25);
    const put = (out: number, up: number, size: number, life: number, rise: number, lit = light, heat = hot) =>
      smoke!.puff({ x: c.at.x + Math.cos(a) * out * c.big, y: c.at.y + up * c.big, z: c.at.z + Math.sin(a) * out * c.big, age: 0, life: life + (n % 5), size: size * c.big, grow: size * c.big * 0.6, rise: rise * c.big, light: lit, thick: 2.2, hot: heat, turn: a });
    if (t < 14 && n % 6 === 1) put(260 + 130 * t, 30, 110 + 9 * t, 11, 3, 0.2, 0); // (the dust its front throws up, running out along the ground)
    else if (n % 5 < 2) put(20 + wide * 0.05 * k, top * k * 0.94, 90 + wide * 0.08 + 70 * Math.abs(k - 0.4), 17, climbs * k, light, hot * k);
    else {
      const far = Math.sqrt(k);
      put(wide * far * 0.8, top + wide * (0.3 * Math.sin(n * 1.7) * (1 - far * 0.5) - 0.3 * far * far), 110 + wide * 0.24, 20, climbs);
    }
  };

  return {
    /** `theirs`: another player's, `r` metres wide, that went off `ago` seconds since. */
    detonate(at: V3, theirs?: { r: number; ago: number }): Devastation {
      const y = Math.max(at.y, o.ground(at.x, at.z));
      const miles = theirs ? theirs.r / MILE : (o.miles?.() ?? 25);
      wide = Math.round(miles * 10) / 10;
      const d = devastate(at.x, at.z, theirs?.r ?? (miles === 25 ? NUKE_RADIUS : miles * MILE), (theirs?.ago ?? 0) * FRONT_SPEED);
      if (!going) yours = false;
      yours ||= !theirs;
      if (!going) toll = { people: 0, vehicles: 0 };
      going = true;
      white = 0;
      smoke ??= createExplosions(o.add, o.remove, PUFFS, 1);
      // (its cloud the smaller for a smaller one, as real ones go: by the cube root)
      clouds.push({ at: { x: at.x, y, z: at.z }, age: 0, next: 0, turn: 0, big: Math.min(1.5, Math.cbrt(miles / 25)) });
      smoke.explode(at.x, y, at.z, clock);
      for (let k = 0; k < FIREBALL; k++) feed(clouds[clouds.length - 1]);
      const here = o.you(), from = { x: here.x, y: o.ground(here.x, here.z), z: here.z };
      // (low and long: the bang, and the thunder of it coming back off the hills; heard where you are)
      for (const [wait, name] of [[0, "boom"], [0.5, "thunder"], [2.2, "thunder"], [4.6, "boom"], [6, "thunder"], [10, "thunder"], [15, "thunder"]] as const) later.push({ at: clock + wait, name, from });
      return d;
    },
    /** One of another player's, that went off a good while ago: what it left, with nothing more to happen. */
    lay(x: number, z: number, r: number): Devastation {
      const d = devastate(x, z, r, r);
      safe.add(d);
      looked = false;
      return d;
    },
    /** Put back everything that's been laid waste (God Mode), over a few seconds: false if nothing has. */
    undo(): boolean {
      if (!healDevastation()) return false;
      healing = true;
      going = false;
      clouds.length = later.length = 0;
      white = shook = Infinity;
      return true;
    },
    /** Let `dt` seconds pass: how hard the ground's shaking (as an earthquake's: disasters.ts). */
    step(dt: number): number {
      if (dt <= 0) return 0;
      clock += dt;
      white += dt;
      shook += dt;
      if (!devastation().length) {
        safe.clear();
        going = looked = false;
        smoke?.step(dt, clock, []); // (what's in the air still, blowing away)
        return 0;
      }
      const travelling = stepDevastation(dt), me = o.you();
      if (healing && !devastation().some((d) => d.left !== undefined)) {
        healing = false;
        o.healed?.();
      }
      // (a game taken up again where one's been: what's there was gone already, and you weren't)
      if (!looked) for (const d of devastation()) if (!clouds.some((c) => c.at.x === d.x && c.at.z === d.z)) safe.add(d);
      for (const d of devastation()) {
        if (d.left !== undefined || safe.has(d) || Math.hypot(me.x - d.x, me.z - d.z) > d.reach) {
          if (d.reach >= d.r) safe.add(d); // (past its edge: walking in later doesn't kill you)
          continue;
        }
        safe.add(d);
        shook = 0;
        o.caught();
      }
      look -= dt;
      if (look <= 0 || (going && !travelling)) {
        look = travelling ? LOOKS : 1;
        const n = travelling || going || (!looked && !healing) ? o.raze() : undefined;
        looked = true;
        if (n && going) (toll.people += n.people), (toll.vehicles += n.vehicles);
      }
      if (going && !travelling) {
        going = false;
        o.say(`${wide} mile${wide === 1 ? "" : "s"} laid waste · ${toll.people} dead · ${toll.vehicles} vehicles destroyed`);
        if (yours) o.after?.(toll);
      }
      for (let i = later.length - 1; i >= 0; i--) if (clock >= later[i].at) o.sound(later[i].name, later[i].from), later.splice(i, 1);
      for (let i = clouds.length - 1; i >= 0; i--) {
        const c = clouds[i];
        c.age += dt;
        for (; c.next < c.age && c.next < CLIMBS; c.next += EVERY) feed(c);
        if (c.age > CLIMBS) clouds.splice(i, 1);
      }
      smoke?.step(dt, clock, []);
      const trembling = going ? 0.06 : 0;
      return shook < SHAKES ? Math.max(trembling, 0.55 * (1 - shook / SHAKES)) : trembling;
    },
    /** How white it is, 0 to 1: all there is to see at first, gone in three seconds. */
    flash: (): number => (white < FLASH ? 1 : white < FADE ? (1 - (white - FLASH) / (FADE - FLASH)) ** 2 : 0),
  };
}
