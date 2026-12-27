import * as THREE from "three";
import { expect, test } from "vitest";
import { type Actor, damage } from "../npc/behaviour";
import { newRagdoll } from "../npc/ragdoll";
import { buildWalkGraph } from "../npc/pedestrians";
import { GONE, TORSO } from "../npc/severed";
import { createBloodshed } from "./bloodshed";
import type { GoreLevel } from "./gore";
import type { HitBox } from "./rays";
import { createCombat } from "./session";

const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
const world = (level: GoreLevel, boxes: HitBox[] = []) => {
  const meshes: THREE.InstancedMesh[] = [], actor: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.05, speed: 0, seed: 3, health: 100 };
  const actors = [actor], blood = createBloodshed({ add: (m) => meshes.push(m as THREE.InstancedMesh), ground: () => 0, boxes: () => boxes, level: () => level });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.updateMatrixWorld();
  const combat = createCombat({
    scene: new THREE.Scene(), camera, actors, graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined, wounds: blood.wounds,
    controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {},
  });
  const drawn = () => meshes.reduce((n, m) => n + m.count, 0);
  const run = (seconds: number) => { for (let k = 0; k < seconds * 60; k++) blood.update(1 / 60, { x: 0, z: 0 }, actors, undefined); };
  return { actor, blood, combat, drawn, meshes, run };
};

test("a shotgun close to kills them and takes something off; the blood's drawn", () => {
  const { actor, combat, drawn, run } = world("full");
  combat.give("shotgun");
  combat.equip("shotgun");
  for (let k = 0; k < 6 && !actor.down; k++) combat.attack(10 + k * 2);
  expect(actor.down).toBeDefined();
  run(0.2);
  expect(drawn()).toBeGreaterThan(5);
});

test("a blast on top of someone leaves pieces, and whoever's dead already is blown up too", () => {
  const { actor, combat } = world("full");
  damage(actor, 200, { x: 1, z: 0 }, graph);
  expect(actor.down!.rag!.off).toBeUndefined();
  combat.blast({ x: 0.5, y: 0, z: -5 }, 13, 400, 1);
  expect(actor.down!.rag!.off![TORSO]).toBe(GONE);
});

test("off, there's none of it, and nobody comes apart; low, a little and nobody comes apart", () => {
  for (const [level, some] of [["off", 0], ["low", 1]] as const) {
    const { actor, combat, drawn, run } = world(level);
    combat.blast({ x: 0.5, y: 0, z: -5 }, 13, 400, 1);
    expect(actor.down).toBeDefined();
    expect(actor.down!.rag!.off).toBeUndefined();
    run(0.1);
    expect(drawn() > 0).toBe(some > 0);
  }
});

test("entrails ride off on your own car, with you in it", () => {
  const car = { x: 0, y: 0, z: -5, heading: 0 }, mesh = new THREE.Object3D();
  const box: HitBox = { ...car, length: 4.3, width: 1.8, height: 1.5, mesh };
  const { blood, meshes, run } = world("extreme", [box]);
  blood.wounds.blown({ health: 0, down: { x: 0, z: -5, heading: 0, elapsed: 0, lasts: Infinity, rag: newRagdoll(0, 1.4, -5, { x: 0, y: 1, z: 0 }, 5) } } as never, { x: 0, z: -5, heading: 0 }, { x: 0, y: 0, z: -4 }, 400);
  run(4);
  const high = () => {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), all: THREE.Vector3[] = [];
    for (const mesh of meshes) for (let k = 0; k < mesh.count; k++) if ((mesh.getMatrixAt(k, m), p.setFromMatrixPosition(m).y > 0.7)) all.push(p.clone());
    return all;
  };
  const on = high().length;
  expect(on).toBeGreaterThan(0);
  for (let v = 0; v < 8; v += 0.08) (box.z -= v / 60), run(1 / 60);
  expect(high().length).toBe(on);
  expect(high().every((p) => Math.abs(p.z - box.z) < 2.5)).toBe(true);
});
