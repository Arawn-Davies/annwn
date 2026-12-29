import { SOUNDS, type SoundName } from "../audio/catalogue";

/**
 * What a player's done that the others on their server see and hear (shared/together.ts takes it there): shots, what's
 * thrown and launched, and where it goes off. What each does to the street is only its own game's.
 */
type Vec = [number, number, number];
export const ROUNDS = ["shell", "rocket", "bullet", "missile", "shell40", "grenade", "petrol", "flame", "nuke", "mine"] as const;
/** What flies: a tank's shell, a helibike's bullets, and what's sent from the hand (mounted.ts). */
export type RoundKind = (typeof ROUNDS)[number];
export type Deed =
  /** A bullet from the hand, and where it went. */
  | { is: "bullet"; from: Vec; to: Vec }
  /** Something sent off; one that's after something turning; and it going off, or whatever else burst. */
  | { is: "round"; round: RoundKind; id: number; from: Vec; way: Vec; speed: number; hand?: boolean }
  | { is: "turn"; id: number; at: Vec; way: Vec }
  | { is: "burst"; round: RoundKind; id?: number; at: Vec }
  | { is: "sound"; name: SoundName; at: Vec };
/** One of them as it's sent: which it is, counting from the first, and when (the sender's own seconds). */
export type Done = Deed & { n: number; t: number };

const FAR = 1e6;
const vec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Math.abs(x) <= FAR);
const num = (v: unknown, most = FAR): v is number => typeof v === "number" && Math.abs(v) <= most;
const kind = (v: unknown): v is RoundKind => ROUNDS.includes(v as RoundKind);

/** What another game says its player's done: only what's a deed, nothing taken on trust. */
export function deedsFrom(raw: unknown): Done[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-MOST).flatMap((r): Done[] => {
    if (!r || typeof r !== "object" || !num(r.n, 1e12) || !num(r.t, 1e9)) return [];
    const { n, t } = r;
    if (r.is === "bullet" && vec(r.from) && vec(r.to)) return [{ n, t, is: "bullet", from: r.from, to: r.to }];
    if (r.is === "round" && kind(r.round) && num(r.id) && vec(r.from) && vec(r.way) && num(r.speed, 2000)) return [{ n, t, is: "round", round: r.round, id: r.id, from: r.from, way: r.way, speed: r.speed, ...(r.hand === true ? { hand: true } : {}) }];
    if (r.is === "turn" && num(r.id) && vec(r.at) && vec(r.way)) return [{ n, t, is: "turn", id: r.id, at: r.at, way: r.way }];
    if (r.is === "burst" && kind(r.round) && vec(r.at)) return [{ n, t, is: "burst", round: r.round, at: r.at, ...(num(r.id) ? { id: r.id } : {}) }];
    if (r.is === "sound" && typeof r.name === "string" && Object.hasOwn(SOUNDS, r.name) && vec(r.at)) return [{ n, t, is: "sound", name: r.name as SoundName, at: r.at }];
    return [];
  });
}
/** The most sent at once. */
export const MOST = 80;

/** Another player's (`by`) deed, seen and heard here. */
export function see(d: Deed, by: string, now: number, on: {
  combat?: { theirs: (d: Deed & { is: "bullet" }, now: number) => void };
  mounted?: { theirs: (d: Deed & { is: "round" | "turn" | "burst" }, by: string, now: number) => void };
  sound: (name: SoundName, at: { x: number; y: number; z: number }) => void;
}): void {
  if (d.is === "sound") on.sound(d.name, { x: d.at[0], y: d.at[1], z: d.at[2] });
  else if (d.is === "bullet") on.combat?.theirs(d, now);
  else on.mounted?.theirs(d, by, now);
}

const cm = (v: number) => Math.round(v * 100) / 100, fine = (v: number) => Math.round(v * 1e4) / 1e4;
type V3 = { x: number; y: number; z: number };
/** A place, and a way, as they're sent. */
export const placed = (v: V3): Vec => [cm(v.x), cm(v.y), cm(v.z)];
export const pointed = (v: V3): Vec => [fine(v.x), fine(v.y), fine(v.z)];
