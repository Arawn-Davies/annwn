import { FIGHT_TIME, FLEE_TIME, type Actor } from "./behaviour";
import { type WalkGraph, pedestrianPose } from "./pedestrians";
import { newRagdoll } from "./ragdoll";

type Stood = { x: number; z: number; heading: number };

const OUT = 2.6, UP = 1.3; // m/s they're pulled out of the door at
/** Seconds from hauling someone out of their car to getting into it: long enough to see them go. */
export const TAKES = 0.75;
const LIES = 2.6; // seconds before they're up
const FAR = 90; // metres: anyone nearer than this might be seen to go

/** Where someone comes out of a car `width` across stood at `at`: the driver (0, the right), who's beside them (1), and so on back. */
export function doorOf(at: Stood, width: number, seat: number): { x: number; z: number; outX: number; outZ: number } {
  const side = seat % 2 ? -1 : 1, c = Math.cos(at.heading), s = Math.sin(at.heading);
  const out = side * (width / 2 + 0.45), back = 0.2 + Math.floor(seat / 2) * 1.1;
  return { x: at.x + c * out + s * back, z: at.z - s * out + c * back, outX: side * c, outZ: -side * s };
}

/** `p` pulled out of a car by the door and thrown to the ground beside it: up again in a moment, and off (or, `angry`, at whoever did it). */
export function haulOut(p: Actor, at: Stood, width: number, seat: number, angry: boolean): void {
  const door = doorOf(at, width, seat), heading = Math.atan2(-door.outX, -door.outZ);
  // (a little towards the back of the car: not under its wheels as it goes)
  const back = 0.7, blow = { x: door.outX * OUT + Math.sin(at.heading) * back, y: UP, z: door.outZ * OUT + Math.cos(at.heading) * back };
  p.down = { x: door.x, z: door.z, heading, elapsed: 0, lasts: LIES, rag: newRagdoll(door.x, 0, door.z, blow, Math.round(at.x * 13 + at.z * 7) + seat) };
  p.free = { x: door.x, z: door.z, heading };
  p.shown = { x: door.x, z: door.z };
  if (p.police) return;
  p.mood = angry ? "fight" : "flee";
  p.moodLeft = angry ? FIGHT_TIME : FLEE_TIME;
}

/** Who's to have been driving: the one on foot furthest from `me`, well out of sight, with nowhere in particular to be. */
export function someDriver(actors: readonly Actor[], graph: WalkGraph, me: { x: number; z: number }): number | undefined {
  let best: number | undefined, far = FAR;
  actors.forEach((a, i) => {
    if (a.down || a.free || a.mood || a.police || a.home || a.scale || a.health <= 0 || a.from >= graph.count) return;
    const at = pedestrianPose(a, graph), d = Math.hypot(at.x - me.x, at.z - me.z);
    if (d > far) (far = d), (best = i);
  });
  return best;
}
