import * as THREE from "three";
import { expect, test } from "vitest";
import { createFlameJet } from "./flameJet";

const NORTH = new THREE.Vector3(0, 0, -1);
/** A stream sent north from (0, 1.4, 0) for `seconds`, a lick of it every 0.07 s, at 60 frames a second. */
function held(seconds: number, o: { wall?: number; run?: number } = {}) {
  let mesh: THREE.InstancedMesh | undefined, now = 0, due = 0, id = 0;
  const jet = createFlameJet((m) => void (mesh = m));
  const about: { id: number; z: number }[] = [];
  const wait = (time: number, on: boolean) => {
    for (const end = now + time - 1e-9; now < end; now += 1 / 60) {
      if (on && now >= due) jet.sent({ id: ++id, by: "me", from: new THREE.Vector3((o.run ?? 0) * now, 1.4, 0), dir: NORTH, speed: 20, now }), about.push({ id, z: 0 }), (due += 0.07);
      for (const r of about) if (o.wall && (r.z += 20 / 60) >= o.wall) jet.met(r.id, o.wall), (r.z = -Infinity);
      jet.step(now);
    }
  };
  wait(seconds, true);
  const m = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  /** What's drawn: how far off each is, and how wide and long. */
  const drawn = () => Array.from({ length: mesh?.count ?? 0 }, (_, k) => {
    mesh!.getMatrixAt(k, m);
    m.decompose(at, turn, size);
    return { x: at.x, y: at.y, far: -at.z, wide: size.x, long: size.z, age: mesh!.instanceColor!.getX(k) };
  }).sort((a, b) => a.far - b.far);
  return { drawn, wait, jet };
}

test("held down it's one unbroken stream, from the nozzle to as far as it reaches", () => {
  const all = held(1.5).drawn();
  expect(all[0].far).toBeLessThan(0.6);
  expect(all[all.length - 1].far).toBeGreaterThan(11);
  for (let k = 1; k < all.length; k++) expect(all[k].far - all[k - 1].far, `at ${all[k].far}`).toBeLessThan(all[k - 1].long + all[k].long);
  // (and none of it behind whoever's holding it)
  for (const p of all) expect(p.far - p.long).toBeGreaterThan(-0.1);
});

test("it never comes away from the nozzle, between one flame sent and the next", () => {
  const { drawn, wait } = held(1);
  for (let k = 0; k < 12; k++) wait(1 / 60, true), expect(drawn()[0].far - drawn()[0].long, `frame ${k}`).toBeLessThan(0.12);
});

test("it's thin and hot at the nozzle, and billows out as it burns away", () => {
  const all = held(1.5).drawn(), near = all.filter((p) => p.far < 1.5), end = all.filter((p) => p.far > 10);
  expect(Math.max(...near.map((p) => p.wide))).toBeLessThan(0.12);
  expect(Math.min(...end.map((p) => p.wide))).toBeGreaterThan(0.5); // (0.57 and up: each lick of it has its own width)
  expect(Math.max(...near.map((p) => p.age))).toBeLessThan(0.15);
  expect(Math.min(...end.map((p) => p.age))).toBeGreaterThan(0.45);
});

test("a wall stops it, and it spreads out there", () => {
  const all = held(1.5, { wall: 5 }).drawn(), there = all.filter((p) => p.far > 4.2);
  // (a little of it's drawn past, before it's known to have met anything: behind the wall, unseen)
  expect(Math.max(...all.map((p) => p.far))).toBeLessThan(5 + 20 * 0.1);
  expect(there.length).toBeGreaterThan(8);
  expect(Math.max(...there.map((p) => Math.hypot(p.x, p.y - 1.4)))).toBeGreaterThan(0.5);
});

test("let go, the last of it flies on and burns out", () => {
  const { drawn, wait } = held(1);
  wait(0.3, false);
  expect(drawn()[0].far).toBeGreaterThan(3);
  wait(1.2, false);
  expect(drawn()).toHaveLength(0);
});

test("swept or carried along it's drawn from wherever the nozzle was", () => {
  const all = held(1, { run: 6 }).drawn();
  for (const p of all.filter((q) => q.far < 8)) expect(Math.abs(p.x - 6 * (1 - p.far / 20)), `at ${p.far}`).toBeLessThan(0.75);
});

test("it's told where each stream's coming from, for the roar of it, and that it's stopped", () => {
  const h = held(1, { run: 3 });
  const [at] = h.jet.nozzles();
  expect(at.x).toBeGreaterThan(2.5);
  expect(at.y).toBeCloseTo(1.4, 5);
  h.wait(0.3, false);
  expect(h.jet.nozzles()).toEqual([]);
});
