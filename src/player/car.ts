import { powered } from "../game/fuel";
import type { Bmx } from "../items/bmx";
/**
 * A small car driven over the terrain.
 *
 * This is a simple model, not a physics engine: a bicycle model for steering,
 * engine, brakes, drag and rolling resistance along the heading, gravity along
 * the slope under the wheels, and the body resting on the ground at its four
 * wheels. Where the ground falls away faster than gravity can pull the car
 * down (a crest taken fast, a cliff edge, a wall) it leaves the ground and
 * flies on its own momentum until it lands. Heading 0 faces north (-Z);
 * positive heading turns left.
 */
export type Car = {
  x: number;
  z: number;
  /** Height of the ground under the middle of the car. */
  y: number;
  heading: number;
  /** Metres per second along the heading; negative in reverse. */
  speed: number;
  /** Front wheels' angle, radians; positive is left. */
  steerAngle: number;
  /** Nose up is positive. */
  pitch: number;
  /** Left side up is positive. */
  roll: number;
  /** Metres per second upwards. */
  vy: number;
  /** In the air: off a crest, a cliff or a wall. */
  airborne: boolean;
  /**
   * The ground's vertical acceleration under the car (m/s², smoothed over LIFT_TIME): when it's below -g
   * the ground is curving away faster than the car can fall, and it leaves the ground. Unset: just put down.
   */
  lift?: number;
  /** How hard it last came down, metres per second; the game reads it and sets it back to 0. */
  impact: number;
  /** Metres per second sideways (positive to the right): how far it is sliding rather than rolling. */
  slip: number;
  /** The body leaning on its springs: out of a corner (radians, right side down positive) and nose down under braking (negative). */
  lean: number;
  dive: number;
  /** How battered it is, 0 (as new) to 100 (wrecked: it won't go). */
  damage: number;
  /** The hardest it hit something solid since the game last looked, m/s; the game reads it and sets it back to 0. */
  crash: number;
  contact?: {x:number; y:number; z:number};
  /** That hit: the way it pushed in (over the ground, a unit vector) and how fast; the game dents it there and clears it. */
  struck?: { x: number; z: number; speed: number };
  /** Its flat tyres, a bit each: left front 1, right front 2, left rear 4, right rear 8 (battered.ts). */
  flats?: number;
  /** Turning from a knock, radians a second (positive left), till its tyres stop it. */
  spin?: number;
  /** Engine power, times stock (God mode); top speed rises with it. */
  tune?: number;
  /** A hard limit on speed (a bicycle's legs), metres a second. */
  topSpeed?: number;
  /** How a vehicle that isn't a car handles (carKinds.ts fitCar): its wheels' spacing along and across, metres; how wide
   * it is among solid things, and how far before and behind its middle its ends are, as wide (car.ts CAR_RADIUS, one
   * circle, unset); on tracks, so it turns on the spot; the share of a knock's damage it takes; and how much
   * further back than a car's the camera rides. */
  wheelbase?: number;
  track?: number;
  radius?: number;
  ends?: number;
  /** So heavy (a bus, a tank) that a lamppost or a tree goes down in front of it at any speed (world/knockDown.ts). */
  heavy?: boolean;
  tracked?: boolean;
  /** How much more grip its wings press out of the road at speed, a share of the tyres' own (a racer's; DOWNFORCE_AT). */
  downforce?: number;
  /** A handbrake turn, till the tyres have caught it again: which way it was going (-1: in reverse) and how fast it's swinging round, rad/s. */
  drift?: { way: 1 | -1; rate: number };
  armour?: number;
  back?: number;
  /** The nitrous tank, 0 (empty) to 1 (full; unset is full). */
  fuel?: number;
  pedal?: boolean;
  /** A BMX's hops and tricks (items/bmx.ts): Space hops it, and isn't its brake. */
  bmx?: Bmx;
  unlimitedFuel?: boolean;
  nitrous?: number;
  /** Burning nitrous this step (for the flame at the exhaust and the gauge). */
  boosting?: boolean;
};

const SAFE_HIT = 3; // m/s: bumps below this leave no mark
const WRECKED = 100;

/** Damage done by hitting something at `speed` m/s: nothing for a bump, rising faster than the speed, a wreck at about 30 m/s. */
export function crashDamage(speed: number): number {
  const over = Math.max(0, speed - SAFE_HIT);
  return Math.min(WRECKED, 1.1 * over ** 1.5);
}

/** Share of the engine's power left after `damage`: all of it until half-wrecked, then falling away, nothing when wrecked. */
export function enginePower(damage: number): number {
  if (damage >= WRECKED) return 0;
  return 1 - Math.max(0, damage - 50) / 80;
}
/** `nitro`: Shift held (L3 on a controller), burning nitrous for more power while there's any in the tank. */
/** (`hop`, a shoulder button, and `tilt`, the left stick back (positive) or forward: a BMX's only.) */
export type CarInput = { throttle: number; steer: number; handbrake: boolean; nitro?: boolean; hop?: boolean; tilt?: number };

/**
 * Nitrous, from a tank (`v.nitrous`, 0 to 1, unset full) the same in every vehicle: burnt while `want`ed (Shift
 * held, foot down) and there's any, at NITRO_BURN a second; filling again at NITRO_FILL while it isn't; run dry, it
 * waits for NITRO_RELIGHT of a tank before it burns again (not a sputter of each drop as it fills). Sets
 * `v.boosting`; returns the power's multiplier (NITRO while it burns, else 1).
 */
export function burnNitrous(v: { nitrous?: number; boosting?: boolean }, want: boolean, dt: number): number {
  const tank = v.nitrous ?? 1;
  v.boosting = want && tank > 0 && (!!v.boosting || tank >= NITRO_RELIGHT);
  v.nitrous = v.boosting ? Math.max(0, tank - NITRO_BURN * dt) : Math.min(1, tank + NITRO_FILL * dt);
  return v.boosting ? NITRO : 1;
}

/** The nitrous gauge, for the vehicle line under the place name: how full the tank is (`t` translates its word). */
export function nitrousText(v: { nitrous?: number }, t: (s: string) => string): string {
  return ` · ${t("nitrous")} ${Math.round((v.nitrous ?? 1) * 100)}%`;
}

/** Nitrous: the engine's power times this while it burns, and a bicycle's limit times NITRO_TOP. */
export const NITRO = 2.4;
const NITRO_TOP = 1.5;
const NITRO_BURN = 1 / 6; // of a full tank a second: 6 s of it
const NITRO_FILL = 1 / 15; // a second, while it isn't burning: full again in 15 s
const NITRO_RELIGHT = 0.2; // of a tank, before it burns again once run dry

/** What the wheels are on: tyre grip (friction coefficient) and rolling resistance in m/s². */
export type Surface = { grip: number; rolling: number };
export const ROAD_SURFACE: Surface = { grip: 0.9, rolling: 0.25 };
/** Grass, mud and rough ground: half the grip and much more drag. */
export const GROUND_SURFACE: Surface = { grip: 0.45, rolling: 1.2 };

/** Metres: how wide a car is, for keeping clear of walls. */
export const CAR_RADIUS = 1.15;
/** Metres the camera trails the car. */
export const CHASE_DISTANCE = 11; // (6.5 was close enough that the bonnet hid the road ahead; 9.5 the 2.9 m car)
export const WHEELBASE = 2.43; // metres: a small hatchback, a Micra's
export const TRACK = 1.47;
const ENGINE = 5.2; // metres per second squared in low gear: enough to pull up a 45% hill
// Above about 25 mph the engine's power, not its low gearing, is the limit, so
// acceleration falls away as speed rises: about 8 s to 60 mph, 90 mph flat out.
const POWER = 66; // watts per kilogram
const REVERSE_ENGINE = 3.0;
const BIKE_REVERSE = 1.5; // m/s: walking a bicycle backwards
const MAX_REVERSE = 8.0; // metres per second
const BRAKE = 9.0;
const HANDBRAKE = 12.0;
const DRAG = 0.00086; // air drag per (m/s) squared: with POWER, top speed is about 40 m/s (90 mph)
const GRAVITY = 9.81;
const MAX_STEER = 0.85; // radians at a standstill: tighter than a real car's 0.6, to get round a street corner without a wide sweep
const STEER_FADE = 22; // metres per second at which the lock has halved
const TRACK_TURN = 1; // radians per second a tracked vehicle turns at a standstill
const STEER_RATE = 5; // radians per second the wheels can turn
const DOWNFORCE_AT = 45; // m/s (100 mph): the speed a racer's wings press by its `downforce` at; twice that at twice the speed, and no more
// A handbrake turn: the back wheels locked and the wheel turned, the back swings out and round for as long as it's held
const SWING = 2.9; // rad/s it swings round at, on full lock: a corner in half a second, and right round in a little over one
const SWING_FROM = 6; // m/s below which it swings less: the back tyres hold
const SWING_FAST = 50; // m/s over 20 at which it swings half as fast
const SWING_UP = 25; // rad/s²: how quickly the swing comes on, and stops
const LOCKED_BACK = 0.7; // share of the brakes given up: only the back wheels are held, so it keeps going round
const CATCH = 2; // times their grip the tyres catch the slide with, once the handbrake's off
const CARRY = 0.6; // share of the slide that goes into driving on the new way, foot down
const TYRES = 2; // the tyres hold this much better sideways than the ground alone would: it turns in when asked, and tightly
const STILL = 1e-3;
const CLIFF = 0.87; // radians (50 degrees): a face this steep stops the car like a wall
const LIFT_TIME = 0.1; // seconds the ground's curve is smoothed over (the springs: a kink between two of its triangles doesn't throw the car)
const LAND_LOSS = 0.04; // share of speed lost per m/s of landing impact, up to half
const LOOSE = 0.6; // grip below this is loose ground: grass, mud, gravel
const REAR_HANDBRAKE = 0.28; // share of the rear tyres' sideways grip left with the handbrake on
const SCRUB = 0.35; // per second: speed a sliding car loses to its tyres scrubbing sideways
const LEAN_PER_G = 0.05; // radians the body leans per g of cornering
const DIVE_PER_G = 0.035; // radians the nose dips per g of braking
const SPRING = 8; // per second: how quickly the body settles to its lean
const FLAT_DRAG = 1.1; // m/s² each flat tyre drags at, on its rim
const FLAT_GRIP = 0.13, FLAT_POWER = 0.14; // the shares of its grip and its engine each costs
const FLAT_PULL = 0.075; // radians a flat front tyre pulls the wheel round to its own side
/** Metres a flat tyre lets its corner down: near enough onto the rim. */
export const FLAT_DROP = 0.085;
const UNSPIN = 2.2; // per second: a spin from a knock dying away

/** How many of its tyres are flat. */
const flatsOf = (car: Car): number => [1, 2, 4, 8].reduce((n, b) => n + ((car.flats ?? 0) & b ? 1 : 0), 0);
/** Turned by whatever knocked it. */
function spun(car: Car, dt: number): void {
  if (!car.spin) return;
  car.heading += car.spin * dt;
  car.spin *= Math.exp(-UNSPIN * dt);
  if (Math.abs(car.spin) < 0.03) car.spin = 0;
}

export function newCar(x: number, z: number, heading: number): Car {
  return { x, z, y: 0, heading, speed: 0, steerAngle: 0, pitch: 0, roll: 0, vy: 0, airborne: false, impact: 0, slip: 0, lean: 0, dive: 0, damage: 0, crash: 0 };
}

/** Height of the ground under the car: the average under its four wheels. */
function groundUnder(car: Car, ground: (x: number, z: number) => number): number {
  const fx = -Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  const rx = Math.cos(car.heading);
  const rz = -Math.sin(car.heading);
  const hw = (car.wheelbase ?? WHEELBASE) / 2;
  const ht = (car.track ?? TRACK) / 2;
  let sum = 0;
  for (const [a, b] of [[hw, -ht], [hw, ht], [-hw, -ht], [-hw, ht]]) sum += ground(car.x + fx * a + rx * b, car.z + fz * a + rz * b);
  return sum / 4;
}

function settle(car: Car, ground: (x: number, z: number) => number): void {
  const fx = -Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  const rx = Math.cos(car.heading);
  const rz = -Math.sin(car.heading);
  const hw = (car.wheelbase ?? WHEELBASE) / 2;
  const ht = (car.track ?? TRACK) / 2;
  const at = (a: number, b: number) => ground(car.x + fx * a + rx * b, car.z + fz * a + rz * b);
  const low = (b: number) => ((car.flats ?? 0) & b ? FLAT_DROP : 0);
  const fl = at(hw, -ht) - low(1);
  const fr = at(hw, ht) - low(2);
  const rl = at(-hw, -ht) - low(4);
  const rr = at(-hw, ht) - low(8);
  car.y = (fl + fr + rl + rr) / 4;
  car.pitch = Math.atan2((fl + fr - rl - rr) / 2, hw * 2);
  car.roll = Math.atan2((fl + rl - fr - rr) / 2, ht * 2);
}

export function stepCar(
  car: Car,
  input: CarInput,
  dt: number,
  ground: (x: number, z: number) => number,
  surfaceAt: (x: number, z: number) => Surface = () => ROAD_SURFACE,
): void {
  if (dt <= 0) {
    settle(car, ground); // just put down: sit it on the ground, nothing more (no time has passed to move or lean)
    return;
  }
  if (car.airborne) return fly(car, dt, ground);
  const speedAtStart = car.speed;
  const yBefore = car.y;
  settle(car, ground);
  if (Math.abs(car.y - yBefore) > 0.5) (car.vy = 0), (car.lift = undefined); // put down somewhere new, not driven there
  const flats = flatsOf(car), on = surfaceAt(car.x, car.z);
  const surface = flats ? { grip: on.grip * (1 - FLAT_GRIP * flats), rolling: on.rolling + FLAT_DRAG * flats } : on;
  // nitrous: burnt with your foot down and Shift held (burnNitrous)
  // (not rolling backwards with your foot on the gas: that's the brake)
  const driving = input.throttle * car.speed >= 0 || Math.abs(car.speed) < STILL;
  const power = powered(car, driving && !input.handbrake ? Math.abs(input.throttle) : 0, dt, 20);
  const nitro = burnNitrous(car, power && !!input.nitro && input.throttle > 0 && !input.handbrake && car.speed >= -STILL, dt);
  // The tyres can push, brake or hold with no more than their grip on this slope.
  const traction = surface.grip * GRAVITY * Math.cos(car.pitch);

  // What pushes the car along its heading: the engine or brakes, and the slope.
  let drive = 0;
  const going = Math.hypot(car.speed, car.slip);
  const swing = input.handbrake && !car.tracked ? Math.min(1, going / SWING_FROM) : 0; // (none standing still: it's only held)
  let braking = input.handbrake ? HANDBRAKE * (1 - LOCKED_BACK * swing * Math.abs(input.steer)) : 0;
  if (!input.handbrake) {
    if (input.throttle > 0) {
      if (car.speed < -STILL) {
        braking += BRAKE * input.throttle; // rolling backwards: W is the brake first
      } else {
        const tune = power ? (car.tune ?? 1) * nitro : 0;
        const pull = Math.min(ENGINE * tune, (POWER * tune) / Math.max(Math.abs(car.speed), 1e-6)) * enginePower(car.damage) * (1 - FLAT_POWER * flats);
        drive = Math.min(pull * input.throttle, traction);
      }
    } else if (input.throttle < 0) {
      if (car.speed > STILL) braking += BRAKE * -input.throttle;
      else if (power && car.speed > -((car.tune ?? 1) < 1 ? BIKE_REVERSE : MAX_REVERSE)) drive = -Math.min(REVERSE_ENGINE * Math.min(1, car.tune ?? 1) * enginePower(car.damage) * -input.throttle, traction); // a bicycle backs up at a walk
    }
  }
  braking = Math.min(braking, traction);
  const push = drive - GRAVITY * Math.sin(car.pitch);
  const hold = surface.rolling + braking;
  const resist = hold + DRAG * car.speed * car.speed;

  if (car.speed === 0) {
    // at rest: it only moves off if the push beats what holds it
    if (Math.abs(push) > hold) car.speed = (push - Math.sign(push) * resist) * dt;
  } else {
    const next = car.speed + (push - Math.sign(car.speed) * resist) * dt;
    const stopped = next === 0 || Math.sign(next) !== Math.sign(car.speed);
    car.speed = stopped && Math.abs(push) <= hold ? 0 : next;
  }

  const lock = MAX_STEER / (1 + Math.abs(car.speed) / STEER_FADE);
  const pull = car.flats ? (((car.flats & 1 ? 1 : 0) - (car.flats & 2 ? 1 : 0)) * FLAT_PULL * Math.min(1, Math.abs(car.speed) / 6)) : 0;
  const target = Math.max(-lock, Math.min(lock, -input.steer * lock + pull));
  const turn = STEER_RATE * dt;
  car.steerAngle += Math.min(turn, Math.max(-turn, target - car.steerAngle));
  car.steerAngle = Math.min(lock, Math.max(-lock, car.steerAngle));

  const fromX = car.x;
  const fromZ = car.z;
  const fromY = car.y;
  const fromPitch = car.pitch;
  const speedBefore = speedAtStart;

  // Turning: the front tyres can only pull the car round as hard as their grip
  // allows (understeer past it).
  const u = car.speed;
  const press = 1 + (car.downforce ?? 0) * Math.min(2, Math.abs(u) / DOWNFORCE_AT);
  const lateralGrip = surface.grip * GRAVITY * TYRES * press;
  let yawRate = (u / (car.wheelbase ?? WHEELBASE)) * Math.tan(car.steerAngle);
  // on tracks: one driven against the other, standing still too, and the same way round in reverse
  if (car.tracked) yawRate = (car.steerAngle / MAX_STEER) * TRACK_TURN * (car.fuel === 0 && !car.unlimitedFuel ? 0 : enginePower(car.damage));
  const limit = lateralGrip / Math.max(Math.abs(u), 1);
  yawRate = Math.max(-limit, Math.min(limit, yawRate));
  // the handbrake pulled with the wheel turned: the back lets go and swings round, by how fast it's going whichever
  // way it now points (its speed along its own nose is nothing halfway round)
  if (swing && input.steer && !car.drift) car.drift = { way: u < 0 ? -1 : 1, rate: yawRate };
  const { drift } = car;
  if (drift) {
    const round = (SWING * swing * Math.min(1, WHEELBASE / (car.wheelbase ?? WHEELBASE))) / (1 + Math.max(0, going - 20) / SWING_FAST);
    const to = input.handbrake ? drift.way * (car.steerAngle / lock) * round : yawRate;
    drift.rate += Math.max(-SWING_UP * dt, Math.min(SWING_UP * dt, to - drift.rate));
    if (!input.handbrake && Math.abs(car.slip) < 0.3 && Math.abs(drift.rate - yawRate) < 0.01) car.drift = undefined;
    yawRate = drift.rate;
  }
  // the velocity stays where it was while the body turns; seen from the car
  // it now has a sideways part, which the rear tyres then work to cancel
  const fx0 = -Math.sin(car.heading);
  const fz0 = -Math.cos(car.heading);
  const vx = fx0 * u + Math.cos(car.heading) * car.slip;
  const vz = fz0 * u - Math.sin(car.heading) * car.slip;
  car.heading += yawRate * dt;
  spun(car, dt);
  const fx = -Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  const rx = Math.cos(car.heading);
  const rz = -Math.sin(car.heading);
  let along = vx * fx + vz * fz;
  let side = vx * rx + vz * rz;
  // on tarmac the rear holds a little better than the front (it runs wide, safely); on loose ground the rear lets go first
  const rearShare = surface.grip >= LOOSE ? 1.1 : 0.8;
  const rearGrip = lateralGrip * rearShare * (input.handbrake ? REAR_HANDBRAKE / press : drift ? CATCH : 1) * dt;
  const sliding = Math.abs(side) > rearGrip, was = side;
  side = Math.sign(side) * Math.max(0, Math.abs(side) - rearGrip);
  if (drift) {
    // caught with your foot down, it drives off the way it now points (and never faster than it was sliding)
    if (!input.handbrake && input.throttle > 0) along = Math.min(along + CARRY * input.throttle * Math.abs(was - side), Math.max(along, Math.sqrt(along * along + was * was - side * side)));
  } else if (sliding) along -= Math.sign(along) * Math.min(Math.abs(along), SCRUB * Math.abs(side) * dt * 10);
  car.speed = Math.abs(along) < STILL && Math.abs(side) < STILL ? 0 : along;
  const legs = car.topSpeed !== undefined ? car.topSpeed * (car.boosting ? NITRO_TOP : 1) : undefined;
  if (legs !== undefined && Math.abs(car.speed) > legs) car.speed = Math.sign(car.speed) * legs;
  car.slip = side;

  // the body on its springs: leaning out of the turn, nose dipping under braking
  const cornering = (u * yawRate) / GRAVITY / press; // (a racer's are as much stiffer as it's pressed down)
  const braking_g = (car.speed - speedBefore) / dt / GRAVITY;
  const k = Math.min(1, SPRING * dt);
  car.lean += (cornering * LEAN_PER_G - car.lean) * k;
  car.dive += (Math.max(-1, Math.min(1, braking_g)) * DIVE_PER_G - car.dive) * k;

  // speed is along the slope; on the map the car covers less ground
  car.x += (fx * car.speed * Math.cos(car.pitch) + rx * car.slip) * dt;
  car.z += (fz * car.speed * Math.cos(car.pitch) + rz * car.slip) * dt;
  settle(car, ground);

  if (Math.abs(car.pitch) > CLIFF && car.speed * car.pitch > 0) {
    // drove at a face too steep to mount: it stops the car where it was
    car.x = fromX;
    car.z = fromZ;
    car.speed = 0;
    car.vy = 0;
    settle(car, ground);
    return;
  }

  // How fast is the ground under it falling away? Over a crest taken fast (the ground curving away faster
  // than the car falls: v²κ > g), or off an edge, its vertical acceleration is below -g: the car can't
  // follow it, and leaves the ground. Smoothed (the springs), so a kink between two of the ground's
  // triangles doesn't throw it; an edge or a real crest does.
  const vyGround = (car.y - fromY) / dt;
  const fresh = car.lift === undefined;
  const lift = fresh ? 0 : (car.lift! + ((vyGround - car.vy) / dt - car.lift!) * Math.min(1, dt / LIFT_TIME));
  if (!fresh && lift < -GRAVITY && Math.abs(car.speed) > 1) {
    car.airborne = true;
    car.lift = undefined;
    car.y = fromY + car.vy * dt - 0.5 * GRAVITY * dt * dt; // (where it would be, simply falling)
    car.vy -= GRAVITY * dt;
    car.pitch = fromPitch;
    car.speed *= Math.cos(fromPitch); // from here on, speed is across the ground
    return;
  }
  car.lift = lift;
  car.vy = vyGround;
}

/** In the air: no grip, so no engine, brakes or steering; gravity and a little air drag. */
function fly(car: Car, dt: number, ground: (x: number, z: number) => number): void {
  car.speed -= Math.sign(car.speed) * DRAG * car.speed * car.speed * dt;
  car.heading += (car.spin ?? 0) * dt;
  car.vy -= GRAVITY * dt;
  car.x += (-Math.sin(car.heading) * car.speed + Math.cos(car.heading) * car.slip) * dt;
  car.z += (-Math.cos(car.heading) * car.speed - Math.sin(car.heading) * car.slip) * dt;
  car.y += car.vy * dt;
  // the nose drops as it falls
  const along = Math.atan2(car.vy, Math.abs(car.speed) + 0.5) * Math.sign(car.speed || 1);
  car.pitch += (along - car.pitch) * Math.min(1, dt * 1.5);
  if (car.y > groundUnder(car, ground)) return;
  // down: the bump takes some speed off, more the harder it lands, and bends things
  car.impact = Math.max(car.impact, -car.vy);
  car.damage = Math.min(WRECKED, car.damage + crashDamage(-car.vy * 0.7) * (car.armour ?? 1));
  car.airborne = false;
  car.vy = 0;
  car.lift = undefined;
  car.speed *= 1 - Math.min(0.5, LAND_LOSS * Math.max(0, car.impact - 2)); // a soft touchdown costs nothing
  settle(car, ground);
}
