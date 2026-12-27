import { expect, test } from "vitest";
import * as THREE from "three";
import { finish } from "../shared/slices";
import { buildRoadIndex } from "./roadIndex";
import { type Road, ROAD_LIFT, buildRoadGeometry } from "./roads";
import { buildStreets, streetGround } from "./streets";
import { onPavementJob, surfaceLift } from "./underfoot";

const street: Road = { id: "a", kind: "residential", width: 5, points: [0, 0, 60, 0] };
const fitted: Road = { id: "b", kind: "tertiary", width: 6, points: [0, 100, 30, 100, 60, 112], edges: [2, 3, 2.2, 2.6, 3, 2] };
const joins: Road = { id: "c", kind: "residential", width: 5, points: [30, 0, 30, 40] };
const path: Road = { id: "d", kind: "footway", width: 2, points: [80, -20, 80, 20] };
const roads = [street, fitted, joins, path];
const house = (x: number, z: number) => ({ kind: "house", points: [x, z, x + 6, z, x + 6, z + 6, x, z + 6] });
const houses = [5, 15, 40, 50].flatMap((x) => [house(x, 3.7), house(x, -14), house(x, 88), house(x, 120)]);
const inside = (x: number, z: number) => houses.some(({ points: p }) => x > p[0] && x < p[2] && z > p[1] && z < p[5]);

test("feet are put on the road, the pavement or the footpath as it's drawn, never down in it", () => {
  const index = buildRoadIndex(roads, 256), paved = finish(onPavementJob(roads, houses, inside));
  const flat = () => 0, drawn = new THREE.Group();
  const streets = buildStreets(roads.map((road, n) => ({ road, n })), streetGround(roads, houses, inside, []), flat);
  for (const g of [buildRoadGeometry(roads, flat, ROAD_LIFT), streets]) drawn.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const down = new THREE.Raycaster(), seen = { road: 0, pavement: 0, path: 0, ground: 0 };
  let sunk = 0, over = 0;
  for (let x = -3.03; x < 84; x += 0.67) for (let z = -21.03; z < 120; z += 0.43) {
    down.set(new THREE.Vector3(x, 9, z), new THREE.Vector3(0, -1, 0));
    const hit = down.intersectObject(drawn)[0], top = hit ? hit.point.y : 0, stood = surfaceLift(x, z, index, paved, flat);
    if (stood < top - 0.03) sunk++;
    if (stood > top + 0.03) over++;
    seen[top > 0.2 ? "pavement" : top > 0.14 ? "road" : top > 0.1 ? "path" : "ground"]++;
  }
  for (const n of Object.values(seen)) expect(n).toBeGreaterThan(50);
  const all = seen.road + seen.pavement + seen.path;
  expect(sunk / all, `${sunk} of ${all} places down in what's drawn`).toBeLessThan(0.01);
  expect(over / all, `${over} of ${all} places up in the air`).toBeLessThan(0.06); // (a road's ends are counted round, not square)
});

test("on a hillside too: a street's drawn straight across from edge to edge, whatever the ground does between", () => {
  const index = buildRoadIndex(roads, 256), paved = finish(onPavementJob(roads, houses, inside));
  const hill = (x: number, z: number) => 6 * Math.sin(x / 9) + 4 * Math.cos(z / 7) + z * 0.12;
  const drawn = new THREE.Group(), streets = buildStreets(roads.map((road, n) => ({ road, n })), streetGround(roads, houses, inside, []), hill);
  for (const g of [buildRoadGeometry(roads, hill, ROAD_LIFT), streets]) drawn.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const down = new THREE.Raycaster();
  let sunk = 0, over = 0, all = 0, worst = 0;
  for (let x = -3.03; x < 84; x += 0.67) for (let z = -21.03; z < 120; z += 0.43) {
    down.set(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0));
    const hit = down.intersectObject(drawn)[0], ground = hill(x, z), stood = ground + surfaceLift(x, z, index, paved, hill), top = Math.max(ground, hit ? hit.point.y : -Infinity);
    if (!hit && stood === ground) continue;
    all++;
    if (stood < top - 0.04) sunk++, (worst = Math.max(worst, top - stood));
    if (stood > top + 0.04) over++;
  }
  expect(all).toBeGreaterThan(4000);
  expect(sunk / all, `${sunk} of ${all} places down in what's drawn, by ${worst.toFixed(2)} m at most`).toBeLessThan(0.01);
  expect(over / all, `${over} of ${all} places up in the air`).toBeLessThan(0.01);
});

test("a road fitted wider on one side is stood on out to that edge, and not past the other", () => {
  const lopsided: Road = { id: "e", kind: "pedestrian", width: 4, points: [0, 0, 40, 0], edges: [3.3, 0.2, 3.3, 0.2] };
  const index = buildRoadIndex([lopsided], 256), none = () => false, flat = () => 0;
  expect(surfaceLift(20, -3.1, index, none, flat)).toBeCloseTo(ROAD_LIFT);
  expect(surfaceLift(20, 1.5, index, none, flat)).toBe(0);
});
