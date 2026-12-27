import type { InstancedMesh } from "three";
import { expect, it } from "vitest";
import { fragments } from "./fragments";

it.each([true, false])("bounds debris, and clears it away (lightweight %s)", lightweight => {
  let mesh!: InstancedMesh;
  const fx = fragments(o => mesh = o as InstancedMesh, () => 0, lightweight);
  fx.burst("wood", 0, 1, 0);
  fx.update(1);
  expect(mesh.count).toBe(lightweight ? 5 : 10);
  for (let i = 0; i < 50; i++) fx.burst("glass", 0, 1, 0);
  fx.update(0.01);
  expect(mesh.count).toBe(lightweight ? 24 : 96);
  fx.update(5);
  expect(mesh.count).toBe(0);
});
