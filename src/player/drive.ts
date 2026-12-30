import { flyBmx, rideBmx } from "../items/bmx";
import { type Car, type CarInput, type Surface, crashDamage, stepCar } from "./car";

const CONTACT = 1e-3; // metres: smaller corrections are rounding, not a collision
const MAX_STEPS = 64;

/**
 * Drive the car for one frame among solid things.
 *
 * The frame is split into steps short enough that the car cannot jump over a
 * wall, and when something pushes back the car loses only the part of its
 * speed that was going into it, so it slides along a wall it grazes and stops
 * against one it hits square on.
 */
export function driveStep(
  car: Car,
  input: CarInput,
  dt: number,
  floorAt: (x: number, z: number) => number,
  solidAt: (x: number, z: number, radius: number, probe?: boolean | "end") => { x: number; z: number },
  radius: number,
  surfaceAt?: (x: number, z: number) => Surface,
): void {
  const { bmx } = car, asked = input, before = { speed: car.speed, damage: car.damage };
  if (bmx) input = rideBmx(car, bmx, input, dt);
  const reach = (Math.hypot(car.speed, car.slip) + 10 * dt) * dt; // generous: speed can rise during the frame
  const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(reach / (radius * 0.4))));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    stepCar(car, input, h, floorAt, surfaceAt);
    const clear = { ...solidAt(car.x, car.z, radius) };
    // (which part of it was pushed hardest, metres ahead of its middle: that's where it was hit)
    let part = 0, most = Math.hypot(clear.x - car.x, clear.z - car.z);
    // a long vehicle's nose and tail too (only asked about: the movement's own answer is its middle's)
    if (car.ends) for (const end of [car.ends, -car.ends]) {
      const x = clear.x - Math.sin(car.heading) * end, z = clear.z - Math.cos(car.heading) * end;
      const c = solidAt(x, z, radius, "end");
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) continue;
      clear.x += c.x - x;
      clear.z += c.z - z;
      const push = Math.hypot(c.x - x, c.z - z);
      if (push > most + CONTACT) (part = end), (most = push);
    }
    const dx = clear.x - car.x;
    const dz = clear.z - car.z;
    const d = Math.hypot(dx, dz);
    if (d === 0) continue;
    car.x = clear.x;
    car.z = clear.z;
    if (d <= CONTACT) continue;
    // the push direction is the wall's normal; cancel the speed going into it, and that much is the hit
    const along = (-Math.sin(car.heading) * dx - Math.cos(car.heading) * dz) / d;
    const across = (Math.cos(car.heading) * dx - Math.sin(car.heading) * dz) / d; // (and sliding into it, side on)
    if (car.speed * along < 0 || car.slip * across < 0) {
      const into = Math.max(0, -car.speed * along) + Math.max(0, -car.slip * across);
      if (into>car.crash) {
        car.crash = into;
        const x = car.x - Math.sin(car.heading) * part, z = car.z - Math.cos(car.heading) * part;
        car.contact = { x: x - (radius * dx) / d, y: car.y + 1, z: z - (radius * dz) / d };
        car.struck = { x: dx / d, z: dz / d, speed: into };
      }
      car.damage = Math.min(100, car.damage + crashDamage(into) * (car.armour ?? 1));
      if (car.speed * along < 0) car.speed *= Math.max(0, 1 - along * along);
      if (car.slip * across < 0) car.slip *= Math.max(0, 1 - across * across);
    }
  }
  if (bmx) flyBmx(car, bmx, asked, dt, before);
}

const SETTLE = 0.3; // m/s below which an abandoned car is treated as parked
const LOOK_AGAIN = 15; // steps a car standing still is left between looks at what's under it and round it
/** Where a car is and how it's moving: any of these changed, and it's no longer at rest. */
const HOW = ["x", "z", "y", "heading", "speed", "slip", "vy", "pitch", "roll", "lean", "dive", "damage"] as const;
const resting = new WeakMap<Car, { how: number[]; left: number }>();

/**
 * A car nobody is driving: it rolls on in neutral, slowing gently and still
 * stopped by whatever is solid, until it is all but still; then it holds.
 */
export function coast(
  car: Car,
  dt: number,
  floorAt: (x: number, z: number) => number,
  solidAt: (x: number, z: number, radius: number, probe?: boolean | "end") => { x: number; z: number },
  radius: number,
  surfaceAt?: (x: number, z: number) => Surface,
): void {
  // (standing still, it's left alone till something moves it, but for a look now and then at what's under it: it was a
  // twentieth of the rules' time in play, for a car parked at the kerb)
  const rest = resting.get(car);
  if (rest && ++rest.left < LOOK_AGAIN && HOW.every((k, i) => car[k] === rest.how[i])) return;
  const was = HOW.map((k) => car[k]);
  const parked = Math.abs(car.speed) < SETTLE;
  driveStep(car, { throttle: 0, steer: 0, handbrake: parked }, dt, floorAt, solidAt, radius, surfaceAt);
  if (parked && !car.bmx && !car.airborne && dt > 0 && HOW.every((k, i) => Math.abs(car[k] - was[i]) < 1e-6)) resting.set(car, { how: HOW.map((k) => car[k]), left: 0 });
  else resting.delete(car);
}
