import { ARMED, PHASES, POSES, poseAt, strideAt } from "./likeness";
import { type Pedestrian, type PedestrianPose, type WalkGraph, pedestrianPoseInto, stranded } from "./pedestrians";

/**
 * Everybody near you, a row of numbers each: the way they're on, where they are, and how far they've got through a stride.
 * The native games do the sums for all of them at once (ports/core/src/people.h has the same rows, and `Hands` is what it
 * lends the rules: a street of people was a tenth of the Switch's frame, one by one in here); whatever's out of the
 * ordinary, somebody down or come to a turning, it leaves to the rules. The web game has the rules do it all.
 */
export const FROM = 0, TO = 1, VERSION = 2, AX = 3, AZ = 4, DX = 5, DZ = 6, LEN = 7, HEADING = 8, OFF_X = 9, OFF_Z = 10;
/** Where they are this frame and which way they face, and whether that's known (0: it's for the rules). */
export const X = 11, Z = 12, FACING = 13, KNOWN = 14;
/** Where they were when last drawn, how fast they've been going, how far through a stride (0 to 1), and the ground where it was
 * last looked for, with the looks since. */
export const WAS_X = 15, WAS_Z = 16, PACE = 17, CYCLE = 18, FOOT_X = 19, FOOT_Z = 20, FOOT_Y = 21, LOOKS = 22, ROW = 24;

/** Metres off that somebody's footing is looked for only every FOOTING metres, not at each step; and the frames that
 * anybody's is kept at most (the ground may change under them). */
const FOOTING_FAR = 45, FOOTING = 0.3, FOOTING_KEPT = 30;

/** Somebody new, the `i`th of them, at (x, z). */
export function newRow(row: Float64Array, i: number, x = NaN, z = NaN): Float64Array {
  row.fill(NaN);
  row[KNOWN] = 0;
  row[WAS_X] = x;
  row[WAS_Z] = z;
  row[PACE] = 0;
  row[CYCLE] = (i * 0.37) % 1;
  row[FOOT_Y] = 0;
  row[LOOKS] = i % FOOTING_KEPT;
  return row;
}

/** The way `p` is on, into its row. */
export function onWay(row: Float64Array, p: Pedestrian, graph: WalkGraph): void {
  row[FROM] = p.from;
  row[TO] = p.to;
  row[VERSION] = graph.version ?? 0;
  const ax = (row[AX] = graph.x(p.from)), az = (row[AZ] = graph.z(p.from)), dx = (row[DX] = graph.x(p.to) - ax), dz = (row[DZ] = graph.z(p.to) - az);
  row[LEN] = Math.hypot(dx, dz);
  const heading = (row[HEADING] = Math.atan2(-dx, -dz)), side = graph.side(p.from, p.to);
  row[OFF_X] = Math.cos(heading) * side;
  row[OFF_Z] = -Math.sin(heading) * side;
}

/** Come to (x, z), `dt` seconds since last time, drawn `scale` times life size: the pose they're in now (likeness.ts). */
export function strode(row: Float64Array, x: number, z: number, dt: number, scale: number, standing: boolean, gun: boolean, held?: "carries" | "aims"): number {
  const moved = Math.hypot(x - row[WAS_X], z - row[WAS_Z]);
  row[WAS_X] = x;
  row[WAS_Z] = z;
  if (dt > 0) row[PACE] += ((moved < 3 ? moved / dt : 0) - row[PACE]) * (1 - Math.exp(-8 * dt));
  const speed = standing ? row[PACE] : 0;
  if (moved < 3 && speed >= 0.12) row[CYCLE] = (row[CYCLE] + Math.min(1.95 * dt, moved / (strideAt(speed, gun) * scale))) % 1;
  return poseAt(speed, row[CYCLE], held);
}

/** Whether the ground under them, at (x, z) and `away` metres from you, is to be looked for now (and put in FOOT_Y). */
export function footing(row: Float64Array, x: number, z: number, away: number): boolean {
  const gone = Math.abs(x - row[FOOT_X]) + Math.abs(z - row[FOOT_Z]); // (NaN the first time: looked for)
  if (gone <= (away > FOOTING_FAR ? FOOTING : 0) && ++row[LOOKS] < FOOTING_KEPT) return false;
  if (row[LOOKS] >= FOOTING_KEPT) row[LOOKS] = 0;
  row[FOOT_X] = x;
  row[FOOT_Z] = z;
  return true;
}

/** What the strides are, for the native side: how long each pace's is, then an armed one's, and how the poses are counted. */
export const strideTable = () => Float64Array.from([strideAt(0.5), strideAt(1), strideAt(3), strideAt(5), strideAt(1, true), strideAt(5, true), POSES, ARMED, PHASES]);

/** What the native game lends the rules. Each leaves the places in `near` that it hasn't seen to in `left`, and says how many. */
export type Hands = {
  strides(table: Float64Array): void;
  /** All of `near` on their way for `dt` seconds, and where that leaves each: in its row (the `of`th), and in `spots` (NaN: down). */
  walk(near: Pedestrian[], of: Int32Array, rows: Float64Array, spots: Float64Array, nodes: number, version: number, dt: number, left: Int32Array): number;
  /** All of them drawn as themselves, whoever's look is `made`; `ground` is asked for what's under them. How many were is put after the last of `left`. */
  draw(near: Pedestrian[], of: Int32Array, rows: Float64Array, looks: Int16Array, own: Float64Array, sizes: Float32Array, made: Uint8Array,
    ground: (x: number, z: number, who?: Pedestrian) => number, x: number, z: number, range: number, dt: number, left: Int32Array): number;
};

const POSE: PedestrianPose = { x: 0, z: 0, heading: 0, fallen: 0 };
/** The rows of up to `most` people, for `hands` to walk and draw. */
export function createWalkers(most: number, hands: Hands) {
  const rows = new Float64Array(ROW * most), of = new Int32Array(most), spots = new Float64Array(2 * most), left = new Int32Array(most + 1);
  const each = Array.from({ length: most }, (_, r) => rows.subarray(r * ROW, (r + 1) * ROW)), free = each.map((_, r) => most - 1 - r);
  let seated = new Map<Pedestrian, number>(), count = 0;
  hands.strides(strideTable());
  return {
    rows, of, left, spots,
    /** How many are walked. */
    count: () => count,
    /** `p`'s row, if they're one of them. */
    row: (p: Pedestrian): Float64Array | undefined => {
      const r = seated.get(p);
      return r === undefined ? undefined : each[r];
    },
    /** It's these who are near you now: whoever was already keeps their row. */
    seat(near: Pedestrian[]): void {
      const next = new Map<Pedestrian, number>();
      for (const p of near) {
        const r = seated.get(p);
        if (r === undefined) continue;
        next.set(p, r);
        seated.delete(p);
      }
      for (const r of seated.values()) free.push(r);
      near.forEach((p, i) => {
        let r = next.get(p);
        if (r === undefined) {
          next.set(p, (r = free.pop()!));
          newRow(each[r], i);
        }
        of[i] = r;
      });
      seated = next;
      count = near.length;
    },
    /** Everybody on their way for `dt` seconds; `byRule` does those the native side leaves. */
    walk(near: Pedestrian[], graph: WalkGraph, dt: number, byRule: (p: Pedestrian) => void): void {
      const n = hands.walk(near, of, rows, spots, graph.count, graph.version ?? 0, dt, left);
      for (let k = 0; k < n; k++) {
        const i = left[k], p = near[i], row = each[of[i]];
        byRule(p);
        row[KNOWN] = 0;
        spots[2 * i] = spots[2 * i + 1] = NaN;
        if (p.down || stranded(p, graph)) continue;
        if (p.from < graph.count && p.to < graph.count) onWay(row, p, graph);
        pedestrianPoseInto(p, graph, POSE);
        spots[2 * i] = row[X] = POSE.x;
        spots[2 * i + 1] = row[Z] = POSE.z;
        row[FACING] = POSE.heading;
        row[KNOWN] = 1;
      }
    },
  };
}
export type Walkers = ReturnType<typeof createWalkers>;
