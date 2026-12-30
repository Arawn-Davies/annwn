import type { Mark, Part } from "../player/battered";
import { CAR_KINDS, type CarKind } from "../player/carKinds";

/** The vehicles a player's game has the running of, as the others are told of them (online.ts). */
type Vec = [number, number, number];
export type CarSeen = {
  /** Which of theirs: 0 is their own car. */
  id: number;
  kind: CarKind;
  paint: number;
  at: Vec;
  /** Which way it faces, nose up, rolled over; and tipped along the slope it's on. */
  turn: Vec;
  lean: number;
  /** East, south and round, a second. */
  go: Vec;
  damage: number;
  is?: "alight" | "burnt";
  /** With them in it (and so drawn with them). */
  driven?: boolean;
  /** After someone, its lights going. */
  lights?: boolean;
  /** One from the traffic: a little longer than its kind. */
  long?: boolean;
  /** How many marks are on it, and (now and then, and when there's a new one) what they are. */
  marks: number;
  worn?: Mark[];
};
export const CARS = 24; // the most told of at once
const WORN = 200, FAR = 1e6;

const nums = (v: unknown, n: number, most: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Math.abs(x) <= most);
const place = (v: unknown, most: number): v is { x: number; y: number; z: number } => !!v && typeof v === "object" && nums([(v as Vec3).x, (v as Vec3).y, (v as Vec3).z], 3, most);
type Vec3 = { x: number; y: number; z: number };
const PARTS: readonly Part[] = ["bumper:front", "bumper:rear", "door:left", "door:right", "mirror:left", "mirror:right", "glass:front", "glass:rear", "glass:left", "glass:right", "lamps:front", "lamps:rear"];

function markFrom(m: unknown): Mark[] {
  const { press: p, off, flat } = (m ?? {}) as { press?: { at: unknown; into: unknown; depth: unknown; reach: unknown }; off?: unknown; flat?: unknown };
  if (p && typeof p === "object" && place(p.at, 20) && place(p.into, 2) && nums([p.depth, p.reach], 2, 5)) {
    const { x, y, z } = p.at, i = p.into;
    return [{ press: { at: { x, y, z }, into: { x: i.x, y: i.y, z: i.z }, depth: p.depth as number, reach: p.reach as number } }];
  }
  if (PARTS.includes(off as Part)) return [{ off: off as Part }];
  if (typeof flat === "number" && Number.isInteger(flat) && flat >= 0 && flat <= 8) return [{ flat }];
  return [];
}

/** What another game says its vehicles are: nothing taken on trust. */
export function carsFrom(raw: unknown): CarSeen[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, CARS).flatMap((c): CarSeen[] => {
    if (!c || typeof c !== "object" || !Number.isInteger(c.id) || c.id < 0 || typeof c.kind !== "string" || !Object.hasOwn(CAR_KINDS, c.kind)) return [];
    if (!nums(c.at, 3, FAR) || !nums(c.turn, 3, 1000) || !nums(c.go, 3, 300) || !nums([c.lean, c.damage, c.paint, c.marks], 4, 0xffffff)) return [];
    return [{
      id: c.id, kind: c.kind as CarKind, paint: Math.max(0, Math.floor(c.paint)), at: [...c.at] as Vec, turn: [...c.turn] as Vec, go: [...c.go] as Vec, lean: c.lean, damage: Math.max(0, Math.min(100, c.damage)), marks: c.marks,
      ...(c.is === "alight" || c.is === "burnt" ? { is: c.is } : {}), ...(c.driven === true ? { driven: true } : {}), ...(c.long === true ? { long: true } : {}), ...(c.lights === true ? { lights: true } : {}),
      ...(Array.isArray(c.worn) ? { worn: (c.worn as unknown[]).slice(0, WORN).flatMap(markFrom) } : {}),
    }];
  });
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
/** `k` of the way from how they were to how they are. */
export function mixCars(was: readonly CarSeen[] | undefined, now: readonly CarSeen[] | undefined, k: number): CarSeen[] | undefined {
  if (!was || !now) return (k < 1 ? was : now) as CarSeen[] | undefined;
  return now.map((c) => {
    const b = was.find((o) => o.id === c.id);
    if (!b || b.kind !== c.kind || Math.hypot(b.at[0] - c.at[0], b.at[2] - c.at[2]) > 60) return c;
    return { ...c, at: b.at.map((v, i) => mix(v, c.at[i], k)) as Vec, turn: b.turn.map((v, i) => mixAngle(v, c.turn[i], k)) as Vec, lean: mix(b.lean, c.lean, k), ...(b.worn && !c.worn ? { worn: b.worn } : {}) };
  });
}

const r2 = (v: number) => Math.round(v * 100) / 100, r3 = (v: number) => Math.round(v * 1000) / 1000;
/** Its marks, as they're sent. */
export const wornNow = (marks: readonly Mark[]): Mark[] => marks.slice(-WORN).map((m) =>
  "press" in m ? { press: { at: { x: r2(m.press.at.x), y: r2(m.press.at.y), z: r2(m.press.at.z) }, into: { x: r2(m.press.into.x), y: r2(m.press.into.y), z: r2(m.press.into.z) }, depth: r3(m.press.depth), reach: r3(m.press.reach) } } : m);
/** A vehicle's place and how it's going, as they're sent. */
export const carNow = (c: { x: number; y: number; z: number; heading: number; pitch: number; roll: number; camber: number; vx: number; vz: number; spin: number; damage: number }): Pick<CarSeen, "at" | "turn" | "lean" | "go" | "damage"> =>
  ({ at: [r2(c.x), r2(c.y), r2(c.z)], turn: [r3(c.heading), r3(c.pitch), r3(c.roll)], lean: r3(c.camber), go: [r2(c.vx), r2(c.vz), r2(c.spin)], damage: Math.round(c.damage) });
