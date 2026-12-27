import * as THREE from "three";
import { expect, test } from "vitest";
import { BLAST_LIFE, createExplosions } from "./explosions";

const shown = (scene: THREE.Scene) => scene.children.filter((o) => o.visible && (o as THREE.InstancedMesh).count !== 0).map((o) => o.name).sort();

test("a blast rises, cools and is gone, and its smoke after it; a fire burns until it's out", () => {
  const scene = new THREE.Scene();
  const fx = createExplosions((o) => scene.add(o), (o) => scene.remove(o), 12);
  fx.explode(0, 0, 0, 0);
  const blast = fx.blasts[0].mesh, flash = blast.material as THREE.MeshBasicMaterial, green = flash.color.g;
  const fires = [{ x: 0, y: 0, z: 0, until: 3 }];
  fx.step(0.1, 0.1, fires);
  expect(blast.position.y).toBeGreaterThan(1);
  expect(flash.color.g).toBeLessThan(green);
  expect(shown(scene)).toEqual(["blast", "flames", "smoke"]);
  fx.step(0.1, BLAST_LIFE + 0.1, fires);
  expect(shown(scene)).toEqual(["flames", "smoke"]);
  for (let t = 2; t < 20; t += 0.1) fx.step(0.1, t, fires);
  expect(fires).toHaveLength(0);
  expect(shown(scene)).toEqual([]);
});

test("there's never more smoke about than there's room for", () => {
  const scene = new THREE.Scene();
  const fx = createExplosions((o) => scene.add(o), (o) => scene.remove(o), 12);
  for (let k = 0; k < 40; k++) fx.dust({ x: k, y: 0, z: 0 }, 2, 5);
  fx.step(0.1, 0.1, []);
  expect((scene.getObjectByName("smoke") as THREE.InstancedMesh).count).toBe(12);
});
