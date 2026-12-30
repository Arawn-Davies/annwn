import type { Sight } from "./sights";

/**
 * The mark round your crosshair when something of yours lands on another player: white, red if it's killed them, and gold
 * if nothing hurts them (God Mode). What does the harm is their own game (shared/online.ts), so this is all you'd see of it.
 */
export type Landed = "hit" | "kill" | "none";
const LASTS = { hit: 0.22, none: 0.3, kill: 0.7 };
const APART = 0.1; // seconds between its sounds: a flamethrower lands fourteen times a second

export function createHitMark(sound: (name: "hit" | "kill" | "click") => void) {
  let clock = 0, quiet = 0, now: { how: Landed; until: number } | undefined;
  return {
    landed(how: Landed) {
      if (how === "kill" || clock >= quiet) sound(how === "none" ? "click" : how), (quiet = clock + APART);
      if (how !== "kill" && now?.how === "kill" && clock < now.until) return;
      now = { how, until: clock + LASTS[how] };
    },
    step: (dt: number) => void (clock += dt),
    sights: (): Sight[] => (now && clock < now.until ? [{ shape: now.how }] : []),
  };
}
