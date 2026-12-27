/**
 * The BMX: a bicycle that hops. Hold Space (A, or RB, on a controller) and let go, and it bunnyhops, higher the longer
 * it was held; in the air steering spins it, and W and S (the triggers, or the left stick up and down) flip it over.
 * Down straight, and the trick's named; down crooked, and you come off. It's ridden as any bicycle is otherwise
 * (player/car.ts), but Space hops and doesn't brake: S does. The state rides on the car (`car.bmx`), stepped by
 * driveStep, so the web game and the ports have the same.
 */
import type { Car, CarInput } from "../player/car";
import { BIKE_POWER, BIKE_TOP } from "./bikes";
import { MOTORBIKE_POWER, MOTORBIKE_TOP } from "./motorbikes";

/** Of the car's pull, and m/s: quicker off the mark than a bicycle, and geared lower. */
export const BMX_POWER = 0.6;
export const BMX_TOP = 9.5;
/** How many are left about the towns, as motorbikes are (bikesByRoad), and the seed that places them. */
export const BMXES = 30;
export const BMX_SEED = 53;
export const BMX_COLOURS = [0xd81e5b, 0x18a999, 0xf2c14e, 0x2b2d42, 0xe8e8e8];
export const bmxColourFor = (b: { x: number; z: number }) => BMX_COLOURS[Math.floor(Math.abs(b.x * 5 + b.z * 3)) % BMX_COLOURS.length];

export const BMX_KEYS = "Hold Space, let go: hop · in the air A/D spin, W/S flip · E off";
export const BMX_PAD = "Hold A, let go: hop · RB: a quick hop · in the air, left stick spins and flips · Y off";

/** Which of the three a bike is, and what each has. */
type Kind = { motor?: boolean; bmx?: boolean };
export const bikePower = (b: Kind) => (b.motor ? MOTORBIKE_POWER : b.bmx ? BMX_POWER : BIKE_POWER);
export const bikeTop = (b: Kind) => (b.motor ? MOTORBIKE_TOP : b.bmx ? BMX_TOP : BIKE_TOP);
export const bikeName = (b: Kind) => (b.motor ? "motorbike" : b.bmx ? "BMX" : "bicycle");
/** The ridden meshes' key: the paint, a motorbike's negated and a BMX's past any colour, so no two kinds share one. */
export const bikePaintKey = (b: Kind, paint: number) => (b.motor ? -paint - 1 : b.bmx ? paint + 0x1000000 : paint);

export type Bmx = {
  /** Seconds the hop's been held; undefined when it isn't. */
  held?: number;
  /** In the air: how far round and over it's gone (radians: positive to the left, and backwards). On the ground, what's left of them, easing off. */
  spin: number;
  flip: number;
  air: boolean;
  hopped: boolean;
  /** Steering and pedalling, held as it left the ground, turn nothing till they're let go: W held isn't a front flip. */
  steerFree: boolean;
  tiltFree: boolean;
  /** The slope it left the ground at, easing level. */
  pitch: number;
  /** What it's just done, to be said, and that you've come off: the game reads them and clears them. */
  trick?: string;
  bailed?: boolean;
};
export const newBmx = (): Bmx => ({ spin: 0, flip: 0, air: false, hopped: false, steerFree: false, tiltFree: false, pitch: 0 });

const HOP_MIN = 3.2; // m/s up for a tap: half a metre
const HOP_MAX = 6; // and held for FULL seconds: 1.8 m, 1.2 s in the air
const FULL = 0.7;
const SPIN = 7; // radians a second
const FLIP = 7.2;
const LEVEL = 5; // per second: near enough upright with nothing held, it comes straight
const NEAR = 0.9; // radians off that still counts as near enough
const FLIP_OK = 0.75; // radians off upright, and off square, you can land it at
const SPIN_OK = 0.8;
const SETTLE = 9; // per second: the last of it, on the ground
const SOFT = 7.5; // m/s: a straight landing below this costs no speed and bends nothing
const PRESSED = 0.3;
const TURN = Math.PI * 2;
const over = (a: number, by: number) => a - by * Math.round(a / by);

/** Before the car's step: `input` as the bicycle under it should have it, the hop sprung if it's been let go. */
export function rideBmx(car: Car, b: Bmx, input: CarInput, dt: number): CarInput {
  const hop = input.handbrake || !!input.hop;
  if (!car.airborne) {
    if (hop) b.held = (b.held ?? 0) + dt;
    else if (b.held !== undefined) {
      car.vy = Math.max(0, car.vy) + HOP_MIN + (HOP_MAX - HOP_MIN) * Math.min(1, b.held / FULL);
      car.airborne = true;
      car.lift = undefined;
      car.speed *= Math.cos(car.pitch); // (in the air, speed's across the ground)
      b.held = undefined;
      b.hopped = true;
    }
  } else b.held = undefined;
  return { ...input, handbrake: false };
}

/** After it: spinning and flipping in the air, and how it came down. `before`: the car as it was before the step. */
export function flyBmx(car: Car, b: Bmx, input: CarInput, dt: number, before: { speed: number; damage: number }): void {
  if (car.airborne) {
    if (!b.air) {
      b.air = true;
      b.spin = b.flip = 0;
      b.pitch = car.pitch;
      b.steerFree = b.tiltFree = false;
    }
    const tilt = Math.max(-1, Math.min(1, (input.tilt ?? 0) - input.throttle)); // (back, S or LT: a back flip)
    if (Math.abs(input.steer) < PRESSED) b.steerFree = true;
    if (Math.abs(tilt) < PRESSED) b.tiltFree = true;
    const turning = b.steerFree && Math.abs(input.steer) >= PRESSED, tipping = b.tiltFree && Math.abs(tilt) >= PRESSED;
    if (turning) b.spin -= input.steer * SPIN * dt;
    else if (Math.abs(over(b.spin, Math.PI)) < NEAR) b.spin -= over(b.spin, Math.PI) * Math.min(1, LEVEL * dt);
    if (tipping) b.flip += tilt * FLIP * dt;
    else if (Math.abs(over(b.flip, TURN)) < NEAR) b.flip -= over(b.flip, TURN) * Math.min(1, LEVEL * dt);
    b.pitch *= Math.max(0, 1 - 2 * dt);
    car.pitch = b.pitch; // (not the nose dropping after its fall, as a car's does)
    return;
  }
  if (b.air) {
    b.air = false;
    if (Math.abs(over(b.flip, TURN)) > FLIP_OK || Math.abs(over(b.spin, Math.PI)) > SPIN_OK) b.bailed = true;
    else {
      b.trick = trickName(b.spin, b.flip, b.hopped);
      if (car.impact < SOFT) (car.speed = before.speed), (car.damage = before.damage);
    }
    b.hopped = false;
    // what's left of the flip, and a half turn landed backwards brought on round
    b.flip = over(b.flip, TURN);
    b.spin = over(b.spin, TURN);
  }
  const k = Math.min(1, SETTLE * dt);
  b.flip -= b.flip * k;
  b.spin -= b.spin * k;
}

const TIMES = ["", "", "Double ", "Triple "];
/** What a landed jump was: "360 backflip", "Bunny hop"; nothing for a bump that only left the ground. */
export function trickName(spin: number, flip: number, hopped: boolean): string | undefined {
  const halves = Math.abs(Math.round(spin / Math.PI)), flips = Math.abs(Math.round(flip / TURN));
  const over = flips ? `${TIMES[flips] ?? `${flips}x `}${flip > 0 ? "backflip" : "front flip"}` : "";
  const name = [halves ? String(halves * 180) : "", halves ? over.toLowerCase() : over].filter(Boolean).join(" ");
  return name ? name[0].toUpperCase() + name.slice(1) : hopped ? "Bunny hop" : undefined;
}

const MIDDLE = 0.75; // metres up: what it turns about, between the bike and its rider
type Posed = { position: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number } };
/** The bike and rider turned as the trick has them, over the car's own place and lean (rotation order YXZ). */
export function poseBmx(mesh: Posed, b: Bmx): void {
  if (!b.flip && !b.spin) return;
  mesh.rotation.x += b.flip;
  mesh.rotation.y += b.spin;
  // about its middle, not its wheels: put back by how far that moved
  const back = MIDDLE * Math.sin(b.flip);
  mesh.position.x -= back * Math.sin(mesh.rotation.y);
  mesh.position.z -= back * Math.cos(mesh.rotation.y);
  mesh.position.y += MIDDLE * (1 - Math.cos(b.flip));
}
