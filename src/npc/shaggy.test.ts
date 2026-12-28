import * as THREE from "three";
import { expect, test } from "vitest";
import { buildHumanFigure } from "./human";
import { createLocomotion } from "./locomotion";
import { newRagdoll } from "./ragdoll";
import { sever } from "./severed";
import { finish } from "../shared/slices";
import { createCrowd } from "./human";
import { type Pedestrian, buildWalkGraph } from "./pedestrians";
import { layShaggy, shaggyParts, wearShaggy, whole } from "./shaggy";
import { type Sent, shaggyFrom, tailorShaggy } from "./tailor";

const made = () => {
  const figure = buildHumanFigure(4242, true, true);
  let pieces = 0;
  const job = shaggyParts();
  for (let step = job.next(); ; step = job.next(), pieces++) if (step.done) { wearShaggy(figure, step.value); break; }
  return { figure, pieces, parts: figure.group.getObjectsByProperty("isMesh", true).filter((m) => m.name.startsWith("shaggy:")) as THREE.Mesh[] };
};
const extent = (group: THREE.Object3D) => {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  group.traverseVisible((o) => (o as THREE.Mesh).isMesh && box.union(new THREE.Box3().setFromObject(o, true)));
  return box;
};

test("a great wide man with his feet on the ground, all his own parts, and none of the plain figure's showing", { timeout: 60000 }, () => {
  const { figure, pieces, parts } = made();
  expect(parts).toHaveLength(12);
  expect(pieces).toBeGreaterThan(80); // (in small enough pieces to be made while you play)
  figure.group.traverseVisible((o) => (o as THREE.Mesh).isMesh && expect(o.name).toMatch(/^shaggy:/));
  const box = extent(figure.group), size = box.getSize(new THREE.Vector3());
  expect(Math.abs(box.min.y)).toBeLessThan(0.04);
  expect(size.y).toBeGreaterThan(1.75);
  expect(size.x).toBeGreaterThan(0.85);
  const corners = parts.flatMap((m) => [...(m.geometry.getAttribute("position").array as Float32Array)]);
  expect(corners.every(Number.isFinite)).toBe(true);
  expect(parts.reduce((n, m) => n + m.geometry.index!.count / 3, 0)).toBeLessThan(150000);
});

test("he's shaggy: most of what there is of him is hair, and each surface faces outwards", { timeout: 60000 }, () => {
  const { parts } = made();
  const torso = parts.find((m) => m.name === "shaggy:torso")!, p = torso.geometry.getAttribute("position"), n = torso.geometry.getAttribute("normal");
  let out = 0;
  for (let i = 0; i < p.count; i++) if (p.getX(i) * n.getX(i) + p.getZ(i) * n.getZ(i) > 0) out++;
  expect(out / p.count).toBeGreaterThan(0.85);
  expect(p.count).toBeGreaterThan(3000 * 7);
});

test("he walks as anyone does, and lies where he falls", { timeout: 60000 }, () => {
  const { figure } = made(), step = createLocomotion(figure);
  for (let k = 0; k < 30; k++) step(0, -4 / 60, 1 / 60, 0);
  expect(figure.group.getObjectByName("leftLeg")!.parent!.rotation.x).not.toBeCloseTo(figure.group.getObjectByName("rightLeg")!.parent!.rotation.x, 1);
  layShaggy(figure, { x: 10, z: 20, heading: 0.4, fallen: 1 }, 5, 2);
  const down = extent(figure.group), size = down.getSize(new THREE.Vector3());
  expect(size.y).toBeLessThan(1.4); // (flat, and twice an ordinary man's size)
  expect(Math.max(size.x, size.z)).toBeGreaterThan(3);
  expect(down.min.y).toBeGreaterThan(4.6);
  expect(whole({ x: 0, z: 0, heading: 0, fallen: 0 })).toBe(true);
});

const across = ({ plan, arrays }: Sent): Sent => ({ plan: `${plan}`, arrays: arrays.map((a) => a.slice(0)) });
test("made on the tailor's thread, he's the same man", { timeout: 60000 }, () => {
  const here = finish(shaggyParts()), sent = shaggyFrom(across(tailorShaggy()));
  expect(Object.keys(sent)).toEqual(Object.keys(here));
  for (const name in here) for (const key in here[name].attributes) expect(sent[name].attributes[key].array.length).toBe(here[name].attributes[key].array.length);
  expect(sent.torso.index!.array).toBeInstanceOf(Uint32Array);
  expect(sent.head.attributes.position.getX(500)).toBe(here.head.attributes.position.getX(500));
});

test("in the crowd: himself near you, the plain figure (a wide one) far off or with an arm gone, and lying where he's fallen", { timeout: 60000 }, () => {
  const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -400] }]);
  const added: THREE.Group[] = [];
  const crowd = createCrowd(2, true, (g) => added.push(g));
  crowd.dress(0, false, false, 0, true);
  const him = { from: graph.find(0, 0)!, to: graph.find(0, -400)!, t: 0.1, speed: 4, seed: 1, scale: 2 } as Pedestrian;
  const step = (z: number, n = 1) => { for (let k = 0; k < n; k++) crowd.update([him], graph, () => 0, 0, z, 200, 1 / 60); };
  const shown = () => added.some((g) => g.visible && g.getObjectByName("shaggy:torso"));
  const plain = () => (crowd.group.children.find((m) => m.name === "crowd:torso") as THREE.InstancedMesh);
  for (let k = 0; k < 4000 && !shown(); k++) step(-20);
  expect(shown()).toBe(true);
  expect(plain().count).toBe(0);
  expect(added.find((g) => g.getObjectByName("shaggy:torso"))!.scale.x).toBe(2);
  step(-190);
  expect(shown()).toBe(false);
  expect(plain().count).toBe(1);
  const m = plain().instanceMatrix.array;
  expect(Math.hypot(m[0], m[1], m[2])).toBeGreaterThan(2.5); // (across: twice the size, and half as wide again)
  step(-20);
  expect(shown()).toBe(true);
  const rag = newRagdoll(0, 1, -30, { x: 0, y: 1, z: 0 }, 5);
  him.down = { x: 0, z: -30, heading: 0, elapsed: 3, rag };
  step(-20);
  expect(shown()).toBe(true);
  sever(rag, 3, { x: 1, y: 1, z: 0 });
  step(-20);
  expect(shown()).toBe(false);
});
