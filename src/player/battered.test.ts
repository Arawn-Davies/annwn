import * as THREE from "three";
import { expect, test } from "vitest";
import { type Part, createBattered } from "./battered";
import { MOST } from "./crumple";
import { buildCarMesh, setCarKind } from "./carMesh";
import { plainVehicle } from "./plainVehicle";

const NOSE = { x: 0, y: 0.55, z: -1.9 }, BACK = { x: 0, y: 0, z: 1 };
const DOORSIDE = { x: -0.83, y: 0.6, z: -0.1 }, ACROSS = { x: 1, y: 0, z: 0 };

const yours = (on: Parameters<typeof createBattered>[2] = {}) => {
  const root = buildCarMesh();
  setCarKind(root, "hatchback");
  return { root, b: createBattered(root.getObjectByName("shell")!, () => true, on) };
};
const theirs = (on: Parameters<typeof createBattered>[2] = {}) => {
  const { mesh } = plainVehicle("hatchback", 0x123456);
  return { root: mesh, b: createBattered(mesh, () => true, on) };
};
/** How far forward the bodywork reaches; and how many triangles are left of everything shown. */
const noseOf = (root: THREE.Object3D) => {
  const box = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => (o as THREE.Mesh).isMesh && box.union(new THREE.Box3().setFromBufferAttribute((o as THREE.Mesh).geometry.getAttribute("position") as THREE.BufferAttribute).applyMatrix4(o.matrixWorld)));
  return box.min.z;
};
const triangles = (root: THREE.Object3D) => {
  let n = 0;
  root.traverseVisible((o) => {
    const g = (o as THREE.Mesh).geometry, i = g?.getIndex();
    if (i) for (let k = 0; k < i.count; k += 3) if (i.getX(k) !== i.getX(k + 1)) n++;
  });
  return n;
};

for (const [which, make] of [["your car", yours], ["someone else's", theirs]] as const) {
  test(`${which}: into a wall head on, the nose is pushed in and the bumper comes off; mended, it's as new`, () => {
    const shed: Part[] = [], broken: Part[] = [];
    const { root, b } = make({ shed: (g, p) => (expect(g.getAttribute("position").count).toBeGreaterThan(30), shed.push(p)), smash: (p) => broken.push(p) });
    const was = noseOf(root), all = triangles(root);
    b.hit(NOSE, BACK, 16, 1.35);
    expect(noseOf(root)).toBeGreaterThan(was + 0.15);
    expect(noseOf(root)).toBeLessThan(was + MOST + 0.05);
    expect(shed).toEqual(["bumper:front"]);
    expect(broken).toEqual(["lamps:front"]);
    expect(triangles(root)).toBeLessThan(all);
    b.mend();
    expect(noseOf(root)).toBeCloseTo(was, 5);
    expect(triangles(root)).toBe(all);
    expect(b.battered).toBe(false);
  });
  test(`${which}: hit in the door, it's that door that comes off, whole, with what's on it`, () => {
    const pieces: Partial<Record<Part, THREE.BufferGeometry>> = {};
    const { b } = make({ shed: (g, p) => (pieces[p] = g) });
    b.hit(DOORSIDE, ACROSS, 17, 1.35);
    expect(Object.keys(pieces)).toContain("door:left");
    expect(Object.keys(pieces)).not.toContain("door:right");
    const box = new THREE.Box3().setFromBufferAttribute(pieces["door:left"]!.getAttribute("position") as THREE.BufferAttribute), size = box.getSize(new THREE.Vector3());
    expect(size.z).toBeGreaterThan(1.1);
    expect(size.z).toBeLessThan(1.5);
    expect(size.y).toBeGreaterThan(0.5);
  });
}

test("a bump leaves it as it was, sharing its shape with every other", () => {
  const { root, b } = yours(), g = (root.getObjectByName("body") as THREE.Mesh).geometry;
  b.hit(NOSE, BACK, 2, 1.35);
  expect((root.getObjectByName("body") as THREE.Mesh).geometry).toBe(g);
  expect(b.battered).toBe(false);
});

test("one car's dents aren't another's: the shape they share is untouched", () => {
  const a = theirs(), c = theirs(), was = noseOf(c.root);
  a.b.hit(NOSE, BACK, 20, 1.35);
  expect(noseOf(c.root)).toBeCloseTo(was, 6);
  expect(noseOf(theirs().root)).toBeCloseTo(was, 6);
});

test("what's happened to one, done to another of its kind, makes it look the same: a stolen wreck stays the wreck it was", () => {
  const a = theirs(), c = yours();
  a.b.hit(NOSE, BACK, 16, 1.35);
  a.b.hit(DOORSIDE, ACROSS, 17, 1.35);
  a.b.burst(2);
  c.b.wear(a.b.marks());
  expect(noseOf(c.root)).toBeCloseTo(noseOf(a.root), 2);
  expect(c.b.has("door:left")).toBe(false);
  expect(c.b.flats).toBe(4);
  expect(c.b.marks()).toEqual(a.b.marks());
});

test("the native games are sent a dented mesh again, once for each change", () => {
  const { root, b } = theirs(), m = root.children[0] as THREE.Mesh;
  b.hit(NOSE, BACK, 10, 1.35);
  const drape = m.userData.drape as () => boolean;
  expect(drape()).toBe(true);
  expect(drape()).toBe(false);
  b.hit(NOSE, BACK, 10, 1.35);
  expect(drape()).toBe(true);
});

test("bullets let its tyres down, break its glass and lamps, and pock the rest", () => {
  const broken: Part[] = [];
  const { b } = yours({ smash: (p) => broken.push(p) });
  b.wheels = () => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => ({ x: x * 0.735, y: 0.29, z: z * 1.215, r: 0.29 }));
  expect(b.shot({ x: 0.83, y: 0.3, z: -1.2 }, { x: -1, y: 0, z: 0 })).toBe("tyre");
  expect(b.flats).toBe(2);
  expect(b.shot({ x: 0, y: 1.2, z: -0.5 }, { x: 0, y: 0, z: 1 })).toBe("glass");
  expect(broken).toEqual(["glass:front"]);
  expect(b.shot({ x: 0, y: 1.2, z: -0.5 }, { x: 0, y: 0, z: 1 })).toBe("body");
  expect(b.shot({ x: 0.6, y: 0.7, z: -1.85 }, { x: 0, y: 0, z: 1 })).toBe("glass");
  expect(b.shot({ x: 0.83, y: 0.6, z: 0 }, { x: -1, y: 0, z: 0 })).toBe("body");
});

test("a crash's bodywork can wait: what's happened is known at once, and it's shown a bit at a time, ending up as it would have", () => {
  const all: Part[] = [], late: Part[] = [];
  const at = plainVehicle("hatchback", 0x123456).mesh, once = createBattered(at, () => true, { shed: (_g, p) => all.push(p), smash: (p) => all.push(p) });
  const mesh = plainVehicle("hatchback", 0x123456).mesh, b = createBattered(mesh, () => true, { shed: (_g, p) => late.push(p), smash: (p) => late.push(p) }, true);
  const was = noseOf(mesh), whole = triangles(mesh);
  let after = 0;
  for (const c of [once, b]) (c.hit(NOSE, BACK, 16, 1.35), c.hit(DOORSIDE, ACROSS, 17, 1.35));
  b.then(() => after++);
  expect(b.marks()).toEqual(once.marks());
  expect(b.has("bumper:front")).toBe(false);
  expect(noseOf(mesh)).toBe(was);
  expect(triangles(mesh)).toBe(whole);
  expect(late).toEqual([]);
  let goes = 0;
  while (b.work()) expect(++goes).toBeLessThan(40);
  expect(goes).toBeGreaterThan(3);
  expect(after).toBe(1);
  expect(late).toEqual(all);
  expect(noseOf(mesh)).toBeCloseTo(noseOf(at), 6);
  expect(triangles(mesh)).toBe(triangles(at));
});

test("mended before it's been shown, there's nothing left to show; and a shot's shown at once, after what came before it", () => {
  const { mesh } = plainVehicle("hatchback", 0x123456), broken: Part[] = [], b = createBattered(mesh, () => true, { smash: (p) => broken.push(p) }, true), was = noseOf(mesh);
  b.hit(NOSE, BACK, 16, 1.35);
  b.mend();
  expect(b.work()).toBe(false);
  expect(noseOf(mesh)).toBe(was);
  b.hit(NOSE, BACK, 16, 1.35);
  expect(b.shot({ x: -0.6, y: 1.2, z: 0 }, ACROSS)).toBe("glass");
  expect(broken).toEqual(["lamps:front", "glass:left"]);
  expect(b.work()).toBe(false);
});

test("a car's size is worked out once for its kind, not again for each one in the road: that stopped the game as you hit it", () => {
  for (const colour of [0x111111, 0x222222]) plainVehicle("suv", colour).mesh.traverseVisible((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (g) expect([g.boundingBox, g.boundingSphere]).not.toContain(null);
  });
});
