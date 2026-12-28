import { expect, test } from "vitest";
import * as T from "three";
import { choices, defaultLook, defaults, leastOf, sliderKeys, type Appearance, type Slider } from "./appearance";
import { dressFigures, portraitJob } from "./avatar";
import { faceShapeJob } from "./faceShape";
import { buildHumanFigure } from "./human";
import { sourceJob } from "./portraitMesh";
import { finish } from "../shared/slices";

const ready = choices.features.filter((f) => f !== "Original");
const looks = (["Female", "Male"] as const).map((sex) => ({ ...defaultLook(sex), hair: "Bald", beard: "Clean shaven", glasses: "None" }) as Appearance);
const shapeOf = (a: Appearance) => finish(faceShapeJob(a));
const headOf = (a: Appearance) => finish(sourceJob(a.sex === "Female", "head")).attributes.position.array;
/** How far the points inside a box of the head go, the most of any. */
const most = (a: Appearance, inside: (x: number, y: number, z: number) => boolean) => {
  const p = headOf(a), m = shapeOf(a)!.move;
  let far = 0;
  for (let i = 0; i < p.length; i += 3) if (inside(Math.abs(p[i]), p[i + 1], p[i + 2])) far = Math.max(far, Math.hypot(m[i], m[i + 1], m[i + 2]));
  return far * 1000;
};

test("a face with nothing chosen for it is left alone", () => {
  for (const a of looks) expect(shapeOf(a)).toBeUndefined();
});

test("there are ten ready-made faces for each sex, all of them different, and none far from a face", () => {
  expect(ready.length).toBe(10);
  for (const a of looks) {
    const moves = ready.map((features) => shapeOf({ ...a, features })!.move);
    moves.forEach((m, i) => {
      const far = m.reduce((s, v) => Math.max(s, Math.abs(v)), 0);
      expect(far, `${a.sex} ${ready[i]}`).toBeGreaterThan(0.003);
      expect(far, `${a.sex} ${ready[i]}`).toBeLessThan(0.025);
      for (let j = 0; j < i; j++) expect(m.reduce((s, v, k) => Math.max(s, Math.abs(v - moves[j][k])), 0), `${ready[i]} and ${ready[j]}`).toBeGreaterThan(0.002);
    });
  }
});

test("each slider moves its own part of the face, both ways, and the neck stays where the body meets it", () => {
  const nose = (x: number, y: number, z: number) => x < 0.02 && y > 0.075 && y < 0.14 && z < -0.1;
  const ear = (x: number, y: number) => x > 0.083 && y > 0.08 && y < 0.16;
  const mouth = (x: number, y: number, z: number) => x < 0.025 && y > 0.045 && y < 0.08 && z < -0.08;
  const where: Partial<Record<Slider, typeof nose>> = { noseWidth: nose, noseLength: nose, noseBridge: nose, earSize: ear, earsOut: ear, mouthWidth: mouth, lips: mouth };
  for (const a of looks) for (const k of sliderKeys) for (const v of leastOf(k) < 0 ? [-1, 1] : [1]) {
    const b = { ...a, [k]: v };
    expect(most(b, where[k] ?? (() => true)), `${a.sex} ${k} ${v}`).toBeGreaterThan(1);
    expect(most(b, (_x, y, z) => y - 0.018 - 0.57 * (z + 0.059) < 0.01), `${a.sex} ${k} ${v}, the neck`).toBe(0);
    if (where[k] === nose) expect(most(b, ear), `${a.sex} ${k} ${v}, the ears`).toBeLessThan(0.5);
    if (where[k] === ear) expect(most(b, nose), `${a.sex} ${k} ${v}, the nose`).toBeLessThan(0.5);
  }
});

test("a slider half way does half as much, and adds to a ready-made face", () => {
  const a = looks[0], whole = shapeOf({ ...a, jaw: 1 })!.move, half = shapeOf({ ...a, jaw: 0.5 })!.move;
  const face = shapeOf({ ...a, features: "Face 2" })!.move, both = shapeOf({ ...a, features: "Face 2", jaw: 1 })!.move;
  for (let i = 0; i < whole.length; i += 301) {
    expect(half[i]).toBeCloseTo(whole[i] / 2, 6);
    expect(both[i]).toBeCloseTo(face[i] + whole[i], 6);
  }
});

test("the eyes stay behind their lids, whatever the face", () => {
  // the lids' points in front of the eyeball, and how far the ball comes out through them at worst
  const through = (a: Appearance) => {
    const p = headOf(a), s = shapeOf(a), e = s?.eye ?? { x: 0, y: 0, z: 0, size: 1 }, X = a.sex === "Female" ? 0.0324 : 0.0335;
    const out = (x: number, y: number, z: number, size: number) => (Math.hypot(x / 0.0182, y / 0.017, z / 0.0181) / size - 1) * 18;
    let worst = 0;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] - X, y = p[i + 1] - 0.134, z = p[i + 2] + 0.073;
      if (z > -0.006 || Math.hypot(x, y) > 0.017 || out(x, y, z, 1) < 0) continue;
      const m = s?.move ?? [];
      worst = Math.min(worst, out(x + (m[i] ?? 0) - e.x, y + (m[i + 1] ?? 0) - e.y, z + (m[i + 2] ?? 0) - e.z, e.size));
    }
    return -worst;
  };
  for (const a of looks) {
    for (const features of ready) expect(through({ ...a, features }), `${a.sex} ${features}`).toBeLessThan(0.7);
    for (const k of ["eyeSize", "eyeSlant", "age", "cheeks"] as const) for (const v of [-1, 1]) if (v >= leastOf(k)) expect(through({ ...a, [k]: v }), `${a.sex} ${k} ${v}`).toBeLessThan(0.7);
  }
});

test("a head's made again when its face changes, and is sound: no point astray", () => {
  const figure = buildHumanFigure(1, true, true).group, geometry = () => (figure.getObjectByName("head") as T.Mesh).geometry;
  dressFigures(defaults, figure);
  const before = geometry();
  dressFigures({ ...defaults, noseWidth: 1 }, figure);
  const wide = geometry();
  expect(wide).not.toBe(before);
  dressFigures({ ...defaults, noseWidth: 1, features: "Face 1" }, figure);
  expect(geometry()).not.toBe(wide);
  for (const a of looks) for (const features of ["Face 4", "Face 10"] as const) {
    const g = finish(portraitJob({ ...a, features, beard: a.sex === "Male" ? "Beard" : "Clean shaven", glasses: "Sunglasses" }));
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect([min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite)).toBe(true);
    // (no bigger than the head it was, but for a few millimetres)
    const as = finish(portraitJob({ ...a, beard: a.sex === "Male" ? "Beard" : "Clean shaven", glasses: "Sunglasses" }));
    as.computeBoundingBox();
    const was = as.boundingBox!;
    for (const k of ["x", "y", "z"] as const) { expect(Math.abs(max[k] - was.max[k])).toBeLessThan(0.012); expect(Math.abs(min[k] - was.min[k])).toBeLessThan(0.012); }
  }
});
