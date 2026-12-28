import { beforeAll, expect, test } from "vitest";
import * as T from "three";
import { finish } from "../shared/slices";
import { CROWD_BONES, type Likeness, likenessJob } from "./likeness";
import { crowdLook, streetLook } from "./looks";
import { createThrong } from "./throng";

let her: Likeness;
beforeAll(() => { her = finish(likenessJob(crowdLook(streetLook(1)).who)); }, 60_000);
const made = () => { const t = createThrong(); t.take(1, her); return t; };
const at = (x: number) => new T.Matrix4().makeTranslation(x, 0, 0), CLOTH = [1, 2, 3, 4];
const drawn = (t: ReturnType<typeof made>) => t.pieces.filter((m) => m.count).map((m) => `${m.name.split(":")[2]} ${m.count}`);

test("nobody's drawn who hasn't been made", () => {
  const t = createThrong();
  t.begin();
  expect(t.put(1, at(0), 0, CLOTH, 3)).toBe(false);
});

test("the further off someone is the less they're drawn with, and each is one copy of one level", () => {
  const t = made();
  for (const [away, level] of [[2, 0], [10, 1], [20, 2], [60, 3], [300, 4]]) {
    t.begin();
    expect(t.put(1, at(0), 0, CLOTH, away)).toBe(true);
    t.end();
    expect(new Set(drawn(t))).toEqual(new Set([`${level} 1`]));
  }
});

test("a crowd of them close by goes on into the next level when there's no more room, and only then is there none", () => {
  const t = made();
  t.begin();
  let n = 0;
  while (n < 1000 && t.put(1, at(n), 0, CLOTH, 1)) n++;
  expect(n).toBeGreaterThanOrEqual(80); // (as many as there are places for in the native game)
  expect(n).toBeLessThan(1000);
});

test("each has their own place, pose and colours", () => {
  const t = made();
  t.begin();
  t.put(1, at(5), 3.5, [10, 20, 30, 40], 1);
  t.put(1, at(7), 0, [11, 21, 31, 41], 1);
  const m = t.pieces.find((p) => p.count)!, moved = new T.Matrix4();
  m.getMatrixAt(1, moved);
  expect(moved.elements[12]).toBe(7);
  expect([...m.userData.poses.array.slice(0, 2)]).toEqual([-4.5, -1]);
  expect([...m.userData.cloth.array.slice(0, 8)]).toEqual([10, 20, 30, 40, 11, 21, 31, 41]);
});

test("a pose of someone's own is worked out again only when they've moved, and let go when they're not drawn", () => {
  const t = made(), who = {}, filled: number[] = [];
  const pose = (as: number[], of: object = who) => { const p = t.limp(of, 0, as, (into, k) => { filled.push(k); into.fill(7, k * CROWD_BONES * 12, k * CROWD_BONES * 12 + 12); }); return p; };
  t.begin();
  const p = pose([1, 2])!;
  expect(p).toBeLessThan(0); // (not one of the strides')
  t.end();
  t.begin();
  expect(pose([1, 2])).toBe(p);
  expect(filled).toHaveLength(1);
  expect(pose([1, 3])).toBe(p);
  expect(filled).toHaveLength(2);
  t.end();
  // as many as there's room for, at once, and no more; and there's room again once they've gone
  t.begin();
  const others = Array.from({ length: 200 }, () => pose([0], {}));
  expect(others.filter((v) => v !== undefined).length).toBeGreaterThanOrEqual(60);
  expect(others.at(-1)).toBeUndefined();
  t.end();
  t.begin();
  expect(pose([1, 2])).toBeDefined();
});

test("a moving pose is told apart from a stride's by its sign", () => {
  const t = made();
  t.begin();
  const p = t.limp({}, 0, [1], () => {})!;
  t.put(1, at(0), p, CLOTH, 1);
  expect(t.pieces.find((m) => m.count)!.userData.poses.array[0]).toBe(0);
});
