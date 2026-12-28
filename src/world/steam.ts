import * as THREE from "three";
import type { Explosions } from "./explosions";

/** Metres off that an engine's steam is worth the smoke it takes. */
const SEEN = 600;
/** Metres an engine goes to each beat of its exhaust, and the most puffs a second that's drawn as: past it they run together. */
const BEAT = 1.1, MOST = 9;
/** Puffs a second of one that's standing, or only pushed along. */
const SIMMER = 1.2;

type Steaming = { t: { speed: number; dir: number }; cars: THREE.Object3D[]; done?: boolean };

/** Steam out of the chimneys of the engines near you (cars with a `userData.chimney`: steamEngine.ts), through `puff`. */
export function createSteam(puff: Explosions["puff"]) {
  const owed = new WeakMap<THREE.Object3D, number>(), at = new THREE.Vector3();
  return {
    step(dt: number, trains: Steaming[], viewer: { x: number; z: number }) {
      for (const { t, cars, done } of trains) {
        if (done) continue;
        cars.forEach((car, k) => {
          const chimney = car.userData.chimney as { y: number; z: number } | undefined;
          if (!chimney || !car.visible || Math.hypot(car.position.x - viewer.x, car.position.z - viewer.z) > SEEN) return;
          // (the engine in front does the work)
          const works = t.speed > 0.3 && (t.dir === 1 ? k === 0 : k === cars.length - 1);
          let due = (owed.get(car) ?? Math.random()) + dt * (works ? Math.max(SIMMER, Math.min(MOST, t.speed / BEAT)) : SIMMER);
          for (; due >= 1; due--) {
            at.set((Math.random() - 0.5) * 0.2, chimney.y, chimney.z).applyQuaternion(car.quaternion).add(car.position);
            const size = works ? 0.5 : 0.22;
            puff({ x: at.x, y: at.y, z: at.z, age: 0, life: (works ? 3.2 : 2) * (0.8 + Math.random() * 0.4), size, grow: size * 5, rise: works ? 3.4 : 1.6, light: 0.78 + Math.random() * 0.14, thick: works ? 1 : 0.7, hot: 0, turn: Math.random() * 6.28 });
          }
          owed.set(car, due);
        });
      }
    },
  };
}
