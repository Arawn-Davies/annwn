import type { Car } from "./car";

/** Of the turn wanted, so much steering: hard over till it's nearly round, then easing off. */
const PULL = 2.5;
/** Turning right round it creeps, so it comes about near where it stood. */
const CREEP = 0.35;

/**
 * A tank's driving: forwards, its hull comes slowly round to face where the turret's aimed (`aim`, a heading) as it goes;
 * `steer` (A and D) turns it by hand instead. Standing or in reverse, the hull stays as it is, whatever the turret does.
 */
export function tankDrive(car: Pick<Car, "heading" | "speed">, aim: number, throttle: number, steer: number): { throttle: number; steer: number } {
  if (steer || throttle <= 0 || car.speed < -0.5) return { throttle, steer };
  const off = Math.atan2(Math.sin(aim - car.heading), Math.cos(aim - car.heading));
  return { throttle: throttle * Math.max(CREEP, Math.cos(off)), steer: Math.max(-1, Math.min(1, -off * PULL)) };
}

/** The camera behind a tank: this much higher than behind a car, to see over its turret; and how it starts out looking. */
export const TANK_LIFT = 2;
export const TANK_PITCH = -0.05;
