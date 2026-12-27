import { powered } from "../game/fuel";
import { burnNitrous } from "../player/car";
import type { Aircraft, FlightInput } from "./flight";
import { AIRCRAFT } from "./types";

/**
 * The helibike: a hover bike ridden astride, held up on its own jets. It's flown as easily as a motorbike's ridden: W
 * and S on and back, A and D (or the arrows) to turn, Space and C up and down; let go of everything and it stops and
 * hangs where it is. Low down it skims over whatever's under it, hills and water too.
 */
/** Said as you get on: the keyboard's, and a controller's. */
export const HELIBIKE_KEYS = "W/S on and back · A/D turn · Space/C up and down · click: minigun · right click: rockets · E off";
export const HELIBIKE_PAD = "ZR/ZL on and back · left stick turns, climbs · A up · B: minigun · RB: rockets · Y off";

const BRAKE = 24, REVERSE = 8; // m/s², m/s
const COAST = 0.55; // per second: let go, it slows
const CLIMB = 15, SINK = 13; // m/s
const LIFTING = 2.6; // per second: getting up to that, and stopping again
const CUSHION = 0.9; // metres it keeps off the ground
const LOOK_AHEAD = 0.45; // seconds: it's lifted for the hill it's coming to
const TURN = 1.9, TURN_FAST = 1; // rad/s, at a standstill and flat out
const LEAN = 0.62, NOD = 0.16; // radians
const EASE = 5; // per second: into its lean, and out of it
const G = 9.8, FALLING = 30, SOFT = 7; // (its jets out: how fast it falls at most, and what it stands on its skids)
const TICKOVER = 0.35;

const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));

export function stepHoverbike(a: Aircraft, input: FlightInput, dt: number, ground: (x: number, z: number) => number): "takeoff" | "landed" | "crash" | undefined {
  const { thrust, drag, gear } = AIRCRAFT.helibike;
  const go = clamp(input.throttle), steer = clamp((input.turn ?? 0) + input.roll - input.yaw), lift = clamp((input.tilt ?? 0) + input.pitch + (input.rise ?? 0));
  const effort = a.grounded && !go && lift <= 0 ? 0 : TICKOVER + (1 - TICKOVER) * Math.max(Math.abs(go), lift, 0);
  const runs = powered(a, effort, dt, 30) && !a.failed;
  a.throttle += ((runs ? effort : 0) - a.throttle) * Math.min(1, EASE * dt);
  const boost = burnNitrous(a, runs && !!input.nitro && go > 0, dt);
  a.q = a.fall = a.stalled = undefined;
  if (a.grounded) {
    a.speed *= Math.max(0, 1 - 4 * dt);
    a.pitch = a.roll = a.climb = 0;
    a.y = ground(a.x, a.z) + gear;
    if (!runs || !effort) return undefined;
    a.grounded = false;
    return "takeoff";
  }

  // along: pushed, braked, or slowing by itself; flat out where its push and the air balance
  const power = runs ? a.power ?? 1 : 0;
  if (go > 0) a.speed += go * thrust * power * boost * dt;
  else if (go < 0 && runs) a.speed = a.speed > 0 ? Math.max(0, a.speed - BRAKE * dt) : Math.max(-REVERSE, a.speed + go * 0.5 * BRAKE * dt);
  else a.speed -= a.speed * COAST * (runs && Math.abs(a.speed) < 6 ? 3 : 1) * dt;
  a.speed -= a.speed * Math.abs(a.speed) * drag * dt;
  if (!go && Math.abs(a.speed) < 0.05) a.speed = 0;

  // round, leaning into it; its nose down as it pulls away, and up as it climbs
  const fast = Math.min(1, Math.abs(a.speed) / 40);
  a.heading -= steer * (TURN + (TURN_FAST - TURN) * fast) * (runs ? 1 : 0.3) * dt;
  a.roll += (steer * LEAN * (0.3 + 0.7 * fast) - a.roll) * Math.min(1, EASE * dt);
  a.pitch += (clamp(lift * 0.2 - go * NOD, -0.3, 0.3) - a.pitch) * Math.min(1, EASE * dt);

  if (runs) a.climb += (lift * (lift > 0 ? CLIMB : SINK) - a.climb) * Math.min(1, LIFTING * dt);
  else a.climb = Math.max(-FALLING, a.climb - G * dt);
  const fx = -Math.sin(a.heading), fz = -Math.cos(a.heading);
  a.x += fx * a.speed * dt;
  a.z += fz * a.speed * dt;
  a.y += a.climb * dt;

  const floor = ground(a.x, a.z), ahead = Math.max(floor, ground(a.x + fx * a.speed * LOOK_AHEAD, a.z + fz * a.speed * LOOK_AHEAD));
  const landing = runs && lift < 0 && Math.abs(a.speed) < 8;
  if (runs && !landing && a.y < ahead + gear + CUSHION) {
    a.y += (ahead + gear + CUSHION - a.y) * Math.min(1, 7 * dt);
    a.climb = Math.max(0, a.climb);
  }
  if (a.y > floor + gear) return undefined;
  a.y = floor + gear;
  if (runs && !landing) return undefined; // (a bump in the way of it: over, not into it)
  if (!runs && -a.climb > SOFT && !a.unbreakable) {
    a.wrecked = true;
    a.speed = 0;
    return "crash";
  }
  a.grounded = true;
  a.climb = a.pitch = a.roll = 0;
  return "landed";
}
