import { beforeAll, expect, test } from "vitest";
import * as T from "three";
import { finish } from "../shared/slices";
import { buildHumanFigure } from "./human";
import { ARMED, CROWD_BONES, type Likeness, PHASES, POSES, TAKES, likenessJob, limpInto, partInto, poseAt, strideAt } from "./likeness";
import { CROWD, crowdLook, serviceLook, streetLook } from "./looks";

let her: Likeness, officer: Likeness;
beforeAll(() => {
  her = finish(likenessJob(crowdLook(streetLook(1)).who));
  const { who, service } = crowdLook(serviceLook("police", 0));
  officer = finish(likenessJob(who, service));
}, 60_000);

const count = (level: T.BufferGeometry[]) => level.reduce((n, g) => n + g.index!.count / 3, 0);
/** Where a shape's points are in a pose, as the card works it out. */
function posed(g: T.BufferGeometry, poses: Float32Array, pose: number): T.Box3 {
  const p = g.attributes.position, b = g.attributes.bone, s = g.attributes.share, box = new T.Box3(), v = new T.Vector3(), at = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    at.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = s.getComponent(i, k), o = (pose * CROWD_BONES + b.getComponent(i, k)) * 12;
      if (!w) continue;
      v.fromBufferAttribute(p, i);
      for (let r = 0; r < 3; r++) at.setComponent(r, at.getComponent(r) + w * (poses[o + 4 * r] * v.x + poses[o + 4 * r + 1] * v.y + poses[o + 4 * r + 2] * v.z + poses[o + 4 * r + 3]));
    }
    box.expandByPoint(at);
  }
  return box;
}

test("each level of detail is a good deal lighter than the last, and every one of them life-size and stood on the ground", () => {
  expect(her.levels).toHaveLength(5);
  expect(count(her.levels[0])).toBeGreaterThan(30_000);
  for (let k = 1; k < 5; k++) expect(count(her.levels[k])).toBeLessThan(count(her.levels[k - 1]) * 0.65);
  expect(count(her.levels[4])).toBeLessThan(2500);
  for (const level of her.levels) {
    const box = new T.Box3();
    for (const g of level) box.union(posed(g, her.poses, 0));
    expect(box.min.y).toBeGreaterThan(-0.06);
    expect(box.min.y).toBeLessThan(0.06);
    expect(box.max.y).toBeGreaterThan(1.55);
    expect(box.max.y).toBeLessThan(2.05);
  }
});

test("every point's shares come to one, and none's of a bone there isn't", () => {
  for (const g of her.levels.flat()) {
    const b = g.attributes.bone.array, s = g.attributes.share.array;
    for (let i = 0; i < s.length; i += 4) {
      expect(Math.abs(s[i] + s[i + 1] + s[i + 2] + s[i + 3] - 1)).toBeLessThan(0.01);
      if (Math.max(b[i], b[i + 1], b[i + 2], b[i + 3]) >= CROWD_BONES) throw new Error(`bone ${b[i]}`);
    }
  }
});

test("someone in the street takes their skin, hair, top and trousers from who they are; a uniform's the same on everybody", () => {
  const takes = (l: Likeness) => new Set(l.levels[0].flatMap((g) => [...g.attributes.takes.array]));
  expect(takes(her)).toEqual(new Set([TAKES.none, TAKES.skin, TAKES.hair, TAKES.top, TAKES.legs]));
  expect(takes(officer)).toEqual(new Set([TAKES.none, TAKES.skin, TAKES.hair]));
  // (what takes a colour is that colour's light and shade alone: it'd be coloured twice over)
  const [skin] = her.levels[0], c = skin.attributes.color, t = skin.attributes.takes;
  let sum = 0, n = 0;
  for (let i = 0; i < t.count; i++) if (t.getX(i) === TAKES.skin) (sum += c.getX(i)), n++;
  expect(sum / n).toBeGreaterThan(0.6);
  expect(sum / n).toBeLessThan(1.4);
});

test("nobody has specks of their hair's colour on their face, nor of their skin's in their hair", () => {
  for (const id of [...Array(10).keys(), 10, 13, 18, 19]) {
    const { who, service } = crowdLook(CROWD + id), [skin] = finish(likenessJob(who, service)).levels[1], t = skin.attributes.takes, b = skin.attributes.bone, p = skin.attributes.position;
    // (the front of the face, from the chin to the cheekbones)
    let face = 0, hair = 0, raw = 0, chin = Infinity;
    for (let i = 0; i < p.count; i++) if (b.getX(i) === 1 && t.getX(i) === TAKES.skin && p.getZ(i) < -0.09) chin = Math.min(chin, p.getY(i));
    for (let i = 0; i < p.count; i++) if (b.getX(i) === 1 && p.getZ(i) < -0.09 && p.getY(i) < chin + 0.085 && Math.abs(p.getX(i)) < 0.045) { face++; if (t.getX(i) === TAKES.hair) hair++; if (!t.getX(i)) raw++; }
    expect(face, `${id}`).toBeGreaterThan(200);
    expect(hair / face, `${id} ${who.hair}`).toBeLessThan(0.01);
    // (nor lips left the colour they were made in: they glowed on a dark face)
    if (!service) expect(raw / face, `${id}`).toBeLessThan(0.05);
  }
}, 60_000);

test("a stride goes round to where it began, each leg forward in turn", () => {
  const cloth = her.levels[2][0], foot = (pose: number, bone: number) => { const o = (pose * CROWD_BONES + bone) * 12; return her.poses[o + 11]; };
  const from = Math.floor(poseAt(1.35, 0)), a: number[] = [], b: number[] = [];
  for (let k = 0; k <= PHASES; k++) { a.push(foot(from + k, 11)); b.push(foot(from + k, 6)); }
  expect(Math.abs(a[0] - a[PHASES])).toBeLessThan(0.05);
  expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(0.3);
  // (half a stride apart)
  const front = (list: number[]) => list.indexOf(Math.min(...list.slice(0, PHASES)));
  expect(Math.abs(Math.abs(front(a) - front(b)) - PHASES / 2)).toBeLessThan(4);
  for (const k of [0, 9, 20]) expect(posed(cloth, her.poses, from + k).min.y).toBeGreaterThan(-0.12);
});

test("every pose asked for is one that's been worked out", () => {
  for (const speed of [0, 0.1, 0.3, 1, 2, 3.2, 5, 9]) for (const cycle of [0, 0.5, 0.999999, 1, 3.7]) {
    expect(poseAt(speed, cycle)).toBeLessThanOrEqual(POSES - 1);
    for (const armed of ["carries", "aims"] as const) expect(poseAt(speed, cycle, armed)).toBeLessThanOrEqual(POSES + 2 * ARMED - 1);
    expect(strideAt(speed)).toBeGreaterThan(1);
  }
  expect(her.poses.length).toBe(POSES * CROWD_BONES * 12);
  expect(officer.poses.length).toBe((POSES + 2 * ARMED) * CROWD_BONES * 12);
  expect(her.poses.every(Number.isFinite)).toBe(true);
});

test("an officer's gun is raised in front of them when they aim it", () => {
  const gun = officer.gun!.shape, aims = posed(gun, officer.poses, poseAt(0, 0, "aims")), carries = posed(gun, officer.poses, poseAt(0, 0, "carries"));
  expect(aims.getCenter(new T.Vector3()).y).toBeGreaterThan(1.25);
  expect(aims.min.z).toBeLessThan(-0.4);
  expect(carries.getCenter(new T.Vector3()).y).toBeLessThan(aims.getCenter(new T.Vector3()).y - 0.2);
});

test("a lost arm's gone from whoever lost it, and is all there is of itself", () => {
  const rig = buildHumanFigure(0, true, true);
  rig.fit(her.at);
  const limbs = Array.from({ length: 6 }, () => ({ angle: 0, rate: 0, out: 0 })) as never, poses = new Float32Array(3 * CROWD_BONES * 12);
  limpInto(rig, { limbs, lying: 0 }, undefined, poses, 0);
  limpInto(rig, { limbs, lying: 0 }, [undefined, undefined, undefined, undefined, "gone"], poses, 1);
  const joint = partInto(rig, 4, poses, 2), skin = her.levels[1][0];
  const whole = posed(skin, poses, 0), less = posed(skin, poses, 1), arm = posed(skin, poses, 2);
  expect(whole.max.x).toBeGreaterThan(less.max.x + 0.03);
  expect(less.min.x).toBeCloseTo(whole.min.x, 2);
  expect(joint.x).toBeGreaterThan(0.1);
  expect(arm.min.x).toBeGreaterThan(0.05);
  expect(arm.max.y - arm.min.y).toBeLessThan(0.95);
});

test("there's one for everybody who's met out of doors", () => {
  expect(streetLook(-13)).toBe(CROWD + 3);
  for (const s of ["police", "swat", "army", "raf"] as const) for (const n of [0, 1]) expect(crowdLook(serviceLook(s, n)).service).toBe(s);
});
