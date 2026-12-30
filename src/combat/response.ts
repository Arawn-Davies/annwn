import * as THREE from "three";
import { buildPlaneMesh, showGear, spinPropeller } from "../air/planeMesh";
import type { MapMarker } from "../ui/minimap";
import { ARMY, SHOOT } from "./wanted";

type Point = { x: number; z: number };
type Position = Point & { y: number };
type Kind = "helicopter" | "fighter" | "jumpjet";

/** What's sent up after you: the police's helicopter from three stars, and at five the armed forces' too; only kinds
 * you can fly yourself (air/types.ts). By road: pursuit.ts. */
export function dispatch(stars: number, airborne: boolean): Kind[] {
  if (stars < SHOOT) return [];
  if (stars < ARMY) return airborne && stars > SHOOT ? ["helicopter", "helicopter"] : ["helicopter"];
  return airborne ? ["fighter", "jumpjet", "fighter"] : ["helicopter", "fighter", "jumpjet"];
}

/** Each kind's shape, made once (`response` makes them all as the game starts: made as they were sent, the game froze). */
const made = new Map<Kind, THREE.Group>();
function vehicle(kind: Kind) {
  let shape = made.get(kind);
  if (!shape) made.set(kind, (shape = buildPlaneMesh(kind)));
  const craft = shape.clone(true);
  showGear(craft, false); // (a jet's gear up; a helicopter's skids are fixed)
  return craft;
}

/** What it takes to bring each down with bullets (a rifle's is 30, a pistol's 34, a sniper's 160), and how near one has to pass. */
const TOUGH: Record<Kind, number> = { helicopter: 600, fighter: 800, jumpjet: 800 };
const BODY: Record<Kind, number> = { helicopter: 2.6, fighter: 3.2, jumpjet: 3 };

/** A jet's speed, m/s: after you on the ground, slow enough for a homing missile (mounted.ts) to run it down; in the air,
 * enough to keep up with whatever you're flying. And how quickly it goes from one to the other. */
export const JET_SPEED = { ground: 70, air: 190, change: 40 };

/** Seconds before another's sent for one shot down. */
const RELIEF = 30;
export const SHOT_DOWN: Record<Kind, string> = { helicopter: "Helicopter shot down", fighter: "Fighter shot down", jumpjet: "Jump jet shot down" };

const KINDS: Kind[] = ["helicopter", "fighter", "jumpjet"];
/** One of them, as another player's game's told of it: which of its own it is, what, where and how it's flying. */
export type Aloft = { n: number; kind: Kind; x: number; y: number; z: number; heading: number; roll: number };
export const kindOf = (n: number): Kind | undefined => KINDS[n % KINDS.length];

/** Those after the other players, where their games have them. `key`: whose. */
export function theirAircraft(scene: { add: (o: THREE.Object3D) => unknown; remove: (o: THREE.Object3D) => unknown }) {
  const up = new Map<string, { model: THREE.Group; seen: boolean }>();
  return {
    show(list: readonly (Aloft & { key: string })[], dt: number) {
      for (const u of up.values()) u.seen = false;
      for (const a of list) {
        const key = `${a.key}/${a.n}`;
        let u = up.get(key);
        if (!u) up.set(key, (u = { model: vehicle(a.kind), seen: true })), scene.add(u.model);
        u.seen = true;
        u.model.position.set(a.x, a.y, a.z);
        u.model.rotation.set(0, a.heading, a.roll);
        if (a.kind === "helicopter") spinPropeller(u.model, 0.6, dt);
      }
      for (const [key, u] of up) if (!u.seen) scene.remove(u.model), up.delete(key);
    },
    model: (key: string, n: number) => up.get(`${key}/${n}`)?.model,
  };
}

type Unit = { n: number; kind: Kind; model: THREE.Group; next: number; angle: number; back: number; left: number; speed: number };
export function response(scene: THREE.Scene, ground: (x: number, z: number) => number) {
  const pool = new Map<string, Unit>();
  let last: Point | undefined;
  let marks: MapMarker[] = [];
  let previous = "";
  for (const kind of KINDS) vehicle(kind);
  return {
    markers: () => marks,
    /** Where each of them is, those in the air after you now. */
    aloft: (): Position[] => [...pool.values()].filter((u) => u.model.visible).map((u) => u.model.position),
    /** The same, for the other players' games; and one of them shot by one of those players: what it was and where, if
     * that's brought it down. */
    told: (): Aloft[] => [...pool.values()].filter((u) => u.model.visible).map(({ n, kind, model: { position: p, rotation: r } }) => ({ n, kind, x: p.x, y: p.y, z: p.z, heading: r.y, roll: r.z })),
    shot(n: number, amount: number, now: number): { kind: Kind; at: Position } | undefined {
      const u = [...pool.values()].find((x) => x.n === n && x.model.visible);
      if (!u || (u.left -= amount) > 0) return undefined;
      u.model.visible = false;
      u.back = now + RELIEF;
      return { kind: u.kind, at: u.model.position };
    },
    /** A blast at `at`: those within `radius` of it come down. Which they were. */
    strike(at: Position, radius: number, now: number): Kind[] {
      const down = [...pool.values()].filter((u) => u.model.visible && Math.hypot(u.model.position.x - at.x, u.model.position.y - at.y, u.model.position.z - at.z) <= radius);
      for (const u of down) {
        u.model.visible = false;
        u.back = now + RELIEF;
      }
      return down.map((u) => u.kind);
    },
    /** The first of them a bullet meets, from `from` along `dir` within `far`: how far off, and `harm` to do it that much:
     * true if that brings it down. */
    meets(from: Position, dir: Position, far: number): { at: number; kind: Kind; place: Position; harm(amount: number, now: number): boolean } | undefined {
      let best: Unit | undefined, at = far;
      for (const u of pool.values()) {
        if (!u.model.visible) continue;
        const { x, y, z } = u.model.position, dx = x - from.x, dy = y + 1 - from.y, dz = z - from.z, t = dx * dir.x + dy * dir.y + dz * dir.z;
        if (t > 0 && t < at && Math.hypot(dx - dir.x * t, dy - dir.y * t, dz - dir.z * t) <= BODY[u.kind]) (best = u), (at = t);
      }
      const u = best;
      return u && {
        at, kind: u.kind, place: u.model.position,
        harm(amount, now) {
          u.left -= amount;
          if (u.left > 0) return false;
          u.model.visible = false;
          u.back = now + RELIEF;
          return true;
        },
      };
    },
    update(
      stars: number,
      target: Position,
      airborne: boolean,
      seen: boolean,
      now: number,
      dt: number,
      visible: (from: Position, to: Position) => boolean,
      shoot: (from: Position, damage: number) => void,
    ) {
      if (!stars && !last) return;
      marks = [];
      if (!stars) last = undefined;
      else if (seen || !last) last = { x: target.x, z: target.z };
      const kinds = dispatch(stars, airborne);
      const signature = kinds.join();
      if (signature !== previous) {
        for (const u of pool.values()) u.model.visible = false;
        previous = signature;
      }
      let spotted = false;
      kinds.forEach((kind, i) => {
        const key = kind + i;
        let u = pool.get(key);
        if (!u) {
          const model = vehicle(kind);
          model.visible = false;
          scene.add(model);
          u = { n: i * KINDS.length + KINDS.indexOf(kind), kind, model, next: 0, angle: 0, back: -Infinity, left: 0, speed: 0 };
          pool.set(key, u);
        }
        if (now < u.back) return;
        const { model } = u,
          p = model.position;
        const jet = kind !== "helicopter", pace = airborne ? JET_SPEED.air : JET_SPEED.ground;
        if (!model.visible) {
          // (each from its own way: two of a kind flew as one)
          const from = 0.4 + i * 2.1, far = jet ? 300 : 140;
          p.set(target.x + Math.cos(from) * far, target.y + (jet ? 35 : 60), target.z + Math.sin(from) * far);
          model.visible = true;
          u.left = TOUGH[kind];
          u.speed = pace;
          u.next = now + (jet ? 0.65 : 3);
          u.angle = Math.atan2(p.x - target.x, p.z - target.z);
        }
        const dx = target.x - p.x,
          dz = target.z - p.z,
          d = Math.hypot(dx, dz);
        if (d > (jet ? 1500 : 550)) {
          model.visible = false;
          return;
        }
        const heading = Math.atan2(-dx, -dz);
        if (jet) {
          if (d > 80) {
            const error = Math.atan2(Math.sin(heading - u.angle), Math.cos(heading - u.angle));
            u.angle += Math.max(-1.55 * dt, Math.min(1.55 * dt, error));
            model.rotation.z = -0.8 * Math.sin(error);
          }
          u.speed += Math.max(-JET_SPEED.change * dt, Math.min(JET_SPEED.change * dt, pace - u.speed));
          const speed = u.speed * dt;
          p.x -= Math.sin(u.angle) * speed;
          p.z -= Math.cos(u.angle) * speed;
          p.y = Math.max(ground(p.x, p.z) + 32, p.y + Math.max(-65 * dt, Math.min(65 * dt, target.y + 20 - p.y)));
          model.rotation.y = u.angle;
        } else {
          const a = now * 0.32;
          const tx = target.x + Math.cos(a) * 42,
            tz = target.z + Math.sin(a) * 42;
          const f = Math.min(1, dt * 1.4, (48 * dt) / Math.max(1, Math.hypot(tx - p.x, tz - p.z)));
          p.x += (tx - p.x) * f;
          p.z += (tz - p.z) * f;
          p.y = Math.max(ground(p.x, p.z) + 36, p.y + Math.max(-12 * dt, Math.min(12 * dt, target.y + 42 - p.y)));
          model.rotation.y = heading;
          spinPropeller(model, 0.6, dt);
        }
        marks.push({ x: p.x, z: p.z, shape: "plane", size: 5, colour: "#ff573e", label: kind });
        if (Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z) > (jet ? 260 : 95) || !visible(p, { x: target.x, y: target.y + 1, z: target.z })) return;
        spotted = true;
        if (now >= u.next && (!jet || Math.cos(heading - u.angle) > 0.85)) {
          u.next = now + 2;
          shoot({ x: p.x, y: p.y, z: p.z }, 7);
        }
      });
      if (spotted) last = { x: target.x, z: target.z };
      if (last) marks.unshift({ ...last, shape: "search", size: 60 + stars * 14, colour: seen || spotted ? "#f34c48" : "#f6b33d" });
      return spotted;
    },
  };
}
