import { SOUNDS, type SoundName } from "../audio/catalogue";

/**
 * What a player's done that the others on their server see and hear (shared/together.ts takes it there): shots, what's
 * thrown and launched, and where it goes off; and what's done to them and theirs. Whoever it's done to works out what it
 * does: each game keeps its own player's health and vehicles.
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
  | { is: "burst"; round: RoundKind; id?: number; at: Vec; radius?: number; harm?: number }
  | { is: "sound"; name: SoundName; at: Vec }
  /** Another player (`who`: which) hit, with what. */
  | { is: "hit"; who: string; harm: number; how: string }
  /** One of another player's vehicles shot, `at` and `way` in its own frame; or taken. */
  | { is: "dent"; who: string; car: number; at: Vec; way: Vec; harm: number; how: string }
  | { is: "took"; who: string; car: number }
  /** They've died: whoever killed them, and what of. */
  | { is: "died"; by?: string; how: string };
/** One of them as it's sent: which it is, counting from the first, and when (the sender's own seconds). */
export type Done = Deed & { n: number; t: number };

const FAR = 1e6;
const vec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Math.abs(x) <= FAR);
const num = (v: unknown, most = FAR): v is number => typeof v === "number" && Math.abs(v) <= most;
const text = (v: unknown, most: number): v is string => typeof v === "string" && v.length <= most;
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
    if (r.is === "burst" && kind(r.round) && vec(r.at)) return [{ n, t, is: "burst", round: r.round, at: r.at, ...(num(r.id) ? { id: r.id } : {}), ...(num(r.radius, 20) && num(r.harm, 500) && r.radius > 0 && r.harm > 0 ? { radius: r.radius, harm: r.harm } : {}) }];
    if (r.is === "sound" && typeof r.name === "string" && Object.hasOwn(SOUNDS, r.name) && vec(r.at)) return [{ n, t, is: "sound", name: r.name as SoundName, at: r.at }];
    if (r.is === "hit" && text(r.who, 60) && num(r.harm, 500) && r.harm > 0 && text(r.how, 40)) return [{ n, t, is: "hit", who: r.who, harm: r.harm, how: r.how }];
    if (r.is === "dent" && text(r.who, 60) && num(r.car, 1e9) && vec(r.at) && vec(r.way) && num(r.harm, 500) && r.harm > 0 && text(r.how, 40)) return [{ n, t, is: "dent", who: r.who, car: r.car, at: r.at, way: r.way, harm: r.harm, how: r.how }];
    if (r.is === "took" && text(r.who, 60) && num(r.car, 1e9)) return [{ n, t, is: "took", who: r.who, car: r.car }];
    if (r.is === "died" && text(r.how, 60)) return [{ n, t, is: "died", how: r.how, ...(text(r.by, 60) ? { by: r.by } : {}) }];
    return [];
  });
}
/** The most sent at once. */
export const MOST = 80;

const cm = (v: number) => Math.round(v * 100) / 100, fine = (v: number) => Math.round(v * 1e4) / 1e4;
type V3 = { x: number; y: number; z: number };
/** A place, and a way, as they're sent. */
export const placed = (v: V3): Vec => [cm(v.x), cm(v.y), cm(v.z)];
export const pointed = (v: V3): Vec => [fine(v.x), fine(v.y), fine(v.z)];
