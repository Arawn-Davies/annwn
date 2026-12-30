import { expect, test } from "vitest";
import * as THREE from "three";
import { dressFigures, makeJob, putOn } from "./avatar";
import { buildHumanFigure, createCrowd, pedestrianLook } from "./human";
import { likenessJob } from "./likeness";
import { CROWD, crowdLook } from "./looks";
import { dressPlayer, likenessFrom, madeFrom, tailorFor, tailorJob, type Sent, type Tailored } from "./tailor";
import { finish } from "../shared/slices";
import { buildWalkGraph } from "./pedestrians";

/** As it arrives from another engine: nothing but the plan's text and the bytes. */
const across = ({ plan, arrays }: Sent): Sent => ({ plan: `${plan}`, arrays: arrays.map((a) => a.slice(0)) });
const shapes = (group: THREE.Group) => {
  const out: THREE.Mesh[] = [];
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
};
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

test("someone dressed in clothes made elsewhere is the same as one dressed here", () => {
  // short hair, hair that hangs, and hair tied back
  for (const id of [0, 1, 9]) {
    const here = buildHumanFigure(id, true, true), sent = buildHumanFigure(id, true, true), look = pedestrianLook(id);
    putOn(look, "clear", finish(makeJob(look, "clear")), here.group);
    putOn(look, "clear", madeFrom(across(tailorFor(id))), sent.group);
    const a = shapes(here.group), b = shapes(sent.group);
    expect(b.map((m) => m.name)).toEqual(a.map((m) => m.name));
    a.forEach((m, i) => {
      const g = m.geometry, h = b[i].geometry;
      expect(Object.keys(h.attributes).sort()).toEqual(Object.keys(g.attributes).sort());
      for (const k in g.attributes) expect(same(g.attributes[k].array, h.attributes[k].array), `${id} ${m.name} ${k}`).toBe(true);
      expect(same(g.index?.array ?? [], h.index?.array ?? []), `${id} ${m.name} index`).toBe(true);
    });
  }
}, 60000);

test("what's sent is as the native renderer takes it, so nothing's converted a number at a time", () => {
  const made = madeFrom(across(tailorFor(3)));
  for (const g of [...Object.values(made.worn!.sheets), made.head!, made.lengths!]) {
    expect(g!.index!.array).toBeInstanceOf(Uint32Array);
    if (g!.attributes.skinIndex) expect(g!.attributes.skinIndex.array).toBeInstanceOf(Uint8Array);
  }
}, 60000);

test("somebody in the crowd arrives as they were made", () => {
  const { who, service } = crowdLook(CROWD + 12), here = finish(likenessJob(who, service)), there = likenessFrom(across(tailorFor(CROWD + 12)));
  expect(there.at).toEqual(here.at);
  expect(there.gun!.id).toBe(here.gun!.id);
  expect(same(there.poses, here.poses)).toBe(true);
  expect(there.levels.map((l) => l.length)).toEqual(here.levels.map((l) => l.length));
  [...there.levels.flat(), there.gun!.shape].forEach((g, k) => {
    const h = [...here.levels.flat(), here.gun!.shape][k];
    expect(g.index!.array).toBeInstanceOf(Uint32Array);
    expect(g.attributes.bone.array).toBeInstanceOf(Uint8Array);
    for (const key of ["position", "normal", "color", "bone", "share", "takes"]) expect(same(g.attributes[key].array, h.attributes[key].array), `${k} ${key}`).toBe(true);
    expect(same(g.index!.array, h.index!.array)).toBe(true);
  });
}, 60000);

test("with a tailor the crowd waits for each person, making none itself", () => {
  const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
  const walker = (t: number) => ({ from: graph.find(0, 0)!, to: graph.find(0, -100)!, t, speed: 1.2, seed: 1 });
  const asked: number[] = [], sent = new Map<number, Sent>();
  let ready = false;
  const crowd = createCrowd(2, true, () => {}, (id) => {
    asked.push(id);
    if (!ready) return null;
    if (!sent.has(id)) sent.set(id, across(tailorFor(id)));
    return sent.get(id)!;
  });
  const peds = [walker(0.1), { ...walker(0.15), seed: 2 }];
  const step = () => crowd.update(peds, graph, () => 0, 0, -10, 50, 1 / 60);
  for (let i = 0; i < 40; i++) step();
  expect(asked.length).toBeGreaterThan(0);
  expect(crowd.throng!.pieces).toHaveLength(0);
  expect((crowd.group.children[0] as THREE.InstancedMesh).count).toBe(2);
  ready = true;
  // one a frame: the first, then the other, and both are drawn whole
  for (let i = 0; i < 3; i++) step();
  expect(new Set(crowd.throng!.pieces.filter((m) => m.count).map((m) => m.userData.look)).size).toBe(2);
  expect((crowd.group.children[0] as THREE.InstancedMesh).count).toBe(0);
}, 60000);

test("the clothes are made in pieces, so the game closing can leave them between two", () => {
  for (const id of [3, CROWD + 12]) {
    const job = tailorJob(id);
    let pieces = 0, step = job.next();
    for (; !step.done; step = job.next()) pieces++;
    expect(pieces).toBeGreaterThan(50);
    expect(step.value.plan).toBe(tailorFor(id).plan);
  }
});

test("another player's clothes are made away from the game's own thread, whatever they've chosen, and look the same", () => {
  const look = { ...pedestrianLook(4), hair: pedestrianLook(1).hair };
  const here = buildHumanFigure(4242, true, true), there = buildHumanFigure(4242, true, true);
  dressFigures(look, here.group);
  let asked = 0;
  const ids = new Set<number>();
  const elsewhere: Tailored = (id, given) => (ids.add(id), ++asked < 4 ? null : across(finish(tailorJob(id, given))));
  const step = dressPlayer(look, elsewhere, there.group);
  expect([step(), step(), step()]).toEqual(["waiting", "waiting", "waiting"]); // (nothing done here meanwhile)
  expect(step()).toBe("done");
  expect(ids.size).toBe(1);
  const a = shapes(here.group), b = shapes(there.group);
  expect(b.map((m) => m.name)).toEqual(a.map((m) => m.name));
  a.forEach((m, i) => {
    for (const k in m.geometry.attributes) expect(same(m.geometry.attributes[k].array, b[i].geometry.attributes[k].array), `${m.name} ${k}`).toBe(true);
  });
  expect(there.group.userData.cullRadius).toBeCloseTo(new THREE.Box3().setFromObject(here.group).getSize(new THREE.Vector3()).length() / 2, 0);
  // two players are never taken for each other
  dressPlayer(look, elsewhere, there.group)();
  expect(ids.size).toBe(2);
}, 60000);

test("a player in a skirt, or with nobody to make them, is dressed here a piece at a time", () => {
  const skirt = { ...pedestrianLook(4), sex: "Female" as const, legs: "Circle skirt" as const };
  for (const [look, tailored] of [[skirt, () => false], [pedestrianLook(2), undefined]] as [typeof skirt, Tailored | undefined][]) {
    const here = buildHumanFigure(4242, true, true), there = buildHumanFigure(4242, true, true), step = dressPlayer(look, tailored, there.group);
    dressFigures(look, here.group);
    let pieces = 1;
    while (step() === "more") pieces++;
    expect(pieces).toBeGreaterThan(20);
    expect(shapes(there.group).map((m) => m.name)).toEqual(shapes(here.group).map((m) => m.name));
  }
}, 60000);
