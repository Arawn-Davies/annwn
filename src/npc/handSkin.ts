import * as T from "three";
import data from "./handSkin.json";
import { FINGER_BONES, type Form, Pool, handsApart, net, smoothJob } from "./body";
import { bytesOf } from "./portraitMesh";
import type { Job } from "../shared/slices";

/**
 * The skin of the hands: their nails, the folds over the knuckles, the lines of the palm, how all of that's lighter or
 * darker or redder than the skin of the arm. It's from a scanned-looking pair of open-source hands (CC0, LICENSES), laid
 * over the body's own by scripts/body/make_hand_skin.ts and kept as numbers for each point of the right hand; the left's
 * its mirror image. The body's hands have a point each 2.6 mm, and yours (`fine`) are smoothed once more, to 1.3 mm, wherever
 * there's something that small to see (a nail's edge, a fold). Everyone else's have the same skin on the points they've got.
 */
type Hand = {
  /** Which of the body's points the right hand is, and how they're joined up. */
  list: Uint32Array;
  on: ReturnType<typeof net>;
  /** Its triangles: the body's own, and those of the finer one. */
  plain: Uint32Array;
  fine: Uint32Array;
  /** Which of the smoothed points the finer one's made of: the body's own first. */
  keep: Uint32Array;
  /** Its bones (4 to a point) and shares; and the left hand's. */
  bone: Uint8Array;
  other: Uint8Array;
  share: Float32Array;
};
let hand: Hand | undefined;
/** The left arm's bone for each of the right's. */
const across = (b: number) => (b >= FINGER_BONES ? b + 15 : ({ 2: 7, 3: 8, 12: 13, 14: 18, 15: 19, 22: 23 } as Record<number, number>)[b] ?? b);

/** The finer hand's triangles: `split` says which quads are cut in four, and one beside them's cut to fit, so there's no gap. */
export function finer(fine: Uint32Array, Q: number, split: (q: number) => boolean): number[] {
  const out: number[] = [], cut = new Set<number>(), mid = (q: number, k: number) => fine[24 * q + 6 * k + 1];
  for (let q = 0; q < Q; q++) if (split(q)) { out.push(...fine.subarray(24 * q, 24 * q + 24)); for (let k = 0; k < 4; k++) cut.add(mid(q, k)); }
  for (let q = 0; q < Q; q++) if (!split(q)) {
    const round: number[] = [];
    let from = 0;
    for (let k = 0; k < 4; k++) { round.push(fine[24 * q + 6 * k]); if (cut.has(mid(q, k))) { from = round.length; round.push(mid(q, k)); } }
    for (let k = 1; k < round.length - 1; k++) out.push(round[from], round[(from + k) % round.length], round[(from + k + 1) % round.length]);
  }
  return out;
}
function handOf(form: Form): Hand {
  if (hand) return hand;
  // (the triangles come two to a quad: a b c, a c d)
  const { hands } = handsApart(), slot = new Map<number, number>(), quads: number[] = [], list: number[] = [];
  const own = (p: number) => { let k = slot.get(p); if (k === undefined) { slot.set(p, (k = list.length)); list.push(p); } return k; };
  for (let i = 0; i < hands.length; i += 6) if (form.skin[3 * hands[i]] > 0) quads.push(own(hands[i]), own(hands[i + 1]), own(hands[i + 2]), own(hands[i + 5]));
  const on = net(Uint32Array.from(quads), list.length), { n, E, Q, ends } = on, mask = bytesOf(data.split);
  const plain = new Uint32Array(Q * 6);
  for (let q = 0, i = 0; q < Q; q++) for (const k of [0, 1, 2, 0, 2, 3]) plain[i++] = quads[4 * q + k];
  // (all of it, till make_hand_skin.ts has said which)
  const fine = Uint32Array.from(finer(on.fine, Q, (q) => !mask.length || !!(mask[q >> 3] & (1 << (q & 7))))), number = new Map<number, number>();
  for (let i = 0; i < n; i++) number.set(i, i);
  fine.forEach((p, i) => { let k = number.get(p); if (k === undefined) number.set(p, (k = number.size)); fine[i] = k; });
  const keep = Uint32Array.from(number.keys()), m = keep.length;
  // each new point goes with the bones of those it's between (whichever body's first: they only differ at the neck and chest)
  const bone = new Uint8Array(4 * m), other = new Uint8Array(4 * m), share = new Float32Array(4 * m), sum = new Map<number, number>();
  for (const [at, i] of keep.entries()) {
    const from = i < n ? [i] : i < n + E ? [ends[2 * (i - n)], ends[2 * (i - n) + 1]] : [0, 1, 2, 3].map((k) => quads[4 * (i - n - E) + k]);
    sum.clear();
    for (const p of from) for (let k = 0; k < 4; k++) { const o = 4 * list[p] + k; if (form.share[o]) sum.set(form.bone[o], (sum.get(form.bone[o]) ?? 0) + form.share[o]); }
    const best = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), all = best.reduce((s, [, w]) => s + w, 0);
    best.forEach(([b, w], k) => { bone[4 * at + k] = b; other[4 * at + k] = across(b); share[4 * at + k] = w / all; });
  }
  return (hand = { list: Uint32Array.from(list), on, plain, fine, keep, bone, other, share });
}

/** The right hand's points and which way each faces, as the body's shaped. */
export function* handShapeJob(form: Form, fine: boolean): Job<{ at: Float32Array; normal: Float32Array; hand: Hand }> {
  const h = handOf(form), { list, on, keep } = h, n = list.length, both = new Float32Array(6 * n);
  yield;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { both[6 * i + k] = form.skin[3 * list[i] + k]; both[6 * i + 3 + k] = form.normal[3 * list[i] + k]; }
  const out = fine ? yield* smoothJob(both, 6, on) : both, m = fine ? keep.length : n, at = new Float32Array(3 * m), normal = new Float32Array(3 * m);
  // (where it joins the arm its points stay where the arm's are)
  if (fine) for (let i = 0; i < n; i++) if (on.border[i]) for (let k = 0; k < 6; k++) out[6 * i + k] = both[6 * i + k];
  for (let i = 0; i < m; i++) {
    const o = 6 * (fine ? keep[i] : i), l = Math.hypot(out[o + 3], out[o + 4], out[o + 5]) || 1;
    for (let k = 0; k < 3; k++) { at[3 * i + k] = out[o + k]; normal[3 * i + k] = out[o + 3 + k] / l; }
  }
  return { at, normal, hand: h };
}

/** What's kept of each point: how light (on light skin, and on dark), how red, how much of a nail, and which way its folds lean it. */
const KEPT = 7;
const kept = bytesOf(data.skin);
/** How much of it a woman's hands have. */
const HERS = 0.7;

const made = new WeakMap<Form, { pool: Pool; faces: Uint32Array }[]>();
/** Both hands: the right's points, then the left's. */
export function* handsJob(form: Form, fine: boolean): Job<{ pool: Pool; faces: Uint32Array }> {
  const had = made.get(form)?.[fine ? 1 : 0];
  if (had) return had;
  const { at, normal, hand: h } = yield* handShapeJob(form, fine), m = at.length / 3, lean = form.sex === "Female" ? HERS : 1;
  yield;
  for (let i = 0; i < m && kept.length; i++) {
    let l = 0;
    for (let k = 0; k < 3; k++) { normal[3 * i + k] += (lean * (kept[KEPT * i + 4 + k] - 128)) / 127; l += normal[3 * i + k] ** 2; }
    l = Math.sqrt(l) || 1;
    for (let k = 0; k < 3; k++) normal[3 * i + k] /= l;
  }
  yield;
  const two = (a: Float32Array) => { const out = new Float32Array(2 * a.length); out.set(a); for (let i = 0; i < a.length; i++) out[a.length + i] = i % 3 ? a[i] : -a[i]; return out; };
  const bone = new Uint8Array(8 * m), share = new Float32Array(8 * m), right = fine ? h.fine : h.plain, faces = new Uint32Array(2 * right.length);
  bone.set(h.bone.subarray(0, 4 * m)); bone.set(h.other.subarray(0, 4 * m), 4 * m);
  share.set(h.share.subarray(0, 4 * m)); share.set(h.share.subarray(0, 4 * m), 4 * m);
  faces.set(right);
  for (let i = 0; i < right.length; i += 3) { const o = right.length + i; faces[o] = m + right[i]; faces[o + 1] = m + right[i + 2]; faces[o + 2] = m + right[i + 1]; }
  const out = { pool: new Pool(two(at), two(normal), new Float32Array(2 * m).fill(1), new Float32Array(2 * m), bone, share), faces }, all = made.get(form) ?? [];
  all[fine ? 1 : 0] = out;
  made.set(form, all);
  return out;
}

/** A nail, on skin as light as can be. */
const NAIL = [0.71, 0.43, 0.34];
/** The colour of each point of both hands (as handsJob has them), on someone whose skin's `tone`. */
export function handColours(tone: number, female: boolean, fine: boolean): Float32Array {
  const { r, g, b } = new T.Color(tone), m = fine ? kept.length / KEPT : data.plain, out = new Float32Array(6 * m), light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // (their dark hands are used by how dark the skin is, and a nail's as light as the skin lets it look)
  const dark = T.MathUtils.clamp(1.15 - 4 * light, 0, 1), much = female ? HERS : 1, pale = 0.42 + 0.72 * Math.min(1, 2.4 * light);
  const skin = [r, g, b], nail = NAIL.map((v) => v * pale);
  for (let i = 0; i < m; i++) {
    const o = KEPT * i, l = ((kept[o] * (1 - dark) + kept[o + 1] * dark) / 100 - 1) * much, red = ((kept[o + 2] - 128) / 400) * much, on = kept[o + 3] / 255;
    for (let k = 0; k < 3; k++) {
      const c = skin[k] * (1 + l + (k ? -0.27 * red : red)), as = nail[k] * (kept[o] / 100);
      out[3 * i + k] = out[3 * (m + i) + k] = T.MathUtils.clamp(c + (as - c) * 0.8 * on, 0, 1);
    }
  }
  return out;
}
