import * as THREE from "three";
import { expect, test } from "vitest";
import { moorings } from "./moorings";
import { createBoats } from "./boatSystem";

const everywhereWet = () => 0.4;

test("the boats are at their moorings, drawn there", () => {
  const scene = new THREE.Group();
  const boats = createBoats((o) => scene.add(o));
  expect(boats.list.length).toBe(moorings.length);
  boats.step(1 / 60, 0, 12 * 60, everywhereWet, -1, { throttle: 0, steer: 0 });
  for (const [i, b] of boats.list.entries()) {
    expect(b.mesh.parent).toBe(scene);
    expect(b.mesh.position.x).toBeCloseTo(moorings[i].x);
    expect(b.mesh.position.z).toBeCloseTo(moorings[i].z);
  }
});

test("near a boat you can board it; the one you're in goes where you steer it, the rest lie at their moorings", () => {
  const boats = createBoats(() => {});
  const m = moorings[1];
  expect(boats.near(m.x + 1, m.z)).toBe(1);
  expect(boats.near(m.x + 40, m.z + 40)).toBe(-1);
  for (let k = 0; k < 300; k++) boats.step(1 / 60, k / 60, 12 * 60, everywhereWet, 1, { throttle: 1, steer: 0 });
  const b = boats.list[1].boat;
  expect(Math.hypot(b.x - m.x, b.z - m.z)).toBeGreaterThan(5);
  expect(Math.hypot(boats.list[0].boat.x - moorings[0].x, boats.list[0].boat.z - moorings[0].z)).toBeLessThan(0.01);
  // your seat goes with it, in it
  const seat = boats.seat(1);
  expect(Math.hypot(seat.x - b.x, seat.z - b.z)).toBeLessThan(3);
  expect(seat.heading).toBeCloseTo(b.heading);
  // and the camera behind it, over the water
  const c = boats.camera(1, b.heading, -0.2);
  expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeGreaterThan(4);
  expect(c.y).toBeGreaterThan(b.y + 1);
});

test("the yacht's sail comes down and goes up again (Space, or A on a controller): down, it motors, astern too", () => {
  const boats = createBoats(() => {});
  const y = moorings.findIndex((m) => m.kind === "yacht");
  const other = moorings.findIndex((m) => m.kind !== "yacht");
  expect(boats.toggleSail(other)).toBeUndefined();
  expect(boats.toggleSail(y)).toBe(false);
  for (let k = 0; k < 120; k++) boats.step(1 / 60, k / 60, 12 * 60, everywhereWet, y, { throttle: -1, steer: 0 });
  expect(boats.list[y].boat.speed).toBeLessThan(0);
  let sail: THREE.Object3D | undefined;
  boats.list[y].mesh.traverse((o) => (o.name === "sail" ? (sail = o) : undefined));
  expect(sail!.visible).toBe(false);
  expect(boats.toggleSail(y)).toBe(true);
  boats.step(1 / 60, 3, 12 * 60, everywhereWet, y, { throttle: 0, steer: 0 });
  expect(sail!.visible).toBe(true);
});

test("a boat put on the water ahead of you: on water deep enough, near, yours to board; none where there's no water", () => {
  const boats = createBoats(() => {});
  const before = boats.list.length;
  // a lake east of x = 20
  const water = (x: number) => (x > 20 ? 0 : undefined);
  const i = boats.launch("jetski", 0, 0, 0, water);
  expect(i).toBe(before);
  const { boat } = boats.list[i!];
  expect(boat.kind).toBe("jetski");
  expect(boat.x).toBeGreaterThan(20);
  expect(Math.hypot(boat.x, boat.z)).toBeLessThan(60);
  expect(boats.near(boat.x + 1, boat.z)).toBe(i);
  expect(boats.launch("yacht", 0, 0, 0, () => undefined)).toBeUndefined();
  expect(boats.list.length).toBe(before + 1);
});

test("a save in a boat you'd spawned puts one of its kind back; in a moored one, that one", () => {
  const boats = createBoats(() => {}), n = boats.list.length;
  expect(boats.saved({ mooring: 1, kind: "yacht", x: 5, z: 6, heading: 1 })).toBe(1);
  expect(boats.saved({ mooring: n + 3, kind: "jetski", x: 5, z: 6, heading: 1 })).toBe(n);
  expect(boats.list[n].boat).toMatchObject({ kind: "jetski", x: 5, z: 6, heading: 1 });
  expect(boats.saved({ mooring: n + 9, x: 5, z: 6, heading: 1 })).toBe(-1);
});
