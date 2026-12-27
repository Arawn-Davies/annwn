import { expect, test } from "vitest";
import * as THREE from "three";
import { type Road, ROAD_LIFT, buildRoadGeometry } from "./roads";
import { buildStreets, streetGround } from "./streets";
import { drawnTop, liftOnto } from "./underfoot";

const street: Road = { id: "a", kind: "residential", width: 5, points: [0, 0, 60, 0] };
const fitted: Road = { id: "b", kind: "tertiary", width: 6, points: [0, 100, 30, 100, 60, 112], edges: [2, 3, 2.2, 2.6, 3, 2] };
const joins: Road = { id: "c", kind: "residential", width: 5, points: [30, 0, 30, 40] };
const path: Road = { id: "d", kind: "footway", width: 2, points: [80, -20, 80, 20] };
const roads = [street, fitted, joins, path];
const house = (x: number, z: number) => ({ kind: "house", points: [x, z, x + 6, z, x + 6, z + 6, x, z + 6] });
const houses = [5, 15, 40, 50].flatMap((x) => [house(x, 3.7), house(x, -14), house(x, 88), house(x, 120)]);
const inside = (x: number, z: number) => houses.some(({ points: p }) => x > p[0] && x < p[2] && z > p[1] && z < p[5]);
const flat = () => 0, hill = (x: number, z: number) => 6 * Math.sin(x / 9) + 4 * Math.cos(z / 7) + z * 0.12;

/** The roads and streets as they're drawn on a ground: moved into place, as a tile's are. */
const draw = (ground: (x: number, z: number) => number) =>
  [buildRoadGeometry(roads, ground, ROAD_LIFT), buildStreets(roads.map((road, n) => ({ road, n })), streetGround(roads, houses, inside, []), ground)].map((g) => {
    const mesh = new THREE.Mesh(g.translate(-40, 0, -25), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.set(40, 0, 25);
    mesh.updateMatrixWorld();
    return mesh;
  });

test.each([["flat", flat], ["hilly", hill]])("your feet are on top of whatever's drawn, on %s ground: road, pavement, footpath or grass", (_, ground) => {
  const drawn = draw(ground), top = drawnTop(() => drawn), down = new THREE.Raycaster();
  let on = 0, off = 0;
  for (let x = -3.03; x < 84; x += 0.67) for (let z = -21.03; z < 120; z += 0.43) {
    down.set(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0));
    const hit = down.intersectObjects(drawn)[0]?.point.y ?? -Infinity, floor = ground(x, z), stood = floor + liftOnto(top, x, z, floor);
    if (hit > floor) on++;
    else off++;
    expect(stood, `${x.toFixed(2)}, ${z.toFixed(2)}`).toBeCloseTo(Math.max(floor, hit), 3);
  }
  expect(on).toBeGreaterThan(3000);
  expect(off).toBeGreaterThan(3000);
});

test("they're on a road the moment it's drawn, and on the ground when it's gone", () => {
  const drawn: THREE.Mesh[] = [], top = drawnTop(() => drawn);
  expect(liftOnto(top, 20, 0, 0)).toBe(0);
  drawn.push(...draw(flat));
  expect(liftOnto(top, 20, 0, 0)).toBeCloseTo(ROAD_LIFT);
  drawn.length = 0;
  expect(liftOnto(top, 20, 0, 0)).toBe(0);
  expect(liftOnto(undefined, 20, 0, 0)).toBe(0);
});

test("under a bridge you stay in the lane, and on it you're on its road", () => {
  const drawn = [...draw(flat), ...draw(() => 5)], top = drawnTop(() => drawn);
  expect(liftOnto(top, 20, 0, 0)).toBeCloseTo(ROAD_LIFT);
  expect(liftOnto(top, 20, 0, 5)).toBeCloseTo(ROAD_LIFT);
});
