import * as THREE from "three";
import { expect, test } from "vitest";
import { together } from "../../server/together";
import { createMounted } from "../combat/mounted";
import { createCombat } from "../combat/session";
import { defaultLook } from "../npc/appearance";
import { type Actor, alarm } from "../npc/behaviour";
import { buildWalkGraph, nearestNode, pedestrianPose, spawnPedestrians, stepPedestrians } from "../npc/pedestrians";
import { createTraffic } from "../npc/trafficSystem";
import { createRoadDamage } from "../player/roadDamage";
import type { Road } from "../world/roads";
import { createOnline } from "./online";
import { streetFrom } from "./sharedStreet";
import { createTogether, footOf } from "./together";

// a town of 11 streets by 11, 60 m apart
const along = (at: (k: number) => [number, number]) => Array.from({ length: 11 }, (_, k) => at(k)).flat();
const roads: Road[] = Array.from({ length: 11 }, (_, i) => [
  { id: `e${i}`, kind: "residential", width: 6, points: along((k) => [k * 60 - 300, i * 60 - 300]) },
  { id: `s${i}`, kind: "residential", width: 6, points: along((k) => [i * 60 - 300, k * 60 - 300]) },
]).flat() as Road[];
const TOWN = 420;

/** Two whole games and their server, in one town (each with its own idea of who's where, at first). */
function two(gwenAt = { x: 20, z: -20 }, policeCars = false) {
  let time = 0, seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const server = together(() => time * 1000);
  const game = (name: string, x: number, z: number, streets: Road[]) => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), said: string[] = [], shots: number[] = [], blood: number[] = [];
    const me = { x, y: 0, z }, graph = buildWalkGraph(streets), actors: Actor[] = spawnPedestrians(graph, TOWN, 2026).map((p) => ({ ...p, health: 100 }));
    actors.push({ ...actors[0], health: undefined as unknown as number }); // (Dewi, as both games make them: nothing hurts them)
    const traffic = createTraffic(streets, () => 0);
    const them = createTogether({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), placeOf: () => ({ x: 0, z: 0 }), floor: () => 0, deed: (d, by) => (d.is === "bullet" && shots.push(time), online.deed(d, by)) });
    const street = { actors, town: TOWN, named: 1, graph, nearest: (px: number, pz: number) => nearestNode(graph, px, pz), corners: new Map(), traffic, hurt: (_a: Actor, _s: unknown, harm: number) => void blood.push(harm) };
    const online: ReturnType<typeof createOnline> = createOnline({
      others: them, sound: () => {}, tell: (l) => void said.push(l), scene,
      game: () => ({ wrecks, combat, mounted, now: time, you: { ...me, open: true }, carTaken() {}, street }),
    });
    const combat = createCombat({
      scene, camera, actors, graph, crowd: { capacity: TOWN + 40, dress() {} }, groundHeight: () => 0, obstacles: () => undefined, roads: () => (policeCars ? { graph: traffic.driveGraph, nearest: traffic.nearest } : undefined),
      controls: { mode: () => "walk", player: () => me, heading: () => 0, car: () => undefined, respawn() {} },
      respawnAt: () => ({ x, z, name: "Harlech" }), message: () => {}, did: them.did, rivals: online.rivals, wasted: () => {},
    });
    const wrecks = createRoadDamage({
      add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 0, clear: (px, pz) => ({ x: px, z: pz }), sound: () => {}, shards: () => {}, explode: () => {}, burn: (at) => ({ ...at }), letOut: () => {}, carMesh: new THREE.Object3D(),
      traffic: () => traffic, units: () => combat.pursuers, shotTheirs: online.shotTheirs(() => "Pistol"), tookTheirs: online.tookTheirs,
    });
    const mounted = createMounted({ add: (o) => scene.add(o), ground: () => 0, solids: () => undefined, cars: () => [], wreckCar: () => {}, parked: () => [], combat, explode: () => {}, sound: () => {}, did: them.did });
    return { name, me, camera, graph, actors, traffic, them, online, combat, wrecks, mounted, said, shots, blood, scale: 1, coming: [] as { at: number; text: string }[], on: true };
  };
  const dai = game("Dai", 0, 0, roads), gwen = game("Gwen", gwenAt.x, gwenAt.z, [...roads].reverse()), both = [dai, gwen];
  const run = (seconds: number, each: () => void = () => {}) => {
    for (const end = time + seconds; time < end; time += 1 / 30) {
      each();
      for (const g of both) {
        g.combat.update(1 / 30, time);
        stepPedestrians(g.actors, g.graph, 1 / 30);
        g.traffic.step({ me: g.me, camera: g.me, minutes: 12 * 60, scale: g.scale, inTheWay: [], dt: 1 / 30, now: time, lampsOn: false, random });
        const text = g.them.next(1 / 30, g.on ? { map: "a", how: "walk", ...footOf(g.me, 0, 0) } : undefined, defaultLook("Female"), () => g.online.telling());
        if (text) g.coming.push({ at: time + 0.04, text: server.hear(g.name, text) ?? "" });
        while (g.coming[0]?.at <= time) g.them.heard(200, g.coming.shift()!.text);
        g.them.step(1 / 30, 0, 0);
        g.online.step(1 / 30);
      }
    }
  };
  const at = (g: typeof dai, i: number) => pedestrianPose(g.actors[i], g.graph);
  /** Those within `r` of (x, z), in `g`. */
  const near = (g: typeof dai, r: number, x = 10, z = -10) => g.actors.flatMap((a, i) => (!a.police && Math.hypot(at(g, i).x - x, at(g, i).z - z) < r ? [i] : []));
  return { dai, gwen, run, at, near, now: () => time };
}
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test("before they meet, each has its own people in its own places; near each other, they're the same people in the same places", () => {
  const { dai, gwen, run, at, near } = two();
  const before = near(dai, 120).filter((i) => apart(at(dai, i), at(gwen, i)) < 3).length;
  expect(before).toBeLessThan(near(dai, 120).length / 2);
  run(8);
  for (const [a, b] of [[dai, gwen], [gwen, dai]] as const) {
    const all = near(a, 120);
    expect(all.length).toBeGreaterThan(10);
    for (const i of all) expect(apart(at(a, i), at(b, i)), `person ${i}`).toBeLessThan(1.6);
  }
  // (each runs some of them, and nobody's run by both)
  for (const i of near(dai, 120)) expect(!!dai.actors[i].theirs).not.toBe(!!gwen.actors[i].theirs);
  // and they walk about in both
  const i = near(dai, 100).find((k) => dai.actors[k].theirs && !dai.actors[k].down)!, was = at(dai, i);
  run(4);
  expect(apart(at(dai, i), was)).toBeGreaterThan(1.5);
});

test("the traffic's the same, going the same way, and taken by one it's gone from both", () => {
  const { dai, gwen, run } = two();
  run(14);
  const by = (g: typeof dai) => new Map(g.traffic.vehicles.map((v, i) => [v.id, { ...g.traffic.poses()[i], v }]));
  const a = by(dai), b = by(gwen), about = [...a].filter(([, p]) => apart(p, dai.me) < 200);
  expect(about.length).toBeGreaterThan(3);
  for (const [id, p] of about) {
    const same = b.get(id);
    expect(same, `car ${id}`).toBeDefined();
    expect(apart(p, same!)).toBeLessThan(9);
    expect(same!.v.colour).toBe(p.v.colour);
  }
  const theirs = dai.traffic.vehicles.findIndex((v, i) => v.theirs && apart(dai.traffic.poses()[i], dai.me) < 200), { id } = dai.traffic.vehicles[theirs];
  dai.traffic.remove(theirs);
  run(1.5);
  expect(by(gwen).has(id)).toBe(false);
  expect(by(dai).has(id)).toBe(false);
  run(4);
  expect(by(dai).has(id)).toBe(false);
});

test("someone shot dead by one player is dead for the other, whoever had them", () => {
  const { dai, gwen, run, at, near, now } = two();
  run(8);
  dai.combat.give("assault_rifle");
  dai.combat.equip("assault_rifle");
  for (const theirs of [true, false]) {
    const i = near(dai, 60).find((k) => !!dai.actors[k].theirs === theirs && !dai.actors[k].down && !dai.actors[k].mood)!;
    for (let k = 0; k < 12 && !dai.actors[i].down; k++) {
      const p = at(dai, i);
      dai.me.x = p.x + 6;
      dai.me.z = p.z;
      dai.camera.position.set(dai.me.x, 1.6, dai.me.z);
      dai.camera.lookAt(p.x, 1.2, p.z);
      dai.camera.updateMatrixWorld();
      dai.combat.attack(now());
      run(0.2);
    }
    expect(dai.actors[i].down, "shot").toBeTruthy();
    expect(dai.actors[i].theirs).toBeUndefined();
    run(3);
    expect(gwen.actors[i].health).toBe(0);
    expect(gwen.actors[i].theirs?.by).toMatch(/^Dai/);
    expect(gwen.actors[i].down!.rag!.settled).toBe(true);
    expect(apart(at(gwen, i), at(dai, i))).toBeLessThan(0.3);
  }
  expect(gwen.blood.length).toBeGreaterThan(0);
  expect(gwen.combat.view().wanted).toBe(0);
});

test("someone set alight by one player burns in the other's game too, and dies there of it no more than here", () => {
  const { dai, gwen, run, at, near, now } = two();
  run(8);
  const i = near(dai, 60).find((k) => !!dai.actors[k].theirs && !dai.actors[k].down && !dai.actors[k].mood)!, p = at(dai, i);
  dai.combat.scorch({ x: p.x, y: 1, z: p.z }, now());
  run(1);
  expect(dai.actors[i].theirs).toBeUndefined();
  expect(gwen.actors[i].alight).toBeTruthy();
  expect(gwen.blood.length).toBe(0); // (burning's no bleeding)
  run(8);
  expect([dai.actors[i].alight, gwen.actors[i].alight]).toEqual([undefined, undefined]);
  expect(dai.actors[i].health).toBeGreaterThan(30);
  expect(Math.abs(gwen.actors[i].health - dai.actors[i].health)).toBeLessThanOrEqual(1);
});

test("whoever one player's frightened runs from them, in the other's game too", () => {
  const { dai, gwen, run, at, near } = two();
  run(8);
  const i = near(dai, 40).find((k) => dai.actors[k].theirs && !dai.actors[k].down)!, was = at(dai, i);
  alarm([dai.actors[i]], dai.graph, was.x, was.z, 5, () => 0.9);
  run(3);
  expect(dai.actors[i].theirs).toBeUndefined();
  expect(apart(at(dai, i), was)).toBeGreaterThan(9);
  expect(apart(at(gwen, i), at(dai, i))).toBeLessThan(3);
});

test("the police after one player are seen by the other, and leave them be; shot at by them, they're after them too", () => {
  const { dai, gwen, run } = two();
  run(6);
  dai.combat.setWanted(3);
  run(8, () => dai.combat.setWanted(3));
  const seen = gwen.actors.filter((a) => a.police);
  expect(dai.actors.filter((a) => a.police).length).toBeGreaterThan(2);
  expect(seen.length).toBe(dai.actors.filter((a) => a.police).length);
  expect(seen.every((a) => a.theirs?.by.startsWith("Dai"))).toBe(true);
  expect(gwen.combat.view().health).toBe(100);
  expect(gwen.shots.length).toBeGreaterThan(0); // (seen shooting)
  const [officer] = seen, { id } = officer;
  officer.health -= 30;
  gwen.combat.setWanted(3);
  run(1.5);
  expect(officer.theirs).toBeUndefined();
  expect(dai.actors.find((a) => a.id === id)!.theirs?.by).toMatch(/^Gwen/);
  expect(dai.actors.find((a) => a.id === id)!.health).toBe(officer.health);
});

test("the police cars and the helicopter after one player are in the other's game, their lights going; they can take one, and shoot one down", () => {
  const { dai, gwen, run } = two(undefined, true), cars = () => gwen.wrecks.loose.list().filter((l) => l.theirs && l.theirs.id > 1_000_000);
  run(6);
  // (what's another's is shown a third of a second late, so it moves smoothly: at 20 m/s, over 6 m behind)
  let been: { x: number; z: number }[][] = [];
  run(30, () => {
    dai.combat.setWanted(4);
    been = [...been.slice(-15), dai.combat.pursuers.list().map(({ x, z }) => ({ x, z }))];
  });
  const after = dai.combat.pursuers.list();
  expect(after.length).toBeGreaterThan(0);
  expect(cars().map((l) => l.kind).sort()).toEqual(after.map((u) => u.kind).sort());
  for (const l of cars()) expect(Math.min(...[...been.flat(), ...after].map((u) => apart(u, l)))).toBeLessThan(1);
  // the helicopter, where it is for them
  const up = dai.combat.aircraft(), seen = gwen.online.street.aircraft();
  expect(up.map((a) => a.kind)).toContain("helicopter");
  expect(seen.map((a) => a.kind).sort()).toEqual(up.map((a) => a.kind).sort());
  expect(seen[0].y).toBeGreaterThan(5);
  const box = gwen.online.boxes(() => "Pistol")[0];
  for (let k = 0; k < 40 && dai.combat.aircraft().some((a) => a.kind === "helicopter"); k++) box.shot!({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 60), run(0.2);
  run(1);
  expect(gwen.online.street.aircraft().some((a) => a.kind === "helicopter")).toBe(false);
  // one of the cars taken: whoever was in it is out on the road, in both
  const l = cars()[0], at = [...dai.combat.pursuers.list()].sort((a, b) => apart(a, l) - apart(b, l))[0], officers = dai.actors.filter((a) => a.police).length;
  gwen.wrecks.take(l);
  run(0.5, () => dai.combat.setWanted(4));
  expect(dai.combat.pursuers.list()).not.toContain(at);
  expect(cars()).not.toContain(l);
  if (at.crew) expect(dai.actors.filter((a) => a.police).length).toBeGreaterThan(officers);
  expect(gwen.combat.view().health).toBe(100);
});

test("when one goes, the other keeps whoever's there: nobody vanishes, and they walk on", () => {
  const { dai, gwen, run, at, near } = two();
  run(8);
  const were = near(gwen, 90).filter((i) => gwen.actors[i].theirs && !gwen.actors[i].down).map((i) => ({ i, p: at(gwen, i) }));
  expect(were.length).toBeGreaterThan(3);
  dai.on = false;
  run(1.5);
  expect(gwen.actors.some((a) => a.theirs)).toBe(false);
  expect(gwen.traffic.vehicles.some((v) => v.theirs)).toBe(false);
  for (const { i, p } of were) expect(apart(at(gwen, i), p)).toBeLessThan(6);
  run(8);
  expect(were.filter(({ i, p }) => apart(at(gwen, i), p) > 4).length).toBeGreaterThan(were.length / 2);
});

test("far from each other, each game keeps its own people", () => {
  const { dai, gwen, run } = two({ x: 4000, z: 0 });
  run(8);
  expect(dai.actors.some((a) => a.theirs) || gwen.actors.some((a) => a.theirs)).toBe(false);
  expect(dai.online.street.tell()).toBeUndefined();
});

test("nothing's taken on trust: what isn't a street isn't one", () => {
  expect(streetFrom(undefined)).toBeUndefined();
  expect(streetFrom({ o: [0, "x"] })).toBeUndefined();
  expect(streetFrom({ o: [0, 0], p: [1, 2, 3], c: ["a"], g: [1.5], d: Array(6 * 500).fill(1) })).toEqual({ o: [0, 0], p: [], d: [], c: [], g: [], a: [] });
  expect(streetFrom({ o: [1, 2], p: [1, 0, 5, 5, 0, 100, 0] })!.p).toHaveLength(7);
});
