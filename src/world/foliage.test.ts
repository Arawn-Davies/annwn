import { expect, test } from "vitest";
import { BARK, CARD, CORE, LEAF_ATLAS, PLANTS, leafAtlas, plantAt, plantShape } from "./foliage";

test("the sprays: each fills a good part of its quarter, with a clear edge all round it", () => {
  const px = leafAtlas(), half = LEAF_ATLAS / 2;
  for (let tile = 0; tile < 4; tile++) {
    let covered = 0, edge = 0;
    for (let y = 0; y < half; y++)
      for (let x = 0; x < half; x++) {
        const a = px[((Math.floor(tile / 2) * half + y) * LEAF_ATLAS + (tile % 2) * half + x) * 4 + 3];
        if (a) covered++;
        if (a && (x === 0 || y === 0 || x === half - 1 || y === half - 1)) edge++;
      }
    expect(covered / (half * half)).toBeGreaterThan(0.25);
    expect(covered / (half * half)).toBeLessThan(0.85);
    expect(edge).toBe(0);
  }
});

test("every plant stands on the ground, about one unit tall, in every strength, and gets simpler further off", () => {
  for (const plant of PLANTS) {
    let before = Infinity;
    for (let strength = 0; strength < 4; strength++) {
      const s = plantShape(plant, strength), y = s.position.filter((_, i) => i % 3 === 1);
      expect(Math.min(...y)).toBeGreaterThan(-0.25);
      expect(Math.max(...y)).toBeGreaterThan(0.8);
      expect(Math.max(...y)).toBeLessThan(1.25);
      expect(s.position.every(Number.isFinite) && s.normal.every(Number.isFinite)).toBe(true);
      expect(Math.max(...s.index)).toBeLessThan(s.code.length);
      expect(s.normal.length).toBe(s.position.length);
      expect(s.index.length / 3).toBeLessThanOrEqual(before);
      before = s.index.length / 3;
    }
    expect(plantShape(plant, 0).index.length / 3).toBeLessThan(420); // (thousands of them stand in a wood)
    expect(before).toBeLessThanOrEqual(24);
    expect(plantShape(plant, 0).code).toContain(CARD);
    expect(plantShape(plant, 3).code.every((c) => c <= CORE && c > BARK)).toBe(true);
  }
});

test("a leafy card keeps to its own quarter of the picture", () => {
  for (const plant of PLANTS) {
    const s = plantShape(plant, 0);
    for (let i = 0; i < s.code.length; i += 1) {
      if (s.code[i] !== CARD) continue;
      const [u, v] = [s.colour[i * 3], s.colour[i * 3 + 1]];
      expect(u >= 0 && u <= 1 && v >= 0 && v <= 1).toBe(true);
    }
  }
});

test("firs keep together, and the other trees aren't all alike", () => {
  const kinds = new Map<string, number>();
  for (let x = 0; x < 2000; x += 9) for (let z = 0; z < 2000; z += 9) kinds.set(plantAt(x, z, 12), (kinds.get(plantAt(x, z, 12)) ?? 0) + 1);
  const total = [...kinds.values()].reduce((a, b) => a + b);
  expect(kinds.get("conifer")! / total).toBeGreaterThan(0.05);
  expect(kinds.get("conifer")! / total).toBeLessThan(0.4);
  expect(kinds.get("spreading")! / total).toBeGreaterThan(0.2);
  expect(plantAt(10, 10, 3)).not.toBe("conifer");
});
