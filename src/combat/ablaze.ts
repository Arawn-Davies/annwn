import type { Fire } from "../world/explosions";

/**
 * On fire. A flamethrower's flame hardly hurts by itself: it sets whoever it touches alight, and it's the burning that
 * does the harm, till it's burnt out or they go into water, any water. The same for you, the other players and everyone
 * about; shared by the web game and the native ports.
 */
export const BURNS = {
  /** Seconds alight after the last of the flames, and the health each takes (so a touch of it leaves you about half). */
  lasts: 6,
  harm: 9,
  /** What each lick of flame takes besides. */
  lick: 1,
  /** How near where a flame ends sets you alight, metres: anybody; and you, by your own. */
  reach: 1.7,
  yours: 0.8,
};

type V3 = { x: number; y: number; z: number };
/** Someone alight: the seconds left of it, whether it was you that did it, and the fire that's drawn on them. */
export type Alight = { left: number; mine?: boolean; fire?: Fire };
/** Draws (or moves) the fire on someone whose feet are at `at`, with `left` seconds to go: none, and it's out. */
export type Blaze = (at: V3, left: number, was?: Fire) => Fire | undefined;

/** `dt` seconds more of it: the harm that did. */
export function burn(a: Alight, dt: number): number {
  const t = Math.min(dt, Math.max(0, a.left));
  a.left -= dt;
  return t * BURNS.harm;
}

/** Whether someone with their feet at `y` is in the water, its surface there at `surface`: wading or swimming, not over it. */
export const soaked = (y: number, surface: number | undefined): boolean => surface !== undefined && y < surface + 0.05;

/** Whether someone with their feet at `at` is standing in one of `fires`. (Not one that's on somebody, or on a car that's
 * still going: those have their own way of burning you.) `now`: the fires' clock. */
export const inFire = (fires: readonly Fire[] | undefined, at: V3, now: number): boolean => !!fires?.some((f) =>
  !f.car && Math.abs(f.y - at.y) < 2.5 && Math.hypot(f.x - at.x, f.z - at.z) < (0.5 + (f.size ?? 1) * 0.7) * Math.min(1, (f.until - now) / FULL));

const SIZE = 1, WIDE = 0.55, FROM = 0.3; // of a burning car's, how wide for it, and how far up them it starts: all round them, and over their head
const DYING = 2; // seconds, the last of it, that it's dying down
const FULL = 6; // (seconds to go that a fire's drawn at its full size with: explosions.ts)
/** The fires on people, kept with the rest of what's burning (each goes where they do); `now`: those fires' clock. */
export const createBlaze = (fires: () => Fire[] | undefined, now: () => number): Blaze => (at, left, was) => {
  const all = fires();
  if (left <= 0 || !all) {
    if (was) was.until = 0;
    return undefined;
  }
  const f: Fire = Object.assign(was ?? { size: SIZE, wide: WIDE, car: true }, { x: at.x, y: at.y + FROM, z: at.z, until: now() + FULL * Math.min(1, left / DYING) });
  if (!all.includes(f)) all.push(f);
  return f;
};
