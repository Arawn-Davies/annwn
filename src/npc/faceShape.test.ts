import { expect, test } from "vitest";
import * as T from "three";
import { choices, defaultLook, defaults, type Appearance } from "./appearance";
import data from "./faces.json";
import { dressFigures, portraitJob } from "./avatar";
import { faceShapeJob, headFit } from "./faceShape";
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
  const eye = (x: number, y: number, z: number) => x > 0.012 && x < 0.055 && y > 0.115 && y < 0.165 && z < -0.07;
  const where: Record<string, typeof nose> = {
    noseWidth: nose, noseLength: nose, noseHeight: nose, noseDepth: nose, noseBridge: nose, bridgeWidth: nose, noseTip: nose, nostrils: nose,
    earSize: ear, earsOut: ear, earHeight: ear, earLobes: ear, mouthWidth: mouth, mouthHeight: mouth, mouthDepth: mouth, mouthCorners: mouth, lips: mouth, upperLip: mouth, lowerLip: mouth, cupidsBow: mouth,
    eyeSize: eye, eyeSpacing: eye, eyeHeight: eye, eyeOpen: eye, eyeSlant: eye, eyeFold: eye, eyeBags: eye, browHeight: eye, browAngle: eye, browRidge: eye,
  };
  for (const a of looks) for (const [k, both] of Object.entries(data.sliders)) for (const v of both.length > 1 ? [-1, 1] : [1]) {
    const b = { ...a, [k]: v };
    expect(most(b, where[k] ?? (() => true)), `${a.sex} ${k} ${v}`).toBeGreaterThan(1);
    expect(most(b, (_x, y, z) => y - 0.018 - 0.57 * (z + 0.059) < 0.01), `${a.sex} ${k} ${v}, the neck`).toBe(0);
    if (where[k] === nose) expect(most(b, ear), `${a.sex} ${k} ${v}, the ears`).toBeLessThan(0.5);
    if (where[k] === ear) expect(most(b, nose), `${a.sex} ${k} ${v}, the nose`).toBeLessThan(0.5);
  }
});

test("no face and no slider tears the skin: what's joined stays near", () => {
  // how much longer the worst edge of the head gets, in mm (those that looked torn were 8 to 10)
  const torn = (a: Appearance) => {
    const g = finish(sourceJob(a.sex === "Female", "head")), p = g.attributes.position.array, ix = g.index!.array, m = shapeOf(a)!.move;
    let worst = 0;
    for (let i = 0; i < ix.length; i++) {
      const b = 3 * ix[i], c = 3 * ix[i % 3 === 2 ? i - 2 : i + 1];
      const was = Math.hypot(p[b] - p[c], p[b + 1] - p[c + 1], p[b + 2] - p[c + 2]);
      worst = Math.max(worst, Math.hypot(p[b] + m[b] - p[c] - m[c], p[b + 1] + m[b + 1] - p[c + 1] - m[c + 1], p[b + 2] + m[b + 2] - p[c + 2] - m[c + 2]) - was);
    }
    return worst * 1000;
  };
  for (const a of looks) for (const hair of ["Bald", "Crop"] as const) {
    for (const features of ready) expect(torn({ ...a, hair, features }), `${a.sex} ${hair} ${features}`).toBeLessThan(5);
    for (const [k, both] of Object.entries(data.sliders)) for (const v of both.length > 1 ? [-1, 1] : [1]) expect.soft(torn({ ...a, hair, [k]: v }), `${a.sex} ${hair} ${k} ${v}`).toBeLessThan(5);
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
    for (const [k, both] of Object.entries(data.sliders)) for (const v of both.length > 1 ? [-1, 1] : [1]) expect(through({ ...a, [k]: v }), `${a.sex} ${k} ${v}`).toBeLessThan(0.7);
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

test("the head's and the forehead's size take everything on the head with them, hair and all, and leave the neck", () => {
  const at = (more: object, ...[x, y, z]: readonly [number, number, number]) => headFit({ ...defaults, ...more } as Appearance).put(x, y, z);
  const ear = [0.09, 0.12, 0] as const, temple = [0.07, 0.18, -0.06] as const, front = [0, 0.19, -0.1] as const, chin = [0.02, 0.03, -0.09] as const;
  expect(at({}, ...temple)).toEqual([temple[0] * headFit(defaults).wide, temple[1] * headFit(defaults).tall, temple[2]]);
  expect(at({ headWidth: 1 }, ...ear)[0]).toBeGreaterThan(at({}, ...ear)[0] + 0.005);
  expect(at({ headLength: 1 }, ...front)[1]).toBeGreaterThan(at({}, ...front)[1] + 0.008);
  expect(at({ foreheadWidth: 1 }, ...temple)[0]).toBeGreaterThan(at({}, ...temple)[0] + 0.004);
  expect(at({ foreheadWidth: -1 }, ...temple)[0]).toBeLessThan(at({}, ...temple)[0] - 0.004);
  expect(at({ foreheadHeight: 1 }, ...front)[1]).toBeGreaterThan(at({}, ...front)[1] + 0.006);
  expect(at({ foreheadSlope: 1 }, ...front)[2]).toBeGreaterThan(at({}, ...front)[2] + 0.004);
  for (const k of ["foreheadWidth", "foreheadHeight", "foreheadSlope"]) for (const [x, y, z] of [ear, chin]) expect(at({ [k]: 1 }, x, y, z)).toEqual(at({}, x, y, z));
  const size = (more: object, name = "head") => {
    const figure = buildHumanFigure(1, true, true).group;
    dressFigures({ ...defaults, hair: "Crop", ...more } as Appearance, figure);
    const p = (figure.getObjectByName(name) as T.Mesh).geometry;
    p.computeBoundingBox();
    return p.boundingBox!;
  };
  expect(size({ foreheadHeight: 1 }, "crown").max.y).toBeGreaterThan(size({}, "crown").max.y + 0.006);
  expect(size({ headWidth: 1 }, "crown").max.x).toBeGreaterThan(size({}, "crown").max.x + 0.005);
  expect(size({ headWidth: 1, headLength: 1 }).min.y).toBeCloseTo(size({}).min.y, 3);
});
