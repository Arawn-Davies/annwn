import * as THREE from "three";
import { expect, test } from "vitest";
import { AIRCRAFT } from "../air/types";
import { buildObstacleIndex } from "../world/obstacles";
import { clearAbove } from "./rays";
import { dispatch, response } from "./response";


test("the police's helicopter comes at three stars, the armed forces' aircraft at five, each a kind you can fly", () => {
  expect(dispatch(2, false)).toEqual([]);
  expect(dispatch(3, false)).toEqual(["helicopter"]);
  for (const aloft of [false, true]) {
    for (const stars of [3, 4]) expect(new Set(dispatch(stars, aloft))).toEqual(new Set(["helicopter"]));
    expect(dispatch(5, aloft).length).toBe(3);
    for (const kind of dispatch(5, aloft)) expect(AIRCRAFT[kind]).toBeDefined();
  }
  expect(new Set([...dispatch(5, false), ...dispatch(5, true)])).toEqual(new Set(["helicopter", "fighter", "jumpjet"]));
});

/** Every aircraft that shoots at you in `secs` seconds, at `level`, by where the shots come from. */
const shooters = (level: number, aloft: boolean, secs = 60) => {
  const scene = new THREE.Scene(), units = response(scene, () => 0), target = { x: 0, y: aloft ? 300 : 0, z: 0 };
  const shot = new Set<string>();
  for (let i = 0; i < secs * 30; i++)
    units.update(level, target, aloft, false, i / 30, 1 / 30, () => true, (from) => {
      const by = scene.children.findIndex((o) => o.visible && o.position.distanceTo(new THREE.Vector3(from.x, from.y, from.z)) < 1);
      shot.add(String(by));
    });
  return { shot, scene, units, target };
};

test("every aircraft sent shoots at you, on the ground and in the air, from three stars", () => {
  for (const aloft of [false, true]) for (const stars of [3, 4, 5]) expect(shooters(stars, aloft).shot.size, `${stars} stars, ${aloft ? "in the air" : "on the ground"}`).toBe(dispatch(stars, aloft).length);
});

test("they stand down when you're no longer wanted", () => {
  const { scene, units, target } = shooters(5, false, 5);
  expect(units.markers()[0].shape).toBe("search");
  units.update(0, target, false, false, 6, 1 / 30, () => true, () => {});
  expect(scene.children.some((o) => o.visible)).toBe(false);
  expect(units.markers()).toEqual([]);
});

test("search stays at last sighting while hidden", () => {
  const r = response(new THREE.Scene(), () => 0);
  for (const x of [1, 10]) r.update(2, { x, y: 0, z: 2 }, false, x === 1, 1, 0.01, () => false, () => {});
  expect(r.markers()[0]).toMatchObject({ x: 1, z: 2, shape: "search" });
});

test("from the air they see over a house, not through a tall one or a hill", () => {
  const house = [-5, -30, 5, -30, 5, -20, -5, -20], walls = buildObstacleIndex([house], 32);
  const up = { x: 0, y: 42, z: -60 }, you = { x: 0, y: 1, z: 0 }, flat = () => 0;
  expect(clearAbove(up, you, walls, new Map([[house, { bottom: -Infinity, top: 8 }]]), flat)).toBe(true);
  expect(clearAbove(up, you, walls, new Map([[house, { bottom: -Infinity, top: 40 }]]), flat)).toBe(false);
  expect(clearAbove(up, you, undefined, undefined, (_x, z) => (z < -10 && z > -35 ? 30 : 0))).toBe(false);
});
