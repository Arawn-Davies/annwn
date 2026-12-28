import { expect, test } from "vitest";
import { buildObstacleIndex } from "../world/obstacles";
import { firstHit, lineOfSight, solidAhead } from "./rays";

const flat = () => 0;
const nobody: { x: number; z: number; y: number }[] = [];

test("a shot hits the first person along its line", () => {
  const people = [
    { x: 0, z: -20, y: 0 },
    { x: 0, z: -10, y: 0 },
    { x: 5, z: -5, y: 0 },
  ];
  const hit = firstHit({ x: 0, y: 0.8, z: 0 }, { x: 0, y: 0, z: -1 }, 50, people, flat, undefined);
  expect(hit).toEqual({ kind: "person", index: 1, distance: expect.closeTo(9.65, 1) }); // (10 m off, less a life-size body's 0.35 m)
});

test("a shot over someone's head misses them", () => {
  const up = { x: 0, y: 0.5, z: -1 };
  const len = Math.hypot(up.y, up.z);
  const hit = firstHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: up.y / len, z: up.z / len }, 50, [{ x: 0, z: -10, y: 0 }], flat, undefined);
  expect(hit.kind).toBe("nothing");
});

test("a wall between stops the shot", () => {
  const walls = buildObstacleIndex([[-5, -6, 5, -6, 5, -5, -5, -5]], 256);
  const hit = firstHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 50, [{ x: 0, z: -10, y: 0 }], flat, walls);
  expect(hit.kind).toBe("wall");
  expect(hit.distance).toBeCloseTo(5);
});

test("a shot goes over a roof it's higher than, and a fence; not through a wall it's lower than", () => {
  const house = [-5, -6, 5, -6, 5, -5, -5, -5], fence = [-5, -3, 5, -3, 5, -2.9, -5, -2.9];
  const walls = buildObstacleIndex([house, fence], 256), spans = new Map([[house, { bottom: 0, top: 6 }]]);
  const at = (up: number) => {
    const len = Math.hypot(up, 1);
    return firstHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: up / len, z: -1 / len }, 50, nobody, flat, walls, spans);
  };
  expect(at(1.2).kind).toBe("nothing"); // (over the fence at 3 m, over the house at 5)
  expect(at(0.7)).toMatchObject({ kind: "wall", distance: expect.closeTo(5 * Math.hypot(0.7, 1), 1) }); // (over the fence, into the house)
  expect(at(0)).toMatchObject({ kind: "wall", distance: expect.closeTo(2.9, 1) });
});

test("rising ground stops the shot", () => {
  const hill = (_x: number, z: number) => (z < -8 ? 5 : 0);
  const hit = firstHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 50, [{ x: 0, z: -10, y: 5 }], hill, undefined);
  expect(hit.kind).toBe("ground");
});

test("nothing in range is a miss", () =>
  expect(firstHit({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 30, nobody, flat, undefined).kind).toBe("nothing"));

test("line of sight is blocked by buildings and not by open ground", () => {
  const walls = buildObstacleIndex([[-5, -6, 5, -6, 5, -5, -5, -5]], 256);
  expect(lineOfSight(0, 0, 0, -10, walls)).toBe(false);
  expect(lineOfSight(0, 0, 10, 0, walls)).toBe(true);
  expect(lineOfSight(0, 0, 0, -10, undefined)).toBe(true);
});

test("a sight line looks only in the squares it passes through, and misses nothing for it", () => {
  let s = 9;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const box = (x: number, z: number, w: number, d: number) => [x, z, x + w, z, x + w, z + d, x, z + d];
  // houses, and lampposts and castle cells a metre across
  const solids = Array.from({ length: 700 }, (_, k) => box(rand() * 400 - 200, rand() * 400 - 200, ...((k % 3 ? [0.6, 0.6] : [4 + rand() * 40, 4 + rand() * 9]) as [number, number])));
  const walls = buildObstacleIndex(solids, 32);
  let looked = 0;
  for (const map of [walls.chunks, walls.fine]) {
    const get = map.get.bind(map);
    map.get = (key) => (looked++, get(key));
  }
  const crosses = (x0: number, z0: number, x1: number, z1: number) =>
    solids.some((f) => [0, 2, 4, 6].some((i) => {
      const [ax, az, bx, bz] = [f[i], f[i + 1], f[(i + 2) % 8], f[(i + 3) % 8]];
      const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
      return side(ax, az, bx, bz, x0, z0) * side(ax, az, bx, bz, x1, z1) < 0 && side(x0, z0, x1, z1, ax, az) * side(x0, z0, x1, z1, bx, bz) < 0;
    }));
  let open = 0;
  const lines = 600;
  for (let k = 0; k < lines; k++) {
    const x = rand() * 300 - 150, z = rand() * 300 - 150, a = rand() * 7, d = k % 2 ? 20 : 80, to = [x + Math.cos(a) * d, z + Math.sin(a) * d] as const;
    const clear = lineOfSight(x, z, ...to, walls);
    expect(clear, `${x}, ${z} to ${to}`).toBe(!crosses(x, z, ...to));
    if (clear) open++;
  }
  expect(open).toBeGreaterThan(40);
  expect(looked / lines, "squares looked in for each line").toBeLessThan(80);
});

test("a shot into a building says which way the wall faces, towards you; a fence, no way at all", () => {
  const house = [-5, -6, 5, -6, 5, -5, -5, -5], walls = buildObstacleIndex([house], 256), spans = new Map([[house, { bottom: 0, top: 6 }]]);
  const from = (z: number, dz: number) => firstHit({ x: 0, y: 1.5, z }, { x: 0, y: 0, z: dz }, 50, nobody, flat, walls, spans);
  expect(from(0, -1).facing).toMatchObject({ x: expect.closeTo(0), z: expect.closeTo(1) });
  expect(from(-12, 1).facing).toMatchObject({ x: expect.closeTo(0), z: expect.closeTo(-1) });
  expect(firstHit({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 50, nobody, flat, walls, new Map()).facing).toBeUndefined();
});

test("a shot into the ground lands on it, not under it", () => {
  const l = Math.hypot(1, 3), hit = firstHit({ x: 0, y: 1.6, z: 0 }, { x: 0, y: -1 / l, z: -3 / l }, 50, nobody, flat, undefined);
  expect(hit.kind).toBe("ground");
  expect(1.6 - hit.distance / l).toBeCloseTo(0, 1);
});

test("a shot down onto a roof stops there, facing up, and one over a courtyard goes on into the far wing", () => {
  const house = [-5, -16, 5, -16, 5, -6, -5, -6], walls = buildObstacleIndex([house], 256), spans = new Map([[house, { bottom: 0, top: 6 }]]);
  const l = Math.hypot(1, 1), down = firstHit({ x: 0, y: 16, z: 0 }, { x: 0, y: -1 / l, z: -1 / l }, 90, nobody, flat, walls, spans);
  expect(down.kind).toBe("wall");
  expect(16 - down.distance / l).toBeCloseTo(6, 1);
  expect(down.facing!.y).toBeCloseTo(1);
  // a U, open to +x: over its near wing at (0, -1), down into the gap, and into the wall across it
  const u = [-5, -12, 5, -12, 5, -9, -3, -9, -3, -4, 5, -4, 5, -1, -5, -1], yard = buildObstacleIndex([u], 256);
  const steep = Math.hypot(3, 8), on = firstHit({ x: 0, y: 8, z: -1 }, { x: 0, y: -3 / steep, z: -8 / steep }, 60, nobody, flat, yard, new Map([[u, { bottom: 0, top: 6 }]]));
  expect(on.facing!.z).toBeCloseTo(1);
  expect(-1 - (on.distance * 8) / steep).toBeCloseTo(-9, 1);
});

test("a vehicle stops a bullet, who's behind it safe: by its box, or its own shape", () => {
  const box = { x: 0, y: 0, z: -8, heading: Math.PI / 2, length: 4, width: 2, height: 1.5 };
  const shoot = (y: number, vehicles = [box]) => firstHit({ x: 0, y, z: 0 }, { x: 0, y: 0, z: -1 }, 50, [{ x: 0, z: -12, y: 0 }], flat, undefined, undefined, vehicles);
  expect(shoot(1)).toMatchObject({ kind: "vehicle", index: 0, distance: expect.closeTo(7), facing: { z: expect.closeTo(1) } });
  expect(shoot(1.7).kind).toBe("person");
  expect(shoot(1, [{ ...box, z: -20 }]).kind).toBe("person");
});

test("in an underpass a shot goes by its floor, not what's on top; under the fences and buildings there; and stops at its ceiling", () => {
  // the ground at 6 m, but for whoever's under 4.7 m between z 0 and -100 it's 0
  const ground = (_x: number, z: number, y?: number) => (y !== undefined && y < 4.7 && z <= 0 && z >= -100 ? 0 : 6);
  const house = [-5, -20, 5, -20, 5, -30, -5, -30], fence = [-5, -40, 5, -40], both = buildObstacleIndex([house, fence], 32), tops = new Map([[house, { bottom: 6, top: 14 }]]);
  const level = { x: 0, y: 0, z: -1 }, eye = { x: 0, y: 1.5, z: -1 };
  expect(firstHit(eye, level, 60, [], ground, both, tops)).toEqual({ kind: "nothing", distance: 60 });
  expect(firstHit(eye, level, 60, [{ x: 0, z: -50, y: 0 }], ground, both, tops).kind).toBe("person");
  expect(solidAhead(eye, level, 60, { index: both, spans: tops }, ground)).toBeUndefined();
  const up = { x: 0, y: Math.SQRT1_2, z: -Math.SQRT1_2 }, met = firstHit(eye, up, 60, [], ground, both, tops);
  expect(met.kind).toBe("ground");
  expect(eye.y + up.y * met.distance).toBeCloseTo(4.7, 1);
  expect(eye.y + up.y * solidAhead(eye, up, 60, undefined, ground)!).toBeCloseTo(4.7, 1);
  // and up on top, the fence still stops one
  expect(firstHit({ x: 0, y: 7.5, z: -33 }, level, 60, [], ground, both, tops)).toMatchObject({ kind: "wall", distance: 7 });
});
