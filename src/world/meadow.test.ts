import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { TURF_GLSL, meadow, turf } from "./meadow";

const tufts = (scene: THREE.Scene) => scene.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.visible);
const count = (scene: THREE.Scene) => tufts(scene).reduce((n, m) => n + m.count, 0);
const flat = { groundHeight: () => 5, coverAt: () => "grass", layersVersion: () => 0 };
const grow = (step: (eye: THREE.Vector3, on: boolean) => void, eye: THREE.Vector3, on = true) => { for (let i = 0; i < 20; i++) step(eye, on); };

test("ERYRI's ground cover grows round you on grass, a few patches a frame, and none when it's off", () => {
  const scene = new THREE.Scene();
  const step = meadow(scene, flat, () => false);
  step(new THREE.Vector3(0, 8, 0), true);
  const first = count(scene);
  expect(first).toBeGreaterThan(0);
  grow(step, new THREE.Vector3(0, 8, 0));
  expect(count(scene)).toBeGreaterThan(first); // (the rest of the ring, three patches a frame)
  step(new THREE.Vector3(0, 8, 0), false);
  expect(count(scene)).toBe(0);
});

test("none flying high, on bare ground, on a road or a building, or on a steep slope", () => {
  const high = new THREE.Scene();
  grow(meadow(high, flat, () => false), new THREE.Vector3(0, 80, 0));
  expect(count(high)).toBe(0);
  const bare = new THREE.Scene();
  grow(meadow(bare, { ...flat, coverAt: () => "rock" }, () => false), new THREE.Vector3(0, 8, 0));
  expect(count(bare)).toBe(0);
  const paved = new THREE.Scene();
  grow(meadow(paved, flat, () => true), new THREE.Vector3(0, 8, 0));
  expect(count(paved)).toBe(0);
  const steep = new THREE.Scene();
  grow(meadow(steep, { ...flat, groundHeight: (x: number) => 5 + x }, () => false), new THREE.Vector3(0, 8, 0));
  expect(count(steep)).toBe(0);
});

test("the patches are kept and reused as you move, not made anew", () => {
  const scene = new THREE.Scene();
  const step = meadow(scene, flat, () => false);
  grow(step, new THREE.Vector3(0, 8, 0));
  const made = scene.children.length;
  grow(step, new THREE.Vector3(200, 8, 0));
  grow(step, new THREE.Vector3(0, 8, 0));
  expect(scene.children.length).toBe(made);
});

test("dense ground cover grows more than standard (Video Settings: Ground cover)", () => {
  const standard = new THREE.Scene(), dense = new THREE.Scene();
  grow(meadow(standard, flat, () => false), new THREE.Vector3(0, 8, 0));
  grow(meadow(dense, flat, () => false, 1.7), new THREE.Vector3(0, 8, 0));
  expect(count(dense)).toBeGreaterThan(count(standard) * 1.5);
});

test("native meadow at minimum distance uses nine reusable cells, one new cell per frame", () => {
  const group = new THREE.Group();
  const update = meadow(group, flat, () => false, 1, true);
  const step = (eye: THREE.Vector3,on:boolean) => update(eye,on,0.5);
  const eye = new THREE.Vector3(0, 7, 0);
  step(eye,true);
  expect(group.children.length).toBe(3);
  grow(step,eye);
  expect(group.children.length).toBe(27);
  grow(step,eye.set(100,7,0));
  expect(group.children.length).toBe(27);
  expect(group.children.every(c => c.userData.still)).toBe(true);
});

test.each([true,false])("render distance changes scenery while stationary (native %s)", compact => {
  const scene = new THREE.Scene(), eye = new THREE.Vector3(4,6,4);
  const step = meadow(scene,flat,()=>false,1,compact);
  function extent(distance:number) {
    for(let i=0;i<90;i++) step(eye,true,distance);
    const m=new THREE.Matrix4();
    return Math.max(...tufts(scene).map(mesh=>{
      mesh.getMatrixAt(0,m);
      return Math.hypot(m.elements[12]-eye.x,m.elements[14]-eye.z);
    }));
  }
  const low=extent(0.5), normal=extent(1), high=extent(1.5);
  expect(normal).toBeGreaterThan(low);
  expect(high).toBeGreaterThan(normal);
  expect(high).toBeGreaterThan(32);
  const allocated=scene.children.length;
  expect(extent(0.5)).toBe(low);
  expect(extent(1.5)).toBe(high);
  expect(scene.children.length).toBe(allocated);
});

test("by a kerb no blade leans out over the pavement, and the grass still comes up close to it", () => {
  const scene = new THREE.Scene(), kerb = 3.3;
  grow(meadow(scene, flat, (x) => x > kerb && x < kerb + 2), new THREE.Vector3(0, 8, 0));
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  let over = 0, nearest = Infinity;
  for (const mesh of tufts(scene)) {
    const at = mesh.geometry.getAttribute("position");
    for (let k = 0; k < mesh.count; k++) {
      mesh.getMatrixAt(k, m);
      m.elements[3] = m.elements[7] = 0; // (its own two numbers, not where it is)
      if (m.elements[12] > kerb) continue;
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(m);
        over = Math.max(over, p.x - kerb);
        nearest = Math.min(nearest, kerb - p.x);
      }
    }
  }
  expect(over).toBeLessThan(0.03);
  expect(nearest).toBeLessThan(0.1);
});


test("natively, ground that's slow to ask about is planted a little a frame, and comes out the same", () => {
  let clock = 0;
  const time = vi.spyOn(Date, "now").mockImplementation(() => clock);
  try {
    const slow = new THREE.Scene(), quick = new THREE.Scene();
    const step = meadow(slow, flat, () => ((clock += 0.1), false), 1, true), all = meadow(quick, flat, () => false, 1, true);
    const eye = new THREE.Vector3(4, 6, 4);
    for (let i = 0; i < 900; i++) {
      const from = clock;
      step(eye, true);
      expect(clock - from).toBeLessThan(6); // (a patch of it takes about 30)
    }
    for (let i = 0; i < 60; i++) all(eye, true);
    const placed = (s: THREE.Scene) => tufts(s).map((m) => [...m.instanceMatrix.array.slice(12, 15), m.count].join()).sort();
    expect(placed(slow).length).toBeGreaterThan(20);
    expect(placed(slow)).toEqual(placed(quick));
    // running: a patch half planted that's been left behind is dropped, and nothing's shown where you aren't
    for (let i = 0; i < 300; i++) step(eye.set(4 + i * 3, 6, 4), true);
    for (let i = 0; i < 900; i++) step(eye, true);
    const m = new THREE.Matrix4();
    for (const mesh of tufts(slow)) {
      mesh.getMatrixAt(0, m);
      expect(Math.hypot(m.elements[12] - eye.x, m.elements[14] - eye.z)).toBeLessThan(40);
    }
    expect(tufts(slow).length).toBeGreaterThan(20);
  } finally {
    time.mockRestore();
  }
});

test("the ground's covered: no bare patch bigger than a hand anywhere near you, on the flat or a slope", () => {
  for (const slope of [0, 0.4]) {
    const scene = new THREE.Scene(), eye = new THREE.Vector3(4, 8, 4), h = (x: number, z: number) => 50 + slope * x - 0.2 * z;
    const step = meadow(scene, { ...flat, groundHeight: h }, () => false, 1, true);
    for (let i = 0; i < 200; i++) step(eye.set(4, 50 + slope * 4 + 2, 4), true);
    const p = new THREE.Vector3(), m = new THREE.Matrix4(), seen = new Set<string>();
    let roots = 0;
    for (const mesh of tufts(scene)) {
      if (mesh.geometry.getAttribute("position").count !== turf().getAttribute("position").count) continue;
      const at = mesh.geometry.getAttribute("position");
      for (let k = 0; k < mesh.count; k++) {
        mesh.getMatrixAt(k, m);
        m.elements[3] = m.elements[7] = 0;
        for (let i = 0; i < at.count; i += 5) {
          p.fromBufferAttribute(at, i).applyMatrix4(m);
          expect(Math.abs(p.y - h(p.x, p.z))).toBeLessThan(0.05); // (on the ground, not sunk or floating down a bank)
          if (p.x < 0 || p.x > 8 || p.z < 0 || p.z > 8) continue;
          roots++;
          seen.add(`${Math.floor(p.x / 0.25)},${Math.floor(p.z / 0.25)}`);
        }
      }
    }
    expect(roots / 64).toBeGreaterThan(150); // (blades to the square metre: it was 60, in tufts a third of a metre across with nothing between)
    expect(seen.size / 32 ** 2).toBeGreaterThan(0.985);
  }
});
test("further off there's less of it to draw, the furthest-seen first", () => {
  const scene = new THREE.Scene(), step = meadow(scene, flat, () => false, 1, true), eye = new THREE.Vector3(4, 6, 4);
  for (let i = 0; i < 200; i++) step(eye, true);
  const by = tufts(scene).filter((o) => o.count > 0 && o.geometry.getAttribute("position").count > 400).map((o) => {
    const at = o.userData.cullAt as { x: number; z: number }, far = o.instanceMatrix.array[3], near = o.instanceMatrix.array[(o.count - 1) * 16 + 3];
    expect(far).toBeGreaterThan(near);
    return { d: Math.hypot(at.x - eye.x, at.z - eye.z), n: o.count };
  });
  const near = by.filter((c) => c.d < 9), far = by.filter((c) => c.d > 20);
  expect(Math.min(...near.map((c) => c.n))).toBeGreaterThan(Math.max(...far.map((c) => c.n)) * 2);
  expect(TURF_GLSL).not.toMatch(/[^\x20-\x7e\n]|`/); // (nothing a shader compiler won't read)
});

test("turned down there's less of it, and it sinks away to nothing as its reach does", () => {
  const scene = new THREE.Scene(), step = meadow(scene, flat, () => false, 1, true), eye = new THREE.Vector3(4, 6, 4);
  for (let i = 0; i < 200; i++) step(eye, true);
  const all = count(scene);
  step(eye, true, 1, { amount: 0.4 });
  expect(count(scene)).toBeLessThan(all * 0.5);
  step(eye, true, 1, { reach: 0.3 });
  expect(count(scene)).toBeLessThan(all);
  expect(step.feet.w).toBeCloseTo(24 * 0.3);
  step(eye, true);
  expect(count(scene)).toBe(all);
});
