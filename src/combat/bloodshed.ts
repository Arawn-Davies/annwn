/** Blood and gore, as both games have it: gore.ts lays and flings it, wounds.ts says when. */
import type * as THREE from "three";
import type { Actor } from "../npc/behaviour";
import { type GoreLevel, type GoreVehicle, createGore } from "./gore";
import type { HitBox } from "./rays";
import { createWounds } from "./wounds";

type Car = { x: number; z: number; heading: number; speed: number };

export function createBloodshed(o: {
  add: (o: THREE.Object3D) => void;
  /** The drawn ground at (x, z), or a floor or a bridge at about `y`. */
  ground: (x: number, z: number, y?: number) => number;
  /** Every vehicle about, your own with you in it as well: what lands on one rides off on it. */
  boxes: () => readonly HitBox[];
  level: () => GoreLevel;
}) {
  const kept: GoreVehicle[] = [];
  const vehicles = () => {
    kept.length = 0;
    for (const b of o.boxes()) {
      const key = b.key ?? b.mesh;
      if (key) kept.push({ x: b.x, y: b.y, z: b.z, heading: b.heading, length: b.length, width: b.width, height: b.height, key });
    }
    return kept;
  };
  const gore = createGore({ add: o.add, ground: o.ground, vehicles, level: o.level });
  const limbs = () => o.level() === "full" || o.level() === "extreme";
  const wounds = createWounds({ ground: (x, z) => o.ground(x, z), gore: { hit: gore.hit, pool: gore.pool, burst: gore.burst, smear: gore.smear, limbs } });
  return {
    wounds,
    /** Each frame, after everything's moved: `car`, yours, driven or still rolling. */
    update(dt: number, eye: { x: number; z: number }, actors: readonly Actor[], car: Car | undefined) {
      wounds.step(actors, car, dt);
      gore.step(dt, eye);
    },
    clear() {
      wounds.clear();
      gore.clear();
    },
  };
}
