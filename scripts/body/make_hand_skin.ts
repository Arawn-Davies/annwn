/**
 * The skin of the hands, from the hands of Godot XR Tools (CC0, LICENSES/godot-xr-hands.md): their nails, folds and lines,
 * laid over the body's own hands and kept for each of their points. Writes src/npc/handSkin.json (read by handSkin.ts).
 *
 *     npx esbuild scripts/body/make_hand_skin.ts --bundle --platform=node --format=esm --outfile=/tmp/hands.mjs
 *     node /tmp/hands.mjs <godot-xr-tools>/addons/godot-xr-tools/hands src/npc/handSkin.json
 *
 * (handSkin.json must say nothing yet when it starts, `{"plain":0,"split":"","skin":""}`, so that every point's looked at.)
 *
 * Run it again whenever the body's mesh changes (make_body.py, make_hands.py): the points are numbered as that is.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import * as T from "three";
import { bodyForm } from "../../src/npc/body";
import { finer, handShapeJob } from "../../src/npc/handSkin";
import { finish } from "../../src/shared/slices";

const [FROM, TO] = process.argv.slice(2);
type V = T.Vector3;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), clamp = T.MathUtils.clamp, smoothstep = T.MathUtils.smoothstep;

// ---- their pictures
type Picture = { w: number; h: number; n: number; d: Uint8Array };
function picture(name: string): Picture {
  const b = readFileSync(`${FROM}/textures/${name}.png`), w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = { 2: 3, 6: 4 }[b[25]] ?? 0;
  if (!n || b[24] !== 8 || b[28]) throw new Error(`${name}: not a picture this reads`);
  const parts: Buffer[] = [];
  for (let o = 8; o < b.length; ) { const l = b.readUInt32BE(o); if (b.toString("latin1", o + 4, o + 8) === "IDAT") parts.push(b.subarray(o + 8, o + 8 + l)); o += 12 + l; }
  const r = inflateSync(Buffer.concat(parts)), d = new Uint8Array(w * h * n), s = w * n;
  for (let y = 0; y < h; y++) for (let x = 0, t = r[y * (s + 1)]; x < s; x++) {
    const a = x >= n ? d[y * s + x - n] : 0, u = y ? d[(y - 1) * s + x] : 0, c = x >= n && y ? d[(y - 1) * s + x - n] : 0, q = a + u - c, pa = Math.abs(q - a), pu = Math.abs(q - u), pc = Math.abs(q - c);
    d[y * s + x] = r[y * (s + 1) + 1 + x] + (t === 1 ? a : t === 2 ? u : t === 3 ? (a + u) >> 1 : t === 4 ? (pa <= pu && pa <= pc ? a : pu <= pc ? u : c) : 0);
  }
  return { w, h, n, d };
}
/** Half the size: a point of ours is about two of theirs across. */
function half({ w, h, n, d }: Picture): Picture {
  const out = new Uint8Array((w >> 1) * (h >> 1) * n);
  for (let y = 0; y < h >> 1; y++) for (let x = 0; x < w >> 1; x++) for (let k = 0; k < n; k++) {
    const o = (2 * y * w + 2 * x) * n + k;
    out[(y * (w >> 1) + x) * n + k] = (d[o] + d[o + n] + d[o + w * n] + d[o + w * n + n] + 2) >> 2;
  }
  return { w: w >> 1, h: h >> 1, n, d: out };
}
function at(t: Picture, u: number, v: number, k: number): number {
  const x = clamp((u - Math.floor(u)) * t.w - 0.5, 0, t.w - 1.001), y = clamp((v - Math.floor(v)) * t.h - 0.5, 0, t.h - 1.001), i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const q = (a: number, b: number) => t.d[(b * t.w + a) * t.n + k];
  return ((q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g) / 255;
}
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

// ---- their hand, put in the shape and place of ours as it was modelled
const form = bodyForm("Male", "Regular"), J = form.at.fingers.map((f) => f.map((p) => V(p[0], p[1], p[2]))), WRIST = V(form.at.wrist[0], form.at.wrist[1], form.at.wrist[2]), ARM = WRIST.clone().sub(V(form.at.elbow[0], form.at.elbow[1], form.at.elbow[2])).normalize();
/** Which way the back of a hand faces, from its wrist and knuckles. */
const backOf = (wrist: V, h: V[][]) => h[2][0].clone().sub(wrist).cross(h[1][0].clone().sub(h[4][0])).normalize();
function theirs() {
  const g = JSON.parse(readFileSync(`${FROM}/model/Hand_Nails_R.gltf`, "utf8")), buf = Buffer.from(g.buffers[0].uri.split(",")[1], "base64"), { attributes, indices } = g.meshes[0].primitives[0];
  const get = (i: number): ArrayLike<number> => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], o = buf.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type as "SCALAR"]!;
    const Kind = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType as 5126]!;
    return new Kind(buf.buffer.slice(o, o + n * Kind.BYTES_PER_ELEMENT));
  };
  const p = get(attributes.POSITION), uv = get(attributes.TEXCOORD_0), joint = get(attributes.JOINTS_0), weight = get(attributes.WEIGHTS_0), index = get(indices), inverse = get(g.skins[0].inverseBindMatrices);
  const names = g.skins[0].joints.map((j: number) => g.nodes[j].name) as string[], place = names.map((_, i) => V().setFromMatrixPosition(new T.Matrix4().fromArray(inverse as number[], 16 * i).invert()));
  const bones = ["Thumb", "Index", "Middle", "Ring", "Little"].map((f, k) => (k ? ["Proximal", "Intermediate", "Distal", "Tip"] : ["Metacarpal", "Proximal", "Distal", "Tip"]).map((s) => names.indexOf(`${f}_${s}_R`)));
  const wrist = place[names.indexOf("Wrist_R")], own = bones.map((f) => f.map((b) => place[b])), back = backOf(wrist, own), ourBack = backOf(WRIST, J), wide = J[1][0].distanceTo(J[4][0]) / own[1][0].distanceTo(own[4][0]);
  const frame = (from: V, to: V, back: V) => { const z = to.clone().sub(from), l = z.length(); z.normalize(); const x = back.clone().addScaledVector(z, -back.dot(z)).normalize(); return { from, l, turn: new T.Matrix4().makeBasis(x, z.clone().cross(x), z) }; };
  const move = (a: ReturnType<typeof frame>, b: ReturnType<typeof frame>) => new T.Matrix4().makeTranslation(b.from).multiply(b.turn).multiply(new T.Matrix4().makeScale(wide, wide, b.l / a.l)).multiply(a.turn.clone().transpose()).multiply(new T.Matrix4().makeTranslation(a.from.clone().negate()));
  const palm = move(frame(wrist, own[2][0], back), frame(WRIST, J[2][0], ourBack)), moves = names.map(() => palm);
  bones.forEach((f, k) => f.forEach((b, i) => { const s = Math.min(i, 2); moves[b] = move(frame(own[k][s], own[k][s + 1], back), frame(J[k][s], J[k][s + 1], ourBack)); }));
  const points: V[] = [], v = V();
  for (let i = 0; i < p.length / 3; i++) {
    const to = V(); let all = 0;
    for (let k = 0; k < 4; k++) if (weight[4 * i + k]) { all += weight[4 * i + k]; to.addScaledVector(v.set(p[3 * i], p[3 * i + 1], p[3 * i + 2]).applyMatrix4(moves[joint[4 * i + k]]), weight[4 * i + k]); }
    points.push(to.divideScalar(all));
  }
  return { points, uv, index };
}

// ---- and what's at each point of ours
const { at: P, normal: N, hand } = finish(handShapeJob(form, true)), count = P.length / 3, them = theirs();
const light = half(picture("caucasian_realistic_baseColor")), dark = half(picture("african_realistic_baseColor")), folds = half(picture("hands_normal"));
/** Each one's middling colour, over all its points. */
const middling = [light, dark].map((t) => [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < them.uv.length; i += 2) s += linear(at(t, them.uv[i], them.uv[i + 1], k)); return s / (them.uv.length / 2); }));
const CELL = 0.008, cells = new Map<string, number[]>(), corner = (t: number, k: number) => them.points[them.index[t + k]];
for (let t = 0; t < them.index.length; t += 3) {
  const lo = corner(t, 0).clone().min(corner(t, 1)).min(corner(t, 2)).divideScalar(CELL).floor(), hi = corner(t, 0).clone().max(corner(t, 1)).max(corner(t, 2)).divideScalar(CELL).floor();
  for (let x = lo.x; x <= hi.x; x++) for (let y = lo.y; y <= hi.y; y++) for (let z = lo.z; z <= hi.z; z++) { const k = `${x} ${y} ${z}`; cells.set(k, [...(cells.get(k) ?? []), t]); }
}

/** Each nail on ours, from the finger's tip: where it starts and ends along the last bone, half its width, and which way it faces. */
const back = backOf(WRIST, J), NAILS: [from: number, to: number, half: number, facing: V][] = [
  [-0.0158, -0.0008, 0.0068, V(0.35, 0, -1)], [-0.0135, -0.0012, 0.0056, back], [-0.0138, -0.0012, 0.0058, back], [-0.0132, -0.0012, 0.0055, back], [-0.0112, -0.001, 0.0046, back]];
/** How much of a nail there is at a point, and how light it is there: the white at its end, the paler moon at its root, the line round it. */
function nailAt(p: V, n: V): [much: number, light: number] {
  for (let f = 0; f < 5; f++) {
    const d = p.clone().sub(J[f][3]);
    if (d.length() > 0.026) continue;
    const [from, to, wide, facing] = NAILS[f], z = J[f][3].clone().sub(J[f][2]).normalize(), up = facing.clone().addScaledVector(z, -facing.dot(z)).normalize(), side = z.clone().cross(up);
    if (n.dot(up) < 0.1) continue;
    const u = (2 * d.dot(z) - from - to) / (to - from), v = d.dot(side) / wide, r = (Math.abs(u) ** 3.2 + Math.abs(v) ** 3.2) ** (1 / 3.2), much = 1 - smoothstep(r, 0.92, 1.08);
    if (much > 0) return [much, 1 + 0.22 * smoothstep(u, 0.62, 0.78) + 0.09 * (1 - smoothstep(Math.hypot((u + 0.95) / 0.55, v / 0.75), 0.8, 1)) - 0.16 * smoothstep(r, 0.82, 0.98) * (u < 0.5 ? 1 : 0)];
  }
  return [0, 1];
}

const out = Buffer.alloc(7 * count), byte = (v: number) => clamp(Math.round(v), 0, 255), triangle = new T.Triangle(), near = V(), bary = V();
const rim = [...hand.on.border].flatMap((b, i) => (b ? [V().fromArray(P, 3 * i)] : []));
let off = 0;
for (let i = 0; i < count; i++) {
  const p = V().fromArray(P, 3 * i), n = V().fromArray(N, 3 * i), [x, y, z] = [p.x, p.y, p.z].map((v) => Math.floor(v / CELL));
  // (the nearest of theirs that faces the same way: a finger's front never gets its back)
  let best = Infinity, on = -1;
  const place = V();
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) for (const t of cells.get(`${x + a} ${y + b} ${z + c}`) ?? []) {
    triangle.set(corner(t, 0), corner(t, 1), corner(t, 2)).closestPointToPoint(p, near);
    const d = near.distanceTo(p) + 0.006 * (1 - triangle.getNormal(V()).dot(n));
    if (d < best) { best = d; on = t; place.copy(near); }
  }
  if (on < 0) throw new Error(`nothing of theirs near point ${i}: ${p.toArray()}`);
  off += place.distanceTo(p) / count;
  triangle.set(corner(on, 0), corner(on, 1), corner(on, 2)).getBarycoord(place, bary);
  const id = [0, 1, 2].map((k) => them.index[on + k]), uv = (c: number, k: number) => them.uv[2 * id[c] + k], [u, v] = [0, 1].map((k) => bary.x * uv(0, k) + bary.y * uv(1, k) + bary.z * uv(2, k));
  // it's all let in from the wrist down, so the hand's the arm's colour where they meet
  const past = p.clone().sub(WRIST).dot(ARM) - 0.0215, fade = smoothstep(past, 0, 0.034) * smoothstep(Math.min(...rim.map((r) => r.distanceTo(p))), 0.001, 0.014), [nail, shine] = nailAt(p, n), skin = fade * (1 - nail);
  const [pale, deep] = [light, dark].map((t, w) => [0, 1, 2].map((k) => linear(at(t, u, v, k)) / middling[w][k])), lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // (a dark hand's palm is a good deal paler than its back)
  const inner = 0.88 * smoothstep(-n.dot(back), 0.05, 0.6) * smoothstep(past, 0.005, 0.035);
  const plain = clamp(lum(pale), 0.45, 1.6), other = clamp(lum(deep), 0.45, 1.6) * (1 + 1.1 * inner);
  // which way the skin leans at a fold, square to how our own point faces
  const e1 = triangle.b.clone().sub(triangle.a), e2 = triangle.c.clone().sub(triangle.a), x1 = uv(1, 0) - uv(0, 0), y1 = uv(1, 1) - uv(0, 1), x2 = uv(2, 0) - uv(0, 0), y2 = uv(2, 1) - uv(0, 1), det = x1 * y2 - x2 * y1 || 1;
  const along = e1.clone().multiplyScalar(y2 / det).addScaledVector(e2, -y1 / det).normalize(), down = e2.clone().multiplyScalar(x1 / det).addScaledVector(e1, -x2 / det).normalize();
  const lean = along.multiplyScalar(2 * at(folds, u, v, 0) - 1).addScaledVector(down, 1 - 2 * at(folds, u, v, 1)).multiplyScalar(0.75 * skin);
  lean.addScaledVector(n, -lean.dot(n));
  out.set([byte(100 * (nail > 0.5 ? shine : 1 + 0.6 * (plain - 1) * skin)), byte(100 * (1 + 0.75 * (other - 1) * skin)), byte(128 + 400 * 0.2 * (pale[0] - lum(pale)) * skin), byte(255 * nail),
    ...lean.toArray().map((c) => byte(128 + 127 * c))], 7 * i);
}
// ---- which quads are worth cutting in four: those where a point put between two others isn't much like them
const { n, E, Q, ends, quads, fine } = hand.on, seen = [...hand.keep], where = new Map(seen.map((p, i) => [p, i])), SPLIT = Number(process.env.SPLIT ?? 2600);
const unlike = (p: number, between: number[]) => { let s = 0; for (let k = 0; k < 7; k++) { const d = out[7 * where.get(p)! + k] - between.reduce((t, b) => t + out[7 * b + k], 0) / between.length; s += (d * [1.3, 0.5, 0.4, 0.9, 0.7, 0.7, 0.7][k]) ** 2; } return s; };
const much = Array.from({ length: Q }, (_, q) => {
  let s = unlike(n + E + q, [0, 1, 2, 3].map((k) => quads[4 * q + k]));
  for (let k = 0; k < 4; k++) { const e = fine[24 * q + 6 * k + 1]; s += unlike(e, [ends[2 * (e - n)], ends[2 * (e - n) + 1]]); }
  return s;
});
const split = new Set(much.map((s, q) => [s, q]).sort((a, b) => b[0] - a[0]).slice(0, SPLIT).map(([, q]) => q)), mask = Buffer.alloc(Math.ceil(Q / 8));
for (const q of split) mask[q >> 3] |= 1 << (q & 7);
// (numbered as handSkin.ts will: the body's own points, then the others as its triangles come to them)
const order = new Set(Array.from({ length: n }, (_, i) => i));
for (const p of finer(fine, Q, (q) => split.has(q))) order.add(p);
const skin = Buffer.concat([...order].map((p) => { const i = 7 * where.get(p)!; return out.subarray(i, i + 7); }));
writeFileSync(TO, JSON.stringify({ plain: n, split: mask.toString("base64"), skin: skin.toString("base64") }) + "\n");
console.log(`${order.size} points a hand (${n} of them the body's own; ${split.size} of its ${Q} quads cut), ${(off * 1000).toFixed(1)} mm off theirs on the whole, ${(skin.length * 4 / 3 / 1024).toFixed(0)} KB`);
