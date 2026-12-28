import type * as T from "three";
import data from "./faces.json";
import { net, smoothJob } from "./body";
import { bytesOf, sourceJob } from "./portraitMesh";
import { choices, type Appearance } from "./appearance";
import type { Job } from "../shared/slices";

/**
 * What a ready-made face and the sliders do to a head (scripts/body/make_faces.py, from MakeHuman's CC0 targets): how far
 * each point of the modelled head goes, smoothed as the painted head was from it (body.ts), so it's the painted head's
 * own points that move.
 */
export type FaceShape = {
  /** How far each point of the painted head goes (3 a point, in metres: up +y, the face to -z). */
  move: Float32Array;
  /** How far the skin nearest a place goes: for what lies on it (brows, a beard, glasses). */
  near: (x: number, y: number, z: number) => [x: number, y: number, z: number];
  /** How far the eye on +x goes (the other's its mirror image), and how big it is against how it was. */
  eye: { x: number; y: number; z: number; size: number };
};
type Kept = { most: number; at?: string; by: string; eye: number[] };
const { points, half, middle } = data;
const words = (s: string) => { const b = bytesOf(s); return new Uint16Array(b.buffer, b.byteOffset, b.length / 2); };
let mesh: ReturnType<typeof net> | undefined;
let ears: Float32Array | undefined;
const places = new Map<string, Uint16Array>();
const unpacked = new Map<Kept, { at?: Uint16Array; by: Int8Array }>();

/** One shape added, `much` of it, to how far the modelled head's points go. */
function add(into: Float32Array, one: Kept, much: number) {
  let kept = unpacked.get(one);
  if (!kept) {
    const b = bytesOf(one.by);
    unpacked.set(one, (kept = { at: one.at === undefined ? undefined : words(one.at), by: new Int8Array(b.buffer, b.byteOffset, b.length) }));
  }
  const { at, by } = kept, k = (one.most * much) / 127, side = points - half;
  for (let i = 0; i < by.length / 3; i++) {
    const p = at ? at[i] : i, x = by[3 * i] * k, y = by[3 * i + 1] * k, z = by[3 * i + 2] * k;
    into[3 * p] += x; into[3 * p + 1] += y; into[3 * p + 2] += z;
    if (p < middle) continue;
    const q = p + side; // (its mirror image)
    into[3 * q] -= x; into[3 * q + 1] += y; into[3 * q + 2] += z;
  }
}

/** How far a point of the head is above where it's joined to the body: a slant up from the throat to the nape. */
export const overNeck = (y: number, z: number) => y - 0.018 - 0.57 * (z + 0.059);
/** Where the eyeballs are, on +x, in a head as it was painted. */
export const EYE = { female: 0.0324, male: 0.0335, y: 0.134, z: -0.073 };
const ease = (v: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** How far a slider's moved (0 for one there isn't). */
export const setTo = (a: Appearance, k: string) => (a as unknown as Record<string, number | undefined>)[k] ?? 0;

/**
 * The size and shape of a whole head, over what its face is: put to all there is on it, hair, hat, brows and glasses with
 * the skin, so they still fit. The face shapes (Round, Long), how wide and long the head is, and its forehead.
 */
export function headFit(a: Appearance) {
  const wide = (a.face === "Round" ? 1.085 : a.face === "Long" ? 0.94 : 1) * (1 + 0.09 * setTo(a, "headWidth"));
  const tall = (a.face === "Long" ? 1.06 : a.face === "Round" ? 0.97 : 1) * (1 + 0.07 * setTo(a, "headLength"));
  const w = setTo(a, "foreheadWidth"), h = setTo(a, "foreheadHeight"), s = setTo(a, "foreheadSlope");
  /** Where a point of the head goes. */
  const put = (x: number, y: number, z: number): [number, number, number] => {
    if ((w || h || s) && y > 0.142) {
      const over = ease(y, 0.142, 0.178), front = ease(-z, -0.03, 0.05);
      x *= 1 + 0.1 * w * over * (1 - 0.75 * ease(y, 0.2, 0.27));
      z += 0.2 * s * Math.max(0, y - 0.15) * over * front;
      y += 0.014 * h * ease(y, 0.15, 0.2);
    }
    return [x * wide, y * tall, z];
  };
  /** All of something on the head, moved with it. */
  const onto = <G extends T.BufferGeometry>(g: G): G => {
    if (w || h || s) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.142) {
        const [x, y, z] = put(p.getX(i), p.getY(i), p.getZ(i));
        p.setXYZ(i, x / wide, y / tall, z);
      }
    }
    return g.scale(wide, tall, 1);
  };
  return { wide, tall, put, onto };
}

/** What `a`'s face does to the painted head, or nothing if it's left as it is. */
export function* faceShapeJob(a: Appearance): Job<FaceShape | undefined> {
  const sex = a.sex === "Female" ? "female" : "male", wanted: [Kept, number][] = [];
  const n = choices.features.indexOf(a.features);
  if (n > 0) wanted.push([data.faces[sex][n - 1], 1]);
  for (const [k, both] of Object.entries(data.sliders as Record<string, Kept[]>)) {
    const v = setTo(a, k), one = v && both[v > 0 ? 0 : 1];
    if (one) wanted.push([one, Math.abs(v)]);
  }
  if (!wanted.length) return undefined;
  const coarse = new Float32Array(3 * points), eye = [0, 0, 0, 0];
  for (const [one, much] of wanted) {
    add(coarse, one, much);
    for (let i = 0; i < 4; i++) eye[i] += one.eye[i] * much;
    yield;
  }
  if (!mesh) { mesh = net(Uint32Array.from(words(data.quad)), points); yield; }
  const fine = yield* smoothJob(coarse, 3, mesh);
  yield;
  if (!ears) {
    // which points are the ears', and how much: the ones that stick out further for their slider, not the skull behind
    const own = new Float32Array(points), one = new Float32Array(3 * points);
    add(one, data.sliders.earsOut[0], 1);
    const far = (i: number) => Math.hypot(one[3 * i], one[3 * i + 1], one[3 * i + 2]);
    let most = 0;
    for (let i = 0; i < points; i++) most = Math.max(most, far(i));
    for (let i = 0; i < points; i++) own[i] = ease(far(i) / most, 0.12, 0.4);
    ears = yield* smoothJob(own, 1, mesh);
    yield;
  }
  const { size, place } = data.heads[sex];
  let to = places.get(sex);
  if (!to) places.set(sex, (to = words(place)));
  const move = new Float32Array(3 * to.length), p = (yield* sourceJob(sex === "female", "head")).attributes.position.array, haired = a.hair !== "Bald";
  for (let i = 0; i < to.length; i++) {
    const y = p[3 * i + 1], z = p[3 * i + 2];
    // none of it where the head joins the body, nor on the skull under the hair, which is made for the head as it was
    const ear = ears[to[i]], much = ease(overNeck(y, z), 0.015, 0.045) * (haired ? Math.max(1 - ease(y + 0.62 * z, 0.092, 0.12), ear) : 1);
    // (MakeHuman's faces look along +z and its left is +x: ours look along -z)
    move[3 * i] = -fine[3 * to[i]] * size[0] * much;
    move[3 * i + 1] = fine[3 * to[i] + 1] * size[1] * much;
    move[3 * i + 2] = -fine[3 * to[i] + 2] * size[2] * much;
    // (nor does an ear go in so far that the hair beside it comes through)
    if (haired && ear > 0) {
      const side = Math.sign(p[3 * i]), out = move[3 * i] * side, least = -0.0008 - 0.0032 * Math.max(0, -a.earsOut);
      if (out < least) move[3 * i] = side * (out + (least - out) * ear);
    }
  }
  yield;
  // (one in ten of the front of the face is near enough: they lie some 5 mm apart)
  const front: number[] = [];
  for (let i = 0; i < p.length; i += 30) if (p[i + 2] < 0.01 && p[i + 1] < 0.17) front.push(i);
  const near = (x: number, y: number, z: number): [number, number, number] => {
    let best = Infinity, on = 0;
    for (const i of front) {
      const d = (p[i] - x) ** 2 + (p[i + 1] - y) ** 2 + (p[i + 2] - z) ** 2;
      if (d < best) { best = d; on = i; }
    }
    return [move[on], move[on + 1], move[on + 2]];
  };
  const e = { x: eye[0] * size[0], y: eye[1] * size[1], z: -eye[2] * size[2], size: 1 + eye[3] };
  // an eyeball sits as far back as keeps it behind the lids that were in front of it
  let back = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - EYE[sex], y = p[i + 1] - EYE.y, z = p[i + 2] - EYE.z;
    if (z > -0.006 || Math.hypot(x, y) > 0.017 || Math.hypot(x, y, z) < 0.0178) continue;
    const u = x + move[i] - e.x, v = y + move[i + 1] - e.y, flat = (0.0181 * e.size) ** 2 - u * u - v * v;
    if (flat > 0) back = Math.max(back, z + move[i + 2] - e.z + Math.sqrt(flat));
  }
  e.z += Math.min(0.004, back);
  return { move, near, eye: e };
}
