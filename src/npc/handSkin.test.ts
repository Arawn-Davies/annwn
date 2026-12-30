import { expect, test } from "vitest";
import * as T from "three";
import { tones } from "./appearance";
import { type Sex, FINGER_BONES, bodyForm, handsApart } from "./body";
import { handColours, handsJob } from "./handSkin";
import { finish } from "../shared/slices";
import { wear } from "./clothes";
import { defaults } from "./appearance";

const sexes: Sex[] = ["Male", "Female"];
const hands = (sex: Sex, fine = true) => finish(handsJob(bodyForm(sex, "Regular"), fine));
const lum = (c: ArrayLike<number>, i: number) => 0.2126 * c[3 * i] + 0.7152 * c[3 * i + 1] + 0.0722 * c[3 * i + 2];

/** The points on the edge of some triangles: where the hands join the arms. */
function rim(faces: Uint32Array): Set<number> {
  const seen = new Map<string, number>();
  for (let i = 0; i < faces.length; i++) { const a = faces[i], b = faces[i % 3 === 2 ? i - 2 : i + 1], k = a < b ? `${a}_${b}` : `${b}_${a}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  const out = new Set<number>();
  for (const [k, n] of seen) if (n === 1) for (const p of k.split("_")) out.add(+p);
  return out;
}

test("the finer hands join the arms with no gap: at the wrist they're the body's own points, its shading and its colour", () => {
  for (const sex of sexes) {
    const form = bodyForm(sex, "Regular"), { pool, faces } = hands(sex), edge = [...rim(faces)], colour = handColours(tones.Olive, sex === "Female", true), skin = new T.Color(tones.Olive);
    const old = [...rim(handsApart().hands)].map((i) => ({ at: new T.Vector3().fromArray(form.skin, 3 * i), faces: new T.Vector3().fromArray(form.normal, 3 * i).normalize() })), at = new T.Vector3(), faced = new T.Vector3();
    expect(edge.length).toBe(old.length);
    for (const i of edge) {
      at.fromArray(pool.at, 3 * i);
      const same = old.filter((p) => p.at.distanceTo(at) < 1e-6);
      expect(same.length).toBeGreaterThan(0);
      expect(Math.max(...same.map((p) => p.faces.dot(faced.fromArray(pool.normal, 3 * i))))).toBeGreaterThan(0.9995); // (within 2 degrees)
      expect(Math.abs(colour[3 * i] / skin.r - 1) + Math.abs(colour[3 * i + 1] / skin.g - 1) + Math.abs(colour[3 * i + 2] / skin.b - 1)).toBeLessThan(0.05);
    }
  }
});

test("they're the hands there were, only finer: on the body's surface, two alike, each point going with a hand's own bones", () => {
  for (const sex of sexes) {
    const form = bodyForm(sex, "Regular"), { pool, faces } = hands(sex), coarse = hands(sex, false), half = pool.count / 2;
    expect(coarse.faces.length).toBe(handsApart().hands.length);
    expect(faces.length).toBeGreaterThan(2 * coarse.faces.length);
    expect(rim(faces).size).toBe(rim(coarse.faces).size); // (no gap where what's finer meets what isn't)
    let most = 0;
    for (let i = 0; i < coarse.pool.count; i++) {
      const k = i < coarse.pool.count / 2 ? i : half + i - coarse.pool.count / 2; // (the first of each hand's points are the body's)
      most = Math.max(most, Math.hypot(...[0, 1, 2].map((d) => pool.at[3 * k + d] - coarse.pool.at[3 * i + d])));
    }
    expect(most).toBeLessThan(0.0012);
    for (let i = 0; i < half; i++) {
      expect(pool.at[3 * (half + i)]).toBeCloseTo(-pool.at[3 * i], 6);
      expect(pool.normal[3 * (half + i)]).toBeCloseTo(-pool.normal[3 * i], 6);
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = pool.share[4 * i + k], b = pool.bone[4 * i + k], l = pool.bone[4 * (half + i) + k];
        sum += w;
        if (!w) continue;
        expect(b < FINGER_BONES + 15 && ![7, 8, 13].includes(b), `right ${b}`).toBe(true);
        expect(l >= FINGER_BONES + 15 || [0, 7, 8, 13, 18, 19, 23].includes(l), `left ${l}`).toBe(true);
      }
      expect(sum).toBeCloseTo(1, 4);
    }
    // (every triangle faces out, on both)
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
    let wrong = 0;
    for (let i = 0; i < faces.length; i += 3) {
      a.fromArray(pool.at, 3 * faces[i]); b.fromArray(pool.at, 3 * faces[i + 1]).sub(a); c.fromArray(pool.at, 3 * faces[i + 2]).sub(a);
      if (b.cross(c).dot(n.fromArray(pool.normal, 3 * faces[i])) < 0) wrong++;
    }
    expect(wrong / (faces.length / 3)).toBeLessThan(0.01);
    expect(form.skin.length).toBeGreaterThan(0);
  }
});

test("each finger has a nail, on the back of its last bone and not the front: paler than the skin round it, or on the palest skin pinker", () => {
  for (const sex of sexes) {
    const { at } = bodyForm(sex, "Regular"), { pool } = hands(sex), half = pool.count / 2, plain = handColours(0xffffff, false, true), v = new T.Vector3(), n = new T.Vector3();
    const J = at.fingers.map((f) => f.map((p) => new T.Vector3(...(p as [number, number, number])))), wrist = new T.Vector3(...(at.wrist as [number, number, number]));
    const back = J[2][0].clone().sub(wrist).cross(J[1][0].clone().sub(J[4][0])).normalize();
    for (const tone of [tones.Porcelain, tones.Olive, tones.Espresso]) {
      const colour = handColours(tone, sex === "Female", true);
      for (let f = 0; f < 5; f++) {
        let nail = 0, nails = 0, skin = 0, skins = 0, pink = 0, pinkSkin = 0;
        for (let i = 0; i < half; i++) {
          v.fromArray(pool.at, 3 * i);
          if (v.distanceTo(J[f][3]) > 0.024) continue;
          n.fromArray(pool.normal, 3 * i);
          const isNail = plain[3 * i + 2] < 0.97 * plain[3 * i] && plain[3 * i + 1] < 0.9 && pinned(plain, i);
          if (isNail) { nails++; nail += lum(colour, i); pink += colour[3 * i] / colour[3 * i + 1]; if (f) expect(n.dot(back), `${sex} finger ${f}`).toBeGreaterThan(-0.3); }
          else { skins++; skin += lum(colour, i); pinkSkin += colour[3 * i] / colour[3 * i + 1]; }
        }
        expect(nails, `${sex} finger ${f}`).toBeGreaterThan(40);
        expect(nails, `${sex} finger ${f}`).toBeLessThan(skins);
        if (tone === tones.Porcelain) expect(pink / nails, `${sex} finger ${f}`).toBeGreaterThan((pinkSkin / skins) * 1.05);
        else expect(nail / nails, `${sex} finger ${f}`).toBeGreaterThan((skin / skins) * 1.05);
      }
    }
  }
});
/** On white skin a nail's the only thing that's pink. */
const pinned = (c: Float32Array, i: number) => c[3 * i] - c[3 * i + 1] > 0.12;

test("hands are the colour of the arms they're on, whoever's they are, with paler palms on dark skin", () => {
  for (const [name, hex] of Object.entries(tones)) for (const fine of [true, false]) {
    const { pool } = hands("Male", fine), colour = handColours(hex, false, fine), skin = new T.Color(hex), half = pool.count / 2, { at } = bodyForm("Male", "Regular");
    const mean = [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < pool.count; i++) s += colour[3 * i + k]; return s / pool.count; });
    for (const [k, c] of [skin.r, skin.g, skin.b].entries()) { expect(mean[k] / c, `${name} ${k}`).toBeGreaterThan(0.85); expect(mean[k] / c, `${name} ${k}`).toBeLessThan(["Espresso", "Walnut", "Umber"].includes(name) ? 1.6 : 1.3); }
    const back = [0, 0], palm = [0, 0];
    for (let i = 0; i < half; i++) if (pool.at[3 * i + 1] < at.wrist[1] - 0.04 && pool.at[3 * i + 1] > at.wrist[1] - 0.09) { const s = pool.normal[3 * i] > 0.6 ? back : pool.normal[3 * i] < -0.6 ? palm : undefined; if (s) { s[0] += lum(colour, i); s[1]++; } }
    if (name === "Espresso" || name === "Walnut" || name === "Umber") expect(palm[0] / palm[1], name).toBeGreaterThan((1.25 * back[0]) / back[1]);
    expect(colour.every((c) => c >= 0 && c <= 1)).toBe(true);
  }
});

test("only who's asked for finer hands has them: everyone else's have the points they had, with the new skin", () => {
  const plain = wear(defaults, "clear"), fine = wear(defaults, "clear", true), count = (w: typeof plain) => w.sheets.skin!.attributes.position.count;
  expect(count(fine)).toBeGreaterThan(count(plain) + 10000);
  expect(count(fine)).toBeLessThan(count(plain) + 30000);
  const c = plain.sheets.skin!.attributes.color, seen = new Set<string>();
  for (let i = 0; i < c.count; i++) seen.add(`${c.getX(i).toFixed(3)} ${c.getY(i).toFixed(3)}`);
  expect(seen.size).toBeGreaterThan(200);
});
