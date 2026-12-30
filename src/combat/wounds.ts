/**
 * What a blow, a bullet, a blast or a car does to a body: the blood it draws, and the limbs it takes off someone it
 * kills (npc/severed.ts). gore.ts lays and flings the blood; how much there is of any of it is the player's setting.
 */
import type { Actor } from "../npc/behaviour";
import { LIMBS, type Ragdoll } from "../npc/ragdoll";
import { ARMS, GONE, HEAD, LEGS, TORSO, blowApart, sever } from "../npc/severed";
import type { createGore } from "./gore";
import type { Weapon } from "./weapons";

type V3 = { x: number; y: number; z: number };
type Stood = { x: number; z: number; heading: number };
export type Gore = Pick<ReturnType<typeof createGore>, "hit" | "pool" | "burst" | "smear"> & { /** Whether limbs come off. */ limbs(): boolean };
/** By what: where it met them, which way it was going, and from how far. */
export type By = { w: Weapon; at?: V3; way: V3; d: number };

const BLOODLESS = new Set(["stun_gun", "wet_fish", "daffodil"]);
const CUTS = new Set(["axe", "machete", "spade", "slate"]);
const CLOSE = 9; // metres a shotgun takes a limb off within
const TAKES = 150, HEADS = 60; // a bullet's harm that takes off whatever it hits; or a head
const APART = 250, TORN = 140; // a blast's harm where they stood: in pieces, or without a limb or two
const RUN_APART = 30, RUN_TORN = 18; // m/s the car was going
const SPREADS_AFTER = 0.25, DRAGS = 0.3; // s lying still till it spreads from under them; m between smears
const WHEELS = 0.72, WET = 13, TRACK = 0.6; // half a car's track, how far its tyres stay red, and each length of it

/** Which limb is at `up` metres over their feet and `across` to their right. */
export function limbAt(up: number, across: number): number {
  if (up > 1.48) return HEAD;
  if (up < 0.88) return LEGS[across < 0 ? 0 : 1];
  return Math.abs(across) > 0.17 ? ARMS[across < 0 ? 0 : 1] : TORSO;
}

export function createWounds(o: { ground: (x: number, z: number) => number; gore: Gore; rand?: () => number }) {
  const rand = o.rand ?? Math.random, gore = o.gore;
  /** Those bleeding: how long they've lain still, and where they were last smeared from. */
  type Bleeds = { size: number; still: number; pooled: boolean; from?: V3 };
  const bleeding = new Map<Ragdoll, Bleeds>();
  let wet = 0, tyres: V3[] | undefined; // metres of red left on the car's tyres, and where they last left it
  const over = new Set<Ragdoll>(); // whoever the car's on now

  const bleeds = (a: Actor, size: number) => {
    const rag = a.down?.rag;
    if (!rag) return undefined;
    const b = bleeding.get(rag);
    if (b) b.size = Math.max(b.size, size);
    else bleeding.set(rag, { size, still: 0, pooled: false });
    return rag;
  };
  const on = (x: number, z: number, up = 0) => ({ x, y: o.ground(x, z) + up, z });
  /** `limb` off, and the blood of it. */
  const off = (rag: Ragdoll, limb: number, push: V3) => {
    const y = o.ground(rag.x, rag.z);
    if (sever(rag, limb, push)) gore.hit({ x: rag.x, y: y + (limb === HEAD ? 1.5 : ARMS.includes(limb) ? 1.35 : 0.85), z: rag.z }, push, 80);
  };

  return {
    /** Another player, hit at `at` by something going `way`. */
    other(at: V3, way: V3, harm: number): void {
      gore.hit(at, way, Math.min(120, harm));
    },
    /** Someone another player's game has the running of (shared/sharedStreet.ts), stood there: `harm` done them, and
     * what's `gone` off them now (a bit for each limb). */
    theirs(a: Actor, stood: Stood, harm: number, gone: number): void {
      const rag = a.down?.rag, middle = on(stood.x, stood.z, rag?.settled ? 0.3 : 1.2);
      const push = rag && Math.hypot(rag.vx, rag.vz) > 0.5 ? { x: rag.vx, y: 1.5, z: rag.vz } : { x: rand() - 0.5, y: 0.6, z: rand() - 0.5 };
      if (harm > 0) gore.hit(middle, push, Math.min(120, harm));
      if (!rag) return;
      if (harm > 0) bleeds(a, Math.min(1.9, 0.9 + harm * 0.006));
      if (!gone || !gore.limbs()) return;
      if (gone & (1 << TORSO)) {
        if (rag.off?.[TORSO] === GONE) return;
        blowApart(rag, push);
        gore.burst(middle, push, 6);
        bleeding.set(rag, { size: 0, still: 0, pooled: true });
      } else for (let limb = 0; limb < LIMBS; limb++) if (gone & (1 << limb)) off(rag, limb, push);
    },
    /** You, hurt at (x, y, z). */
    you(at: V3, harm: number): void {
      gore.hit(at, { x: rand() - 0.5, y: 0.5, z: rand() - 0.5 }, harm);
    },

    /** `a`, stood there, hit for `harm`: down already, if that killed them. */
    shot(a: Actor, stood: Stood, harm: number, by: By): void {
      if (BLOODLESS.has(by.w.id)) return;
      const y = o.ground(stood.x, stood.z), at = by.at ?? on(stood.x, stood.z, 1.1 + rand() * 0.4);
      gore.hit(at, by.way, harm);
      const rag = bleeds(a, Math.min(1.9, 0.9 + harm * 0.006));
      if (!rag || !gore.limbs()) return;
      const { w } = by, l = Math.hypot(by.way.x, by.way.y, by.way.z) || 1;
      const push = (v: number) => ({ x: (by.way.x / l) * v, y: 1.4 + (by.way.y / l) * v, z: (by.way.z / l) * v });
      if (w.slot === "melee") {
        if (CUTS.has(w.id)) off(rag, rand() < 0.45 ? HEAD : ARMS[rand() < 0.5 ? 0 : 1], push(2.2));
        return;
      }
      const c = Math.cos(stood.heading), s = Math.sin(stood.heading), limb = limbAt(at.y - y, (at.x - stood.x) * c - (at.z - stood.z) * s);
      const takes = w.slot === "shotgun" ? by.d <= CLOSE : w.loud && (w.damage >= TAKES || (limb === HEAD && w.damage >= HEADS) || (w.id === "minigun" && rand() < 0.6));
      if (takes && limb !== TORSO) off(rag, limb, push(w.slot === "shotgun" ? 5 : 3.5));
    },

    /** A blast at `from`, `harm` where `a` was stood (or lies dead). */
    blown(a: Actor, stood: Stood, from: V3, harm: number): void {
      const rag = a.down?.rag;
      if (rag?.off?.[TORSO] === GONE) return;
      const middle = on(stood.x, stood.z, rag?.settled ? 0.3 : 1), dx = middle.x - from.x, dz = middle.z - from.z, d = Math.hypot(dx, dz) || 1;
      const v = Math.min(11, 2.5 + harm * 0.02), push = { x: (dx / d) * v, y: v * 0.7, z: (dz / d) * v };
      if (!rag || !gore.limbs() || harm < TORN) {
        gore.hit(middle, push, Math.min(120, harm));
        bleeds(a, 1.6);
        return;
      }
      if (harm < APART) {
        gore.hit(middle, push, 120);
        bleeds(a, 2.2);
        for (let k = 0, n = harm > (TORN + APART) / 2 ? 2 : 1; k < n; k++) off(rag, [LEGS[0], LEGS[1], ARMS[0], ARMS[1]][Math.floor(rand() * 4)], push);
        return;
      }
      blowApart(rag, push);
      gore.burst(middle, push, 6);
      bleeding.set(rag, { size: 0, still: 0, pooled: true }); // (it lays its own)
    },

    /** Knocked down by `car`, for `harm`. */
    runDown(a: Actor, car: { x: number; z: number; heading: number; speed: number }, harm: number): void {
      const rag = a.down?.rag, v = Math.abs(car.speed);
      if (!rag || v < 5) return;
      const way = Math.sign(car.speed), push = { x: -Math.sin(car.heading) * way * v * 0.6, y: 2 + v * 0.1, z: -Math.cos(car.heading) * way * v * 0.6 };
      const middle = on(rag.x, rag.z, 0.9);
      if (gore.limbs() && v >= RUN_APART) {
        blowApart(rag, push);
        gore.burst(middle, push, 5);
        bleeding.set(rag, { size: 0, still: 0, pooled: true });
        return;
      }
      gore.hit(middle, push, Math.min(100, harm));
      bleeds(a, a.health > 0 ? 0.6 : 1.7);
      if (gore.limbs() && v >= RUN_TORN && !(a.health > 0)) off(rag, LEGS[rand() < 0.5 ? 0 : 1], push);
    },

    /** Each frame: blood from under whoever's lying there, a trail of it where they slid, and up the road on your tyres
     * (`car`, if you've one that's moving) once you've been over them. */
    step(actors: readonly Actor[], car: { x: number; z: number; heading: number; speed: number } | undefined, dt: number): void {
      if (dt <= 0) return;
      if (bleeding.size) {
        const lying = new Set<Ragdoll>();
        for (const a of actors) if (a.down?.rag) lying.add(a.down.rag);
        for (const [rag, b] of bleeding) {
          if (!lying.has(rag)) {
            bleeding.delete(rag); // (up again, or gone)
            over.delete(rag);
            continue;
          }
          if (b.pooled) continue;
          if (rag.lying < 1) {
            b.from = undefined;
            continue;
          }
          const here = on(rag.x, rag.z);
          if (!b.from) b.from = here;
          else if (Math.hypot(here.x - b.from.x, here.z - b.from.z) >= DRAGS) gore.smear(b.from, here), (b.from = here);
          b.still = rag.settled || Math.hypot(rag.vx, rag.vz) < 0.15 ? b.still + dt : 0;
          if (b.still < SPREADS_AFTER) continue;
          gore.pool(here, b.size, rag);
          b.pooled = true;
        }
      }
      if (!car || Math.abs(car.speed) < 0.5) return void (tyres = undefined);
      const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
      for (const rag of bleeding.keys()) {
        const dx = rag.x - car.x, dz = rag.z - car.z, on = Math.abs(dx * fx + dz * fz) < 1.7 && Math.abs(dx * fz - dz * fx) < 1.15 && rag.lying === 1;
        if (!on) over.delete(rag);
        else {
          if (!over.has(rag)) gore.hit({ x: rag.x, y: o.ground(rag.x, rag.z) + 0.15, z: rag.z }, { x: fx * car.speed, y: 1, z: fz * car.speed }, 45);
          over.add(rag);
          wet = WET;
        }
      }
      if (wet <= 0) return void (tyres = undefined);
      const now = [-WHEELS, WHEELS].map((s) => on(car.x - fz * s, car.z + fx * s));
      if (!tyres) return void (tyres = now);
      const gone = Math.hypot(now[0].x - tyres[0].x, now[0].z - tyres[0].z);
      if (gone < TRACK) return;
      if (gone < 6) now.forEach((to, k) => gore.smear(tyres![k], to)); // (further, and it's been put somewhere else)
      wet -= gone;
      tyres = now;
    },

    clear(): void {
      bleeding.clear();
      over.clear();
      wet = 0;
      tyres = undefined;
    },
  };
}
