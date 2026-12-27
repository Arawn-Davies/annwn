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

/** Seconds before another's sent for one shot down. */
const RELIEF = 30;
export const SHOT_DOWN: Record<Kind, string> = { helicopter: "Helicopter shot down", fighter: "Fighter shot down", jumpjet: "Jump jet shot down" };

type Unit = { kind: Kind; model: THREE.Group; next: number; angle: number; back: number };
export function response(scene: THREE.Scene, ground: (x: number, z: number) => number) {
  const pool = new Map<string, Unit>();
  let last: Point | undefined;
  let marks: MapMarker[] = [];
  let previous = "";
  for (const kind of ["helicopter", "fighter", "jumpjet"] as const) vehicle(kind);
  return {
    markers: () => marks,
    /** Where each of them is, those in the air after you now. */
    aloft: (): Position[] => [...pool.values()].filter((u) => u.model.visible).map((u) => u.model.position),
    /** A blast at `at`: those within `radius` of it come down. Which they were. */
    strike(at: Position, radius: number, now: number): Kind[] {
      const down = [...pool.values()].filter((u) => u.model.visible && Math.hypot(u.model.position.x - at.x, u.model.position.y - at.y, u.model.position.z - at.z) <= radius);
      for (const u of down) {
        u.model.visible = false;
        u.back = now + RELIEF;
      }
      return down.map((u) => u.kind);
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
          u = { kind, model, next: 0, angle: 0, back: -Infinity };
          pool.set(key, u);
        }
        if (now < u.back) return;
        const { model } = u,
          p = model.position;
        const jet = kind !== "helicopter";
        if (!model.visible) {
          // (each from its own way: two of a kind flew as one)
          const from = 0.4 + i * 2.1, far = jet ? 300 : 140;
          p.set(target.x + Math.cos(from) * far, target.y + (jet ? 35 : 60), target.z + Math.sin(from) * far);
          model.visible = true;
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
          const speed = 190 * dt;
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
