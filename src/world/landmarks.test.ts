import { expect, test } from "vitest";
import * as THREE from "three";
import { landmarkBlocks } from "./landmarks";
import { buildClockTower } from "./clockTower";
import { buildObstacleIndex, buildTopIndex, insideAny, topUnder } from "./obstacles";

test("the Clock Tower's steps are solid as they're drawn: nowhere round it are you down in them", () => {
  for (const heading of [0, 0.5]) {
    const at = { model: "clockTower" as const, x: 40, z: -30, heading }, base = 7;
    const blocks = landmarkBlocks(at, base), feet = blocks.map((b) => b.points);
    const all = buildObstacleIndex(feet, 32), tops = buildTopIndex(feet, blocks.map((b) => b.top), 32);
    const tower = buildClockTower();
    tower.position.set(at.x, base, at.z);
    tower.rotation.y = heading;
    tower.updateMatrixWorld(true);
    const down = new THREE.Raycaster();
    let step = 0, wall = 0;
    for (let x = 36.03; x < 44; x += 0.17) for (let z = -33.97; z < -26; z += 0.17) {
      down.set(new THREE.Vector3(x, base + 0.95, z), new THREE.Vector3(0, -1, 0)); // (from under the second step's top)
      const drawn = down.intersectObject(tower)[0]?.point.y ?? base;
      const stood = Math.max(base, topUnder(x, z, base, tops)), walled = insideAny(x, z, all, (f) => blocks[feet.indexOf(f)].top > stood + 0.5);
      if (walled) wall++;
      else expect(stood, `${x.toFixed(2)}, ${z.toFixed(2)}`).toBeCloseTo(drawn, 5);
      if (!walled && stood > base) step++;
    }
    expect(step).toBeGreaterThan(50);
    expect(wall).toBeGreaterThan(500);
  }
});
