import * as T from "three";
import type { At } from "./body";

/**
 * The player's hands: fifteen bones each (body.ts), hanging loose or closed round what they hold. A weapon says where
 * a hand goes on it and how thick it is there (`Grip`, weaponMesh.ts); the hand's turned to it, set against it, and each
 * finger bent joint by joint until it touches. Worked out once for each thing held, as a right hand: a left one is its
 * mirror image. Everything here's from the wrist, in the figure's own frame as it stands with its arms hanging.
 */
type V = [number, number, number];
type M = number[]; // (3 x 3, by rows)
export type Grip = {
  /** The middle of what's gripped, which way it runs (towards the thumb), and the way the palm faces, all in its own frame. */
  at: V; along: V; palm: V;
  /** Its outline across, round `at`: [the way the palm faces, the way the fingers point]. Convex. */
  round: [number, number][];
  /** How far along the hand it lies: 1 at the knuckles, 0 at the wrist. */
  seat?: number;
  /** The hand turned about its palm, the thumb leaning the way the fingers go (radians). */
  slant?: number;
  /** Where the first finger's tip goes. */
  trigger?: V;
};
/** A hand closed on something: its bones, and where its wrist is and how it's turned, in that thing's own frame. */
export type Held = { fingers: Float32Array; wrist: T.Vector3; turn: T.Quaternion };

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** `a` without what of it goes along the unit vector `n`. */
const across = (a: V, n: V): V => unit(add(a, n, -dot(a, n)));
const on = (m: M, v: V): V => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const times = (a: M, b: M): M => { const o: M = []; for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) o.push(a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]); return o; };
function about([x, y, z]: V, angle: number): M {
  const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
  return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
}

/** How thick its fingers are at each bone, on a hand this long from the wrist to its knuckles (measured: the palm's side). */
const PALM = 0.1094, THICK = [[0.0165, 0.0115, 0.0098], [0.0115, 0.0102, 0.008], [0.0112, 0.0096, 0.0079], [0.0107, 0.0088, 0.0074], [0.0086, 0.0072, 0.0061]];
/** The palm's skin over its bones, under the knuckles. */
const FLESH = 0.0165;

/** One finger: its joints, and the ways it turns: `side` spreads it (towards the way the fingers point), `bend` closes it. */
type Finger = { joint: V[]; side: V; bend: V; round: number[] };
type Hand = { size: number; ahead: V; palm: V; thumb: V; fingers: Finger[] };
const hands = new WeakMap<At, Hand>();
function handOf(at: At): Hand {
  let hand = hands.get(at);
  if (hand) return hand;
  const wrist = at.wrist as V, joints = at.fingers.map((f) => f.map((p) => sub(p as V, wrist))), k = [1, 2, 3, 4].map((f) => joints[f][0]);
  const middle: V = [0, 1, 2].map((d) => (k[0][d] + k[1][d] + k[2][d] + k[3][d]) / 4) as V, long = Math.hypot(...middle), size = long / PALM;
  const ahead = unit(middle), thumb = across(sub(k[0], k[3]), ahead), palm = cross(thumb, ahead);
  const fingers = joints.map((joint, f): Finger => {
    const way = unit(sub(joint[1], joint[0])), round = THICK[f].map((r) => r * size);
    if (f) return { joint, side: palm, bend: cross(way, across(palm, way)), round };
    // (a thumb closes across the palm, its pad the side towards the fingers)
    const last = unit(sub(joint[2], joint[1]));
    return { joint, side: palm, bend: cross(last, across(add(add([0, 0, 0], thumb, -0.8), palm, 0.45), last)), round };
  });
  hands.set(at, (hand = { size, ahead, palm, thumb, fingers }));
  return hand;
}

/** A finger as it's bent: spread, then its three joints; for the thumb also how far it's swung over in front of the palm. */
type Bend = [spread: number, first: number, second: number, third: number, over?: number];
type Posed = { p: V[]; r: M[] };
function posed(hand: Hand, f: number, [spread, a, b, c, over = 0]: Bend): Posed {
  const { joint, side, bend } = hand.fingers[f];
  let r = times(about(side, spread), about(bend, a));
  if (over) r = times(about(hand.ahead, -over), r);
  const p: V[] = [joint[0]], all: M[] = [r];
  p.push(add(p[0], on(r, sub(joint[1], joint[0]))));
  all.push((r = times(r, about(bend, b))));
  p.push(add(p[1], on(r, sub(joint[2], joint[1]))));
  all.push((r = times(r, about(bend, c))));
  p.push(add(p[2], on(r, sub(joint[3], joint[2]))));
  return { p, r: all };
}
/** Its three bones' matrices (by columns, 16 each), put into a hand's at its own place. */
function write(into: Float32Array, hand: Hand, at: At, f: number, { p, r }: Posed) {
  const wrist = at.wrist as V;
  for (let k = 0; k < 3; k++) {
    const m = r[k], o = 16 * (3 * f + k), from = add(hand.fingers[f].joint[k], wrist), to = sub(add(p[k], wrist), on(m, from));
    for (let c = 0; c < 3; c++) { for (let d = 0; d < 3; d++) into[o + 4 * c + d] = m[3 * d + c]; into[o + 12 + c] = to[c]; into[o + 4 * c + 3] = 0; }
    into[o + 15] = 1;
  }
}
/** The other hand's: the same, seen in a mirror. */
function mirrored(fingers: Float32Array): Float32Array {
  const out = fingers.slice();
  for (let o = 0; o < out.length; o += 16) for (const i of [1, 2, 4, 8, 12]) out[o + i] = -out[o + i];
  return out;
}

/** How far each finger points off straight ahead, towards the thumb. */
const splay = (hand: Hand, f: number) => { const d = sub(hand.fingers[f].joint[1], hand.fingers[f].joint[0]); return Math.atan2(dot(d, hand.thumb), dot(d, hand.ahead)); };

/** Hanging loose: the fingers together and a little curled, the thumb in beside them. */
const loose = new WeakMap<At, [Float32Array, Float32Array]>();
export function looseHand(at: At, left: boolean): Float32Array {
  let both = loose.get(at);
  if (!both) {
    const hand = handOf(at), out = new Float32Array(240), middle = splay(hand, 2);
    write(out, hand, at, 0, posed(hand, 0, [0.3, 0.1, 0.16, 0.24, 0.3]));
    for (let f = 1; f < 5; f++) write(out, hand, at, f, posed(hand, f, [(splay(hand, f) - middle) * 0.8, 0.2 + 0.07 * f, 0.4 + 0.03 * f, 0.24]));
    loose.set(at, (both = [out, mirrored(out)]));
  }
  return both[left ? 1 : 0];
}

/** A convex outline's edges, ready to measure from: 7 numbers each (where it starts, the way it runs, its length, how far out its line is). */
function edges(round: [number, number][]): number[] {
  const out: number[] = [];
  for (let i = 0, j = round.length - 1; i < round.length; j = i++) {
    const [ax, ay] = round[j], l = Math.hypot(round[i][0] - ax, round[i][1] - ay);
    if (l < 1e-6) continue;
    const dx = (round[i][0] - ax) / l, dy = (round[i][1] - ay) / l;
    out.push(ax, ay, dx, dy, l, ax * dy - ay * dx);
  }
  return out;
}
/** How far a point is outside one (inside: less than nothing). */
function outside(e: number[], x: number, y: number): number {
  let most = -Infinity, least = Infinity;
  for (let i = 0; i < e.length; i += 6) {
    const dx = e[i + 2], dy = e[i + 3], out = x * dy - y * dx - e[i + 5];
    if (out > most) most = out;
    if (out <= 0) continue;
    // (only an edge it's on the far side of can be the nearest)
    const px = x - e[i], py = y - e[i + 1], t = px * dx + py * dy, past = t < 0 ? -t : t > e[i + 4] ? t - e[i + 4] : 0, d = out * out + past * past;
    if (d < least) least = d;
  }
  return most <= 0 ? most : Math.sqrt(least);
}
/** The outline round some points, anticlockwise. */
export function hull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: [number, number][]) => {
    const out: [number, number][] = [];
    for (const c of q) {
      while (out.length > 1) { const [a, b] = [out[out.length - 2], out[out.length - 1]]; if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-9) break; out.pop(); }
      out.push(c);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}

const flip = ([x, y, z]: V): V => [-x, y, z];
/** The outline of what's gripped, from points on its skin (3 numbers each): as `round` has it, for a right hand or a left. */
export function outline(points: ArrayLike<number>, { at, along, palm }: Omit<Grip, "round">, left = false): [number, number][] {
  const own = (v: V) => (left ? flip(v) : v), A = unit(own(along)), N = across(own(palm), A), D = cross(N, A), c = own(at), out: [number, number][] = [];
  for (let i = 0; i < points.length; i += 3) { const p = sub(own([points[i], points[i + 1], points[i + 2]]), c); out.push([dot(p, N), dot(p, D)]); }
  return hull(out);
}
const known = new WeakMap<At, Map<string, Held>>();
/** A hand closed on something, by `name` (what it is and which hand: worked out the first time it's held). */
export function heldHand(at: At, name: string, left: boolean, grip: Grip): Held {
  let mine = known.get(at);
  if (!mine) known.set(at, (mine = new Map()));
  const key = `${name}${left ? " left" : ""}`;
  let held = mine.get(key);
  if (!held) mine.set(key, (held = close(at, grip, left)));
  return held;
}

function close(at: At, grip: Grip, left: boolean): Held {
  const hand = handOf(at), { size, ahead, palm, thumb } = hand;
  // the hand's own ways, and where they go on what's held (as a right hand: the left's thing is mirrored)
  const own = (v: V) => (left ? flip(v) : v);
  const A = unit(own(grip.along)), N = across(own(grip.palm), A), D = cross(N, A), lean = grip.slant ?? 0;
  const thumbTo = unit(add(add([0, 0, 0], A, Math.cos(lean)), D, Math.sin(lean))), aheadTo = cross(N, thumbTo);
  // from the hand's frame to the thing's: ahead, palm and thumb to theirs
  const R: M = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R.push(aheadTo[r] * ahead[c] + N[r] * palm[c] + thumbTo[r] * thumb[c]);
  const back = (v: V): V => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
  const thick = -Math.min(...grip.round.map((p) => p[0])), rim = edges(grip.round);
  const seat = add(add([0, 0, 0], ahead, (grip.seat ?? 0.84) * PALM * size), palm, FLESH * size + thick);
  const n = back(N), d = back(D), wrist = sub(own(grip.at), on(R, seat));
  const clear = (p: V) => { const v = sub(p, seat); return outside(rim, dot(v, n), dot(v, d)); };
  /** How far a finger's bone `k` is clear of what's held, and its tip of the palm it closes on. */
  const room = (f: number, k: number, { p }: Posed) => {
    const r = hand.fingers[f].round[k];
    let least = Infinity;
    for (const t of k ? [0.4, 0.75, 1] : [0.45, 0.75, 1]) {
      const q: V = add(p[k], sub(p[k + 1], p[k]), k === 2 ? t * 0.85 : t);
      least = Math.min(least, clear(q) - r);
      if (k && dot(q, ahead) < PALM * size * 0.97) least = Math.min(least, dot(q, palm) - FLESH * size - r);
    }
    return least;
  };
  /** Bent as far as it goes, up to `most`, before `free` runs out. */
  const until = (from: number, most: number, free: (x: number) => number) => {
    let was = from;
    if (free(from) < 0) return from;
    for (let x = from + 0.14; ; x += 0.14) {
      const to = Math.min(x, most);
      if (free(to) < 0) { let hi = to; for (let i = 0; i < 5; i++) { const mid = (was + hi) / 2; if (free(mid) < 0) hi = mid; else was = mid; } return was; }
      if (to >= most) return most;
      was = to;
    }
  };
  /** The least of `cost`, going downhill a joint at a time from `x`. */
  const settle = (x: number[], low: number[], high: number[], cost: (x: number[]) => number) => {
    let best = cost(x);
    for (let step = 0.24; step > 0.02; step *= 0.5) for (let turn = 0; turn < 3; turn++) {
      let moved = false;
      for (let i = 0; i < x.length; i++) for (const s of [step, -step]) {
        const was = x[i];
        x[i] = Math.max(low[i], Math.min(high[i], was + s));
        const now = cost(x);
        if (now < best - 1e-9) { best = now; moved = true; break; }
        x[i] = was;
      }
      if (!moved) break;
    }
    return x;
  };
  const fingers = new Float32Array(240), middle = splay(hand, 2);
  for (let f = 1; f < 5; f++) {
    const side = (splay(hand, f) - middle) * 0.8;
    let bend: Bend;
    if (f === 1 && grip.trigger) {
      // the pad of it on the trigger, coming in from beside
      const to = back(sub(own(grip.trigger), wrist)), last = hand.fingers[1].round[2];
      bend = settle([side, 0.35, 0.5, 0.3], [-0.5, -0.35, 0, 0], [0.6, 1.3, 1.7, 1], (x) => {
        const now = posed(hand, 1, x as Bend), tip = add(now.p[2], sub(now.p[3], now.p[2]), 0.72), off = Math.hypot(...sub(tip, to)) - last * 0.7;
        let much = off * off * 40000 + 0.02 * (x[0] - side) ** 2 + 0.01 * (x[3] - 0.6 * x[2]) ** 2;
        for (const k of [0, 1]) much += Math.max(0, -room(1, k, now)) ** 2 * 60000;
        return much;
      }) as Bend;
    } else {
      // (each joint until its own bone touches, or one past it would: no finger goes end-on into a thin thing)
      const free = (from: number, x: Bend) => { const now = posed(hand, f, x); let least = Infinity; for (let k = from; k < 3; k++) least = Math.min(least, room(f, k, now)); return least; };
      const a = until(-0.25, 1.45, (x) => free(0, [side, x, 0, 0])), b = until(0, 1.85, (x) => free(1, [side, a, x, 0]));
      bend = [side, a, b, until(0, 1.25, (x) => free(2, [side, a, b, x]))];
    }
    write(fingers, hand, at, f, posed(hand, f, bend));
  }
  // the thumb round the other side of it, or along it if it's too far round
  const bend = settle([0.3, 0.1, 0.25, 0.35, 0.8], [-0.35, -0.3, -0.15, -0.2, -0.2], [1, 0.5, 0.8, 1.2, 1.5], (x) => {
    const now = posed(hand, 0, x as Bend);
    let much = 0.004 * ((x[0] - 0.35) ** 2 + (x[1] - 0.1) ** 2 + 2 * (x[2] - 0.25) ** 2 + 2 * (x[3] - 0.35) ** 2 + (x[4] - 0.8) ** 2);
    for (let k = 0; k < 3; k++) { const free = room(0, k, now); much += (free < 0 ? 900 : k === 2 ? 60 : k === 1 ? 12 : 0) * free * free; }
    return much;
  }) as Bend;
  write(fingers, hand, at, 0, posed(hand, 0, bend));
  // (as a turn and a place: mirrored again for the left)
  const m = new T.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1), turn = new T.Quaternion().setFromRotationMatrix(m);
  if (left) turn.set(turn.x, -turn.y, -turn.z, turn.w);
  return { fingers: left ? mirrored(fingers) : fingers, wrist: new T.Vector3(...own(wrist)), turn };
}

/** A bar as thick as a parachute's risers or a bicycle's: the thumb's side of it up along the arm's own front. */
export const BAR: Grip = { at: [0, 0, 0], along: [0, 0, -1], palm: [-1, 0, 0], round: Array.from({ length: 10 }, (_, k): [number, number] => [0.014 * Math.cos((k * Math.PI) / 5), 0.014 * Math.sin((k * Math.PI) / 5)]) };
