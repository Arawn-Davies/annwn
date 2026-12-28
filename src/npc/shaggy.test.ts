import * as THREE from "three";
import { expect, test } from "vitest";
import { buildHumanFigure } from "./human";
import { createLocomotion } from "./locomotion";
import { layShaggy, shaggyJob, whole } from "./shaggy";

const made = () => {
  const figure = buildHumanFigure(4242, true, true);
  let pieces = 0;
  for (const _ of shaggyJob(figure)) pieces++;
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
