import { expect, test } from "vitest";
import * as THREE from "three";
import { dressFigures, putOn } from "./avatar";
import { buildHumanFigure, createCrowd, pedestrianLook } from "./human";
import { madeFrom, tailorFor, type Sent } from "./tailor";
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
    dressFigures(look, here.group);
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

test("with a tailor the crowd waits for each person's clothes, making none itself", () => {
  const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
  const walker = (t: number) => ({ from: graph.find(0, 0)!, to: graph.find(0, -100)!, t, speed: 1.2, seed: 1 });
  const close: THREE.Group[] = [], asked: number[] = [], sent = new Map<number, Sent>();
  let ready = false;
  const crowd = createCrowd(2, true, (o) => close.push(o), (id) => {
    asked.push(id);
    if (!ready) return null;
    if (!sent.has(id)) sent.set(id, across(tailorFor(id)));
    return sent.get(id)!;
  });
  const peds = [walker(0.1), { ...walker(0.15), seed: 2 }];
  const step = () => crowd.update(peds, graph, () => 0, 0, -10, 50, 1 / 60);
  for (let i = 0; i < 40; i++) step();
  expect(asked.length).toBeGreaterThan(0);
  expect(close).toHaveLength(0);
  expect((crowd.group.children[0] as THREE.InstancedMesh).count).toBe(2);
  ready = true;
  // one a frame: the first is put on, then the other, and both are drawn whole
  step();
  expect(close).toHaveLength(1);
  step();
  step();
  expect(close.filter((o) => o.visible)).toHaveLength(2);
  expect((crowd.group.children[0] as THREE.InstancedMesh).count).toBe(0);
}, 60000);
