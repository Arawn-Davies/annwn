import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { clearDevastation, devastate, devastated, devastation, diedAt, parseDevastation, restoreDevastation, stepDevastation } from "../world/devastation";
import { MOST, OUTLINES, ROOM, SOFT, bodyShadows, cutOut, stoodAbout } from "./bodyShadows";

afterEach(clearDevastation);

/** A long street running east, a corner every 60 m. */
const street = (reversed = false) => {
  const xs = Array.from({ length: 40 }, (_, i) => -1200 + i * 60);
  if (reversed) xs.reverse();
  const graph = { x: (n: number) => xs[n], z: () => 10, neighbours: (n: number) => [n - 1, n + 1].filter((k) => k >= 0 && k < xs.length) };
  return { graph, townNodes: (x: number) => xs.flatMap((at, n) => (Math.abs(at - x) < 110 ? [n] : [])) };
};
const none = { graph: street().graph, townNodes: () => [] };
function made(streets: Parameters<typeof bodyShadows>[0]["streets"] = none, surface: (x: number, z: number) => number = () => 5, bare?: (x: number, z: number) => boolean) {
  const meshes: THREE.Mesh[] = [];
  const s = bodyShadows({ add: (m) => meshes.push(m as THREE.Mesh), streets, surface, bare });
  /** Enough frames for all of them to be laid (one a frame). */
  const look = (x: number, z: number) => { for (let k = 0; k <= MOST; k++) s.update(x, z, k ? 0.001 : 3); };
  /** Each one's points that are drawn, on the map. */
  const all = (name = "body shadow:") => meshes.filter((m) => m.visible && m.name.startsWith(name)).map((m) => {
    const p = m.geometry.getAttribute("position"), index = m.geometry.getIndex()!, used = new Set<number>();
    for (let k = 0; k < index.count; k += 3) if (index.getX(k) !== index.getX(k + 1)) for (const e of [0, 1, 2]) used.add(index.getX(k + e));
    return { foot: m.position.clone(), points: [...used].map((i) => new THREE.Vector3().fromBufferAttribute(p, i).add(m.position)), mesh: m };
  });
  return { ...s, look, meshes, all };
}

test("with no bomb there's nothing made at all", () => {
  const s = made(street());
  s.update(0, 0, 1);
  expect(s.meshes).toHaveLength(0);
});

test("where somebody stood as the front went over: on the ground, thrown away from the middle, longer further off", () => {
  devastate(-3000, 0, 9000);
  stepDevastation(3.05);
  diedAt(20, 0);
  diedAt(5000, 0); // (it hasn't got there)
  const s = made();
  s.look(0, 0);
  expect(s.all()).toHaveLength(1);
  const [a] = s.all();
  expect(a.foot.x).toBeCloseTo(20);
  expect(a.points.every((p) => p.y > 5 && p.y < 5.06)).toBe(true);
  const xs = a.points.map((p) => p.x), zs = a.points.map((p) => p.z);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.8);
  expect(Math.min(...xs)).toBeGreaterThan(19.8);
  expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(1.4);
  // and its soft edge, under it and a little wider
  const [e] = s.all("body shadow's edge");
  expect(e.points.every((p) => p.y < 5.04)).toBe(true);
  expect(Math.max(...e.points.map((p) => p.x))).toBeGreaterThan(Math.max(...xs));
});

test("over a kerb, down a slope and along a wall's edge it's never under the ground, nor stood up off it", () => {
  devastate(-500, 0, 5000);
  stepDevastation(1);
  diedAt(10, 0);
  for (const [name, ground] of [["a kerb across it", (x) => (x > 11 ? 0.12 : 0)], ["a kerb along it", (_x, z) => (z > 0.05 ? 0 : 0.12)], ["a slope", (x, z) => x * 0.2 - z * 0.1], ["a wall's edge", (x) => (x > 11 ? -3 : 0)]] as [string, (x: number, z: number) => number][]) {
    const s = made(none, ground);
    s.look(0, 0);
    const [{ mesh }] = s.all();
    const p = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex()!, v = [0, 1, 2].map(() => new THREE.Vector3());
    let drawn = 0;
    for (let k = 0; k < index.count; k += 3) {
      if (index.getX(k) === index.getX(k + 1)) continue;
      drawn++;
      v.forEach((c, e) => c.fromBufferAttribute(p, index.getX(k + e)).add(mesh.position));
      expect(new THREE.Vector3().crossVectors(v[1].clone().sub(v[0]), v[2].clone().sub(v[0])).y, name).toBeGreaterThan(0); // (seen from above)
      // (its corners, its middle and half way along its sides)
      for (const [a, b, c] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
        const x = v[0].x * a + v[1].x * b + v[2].x * c, y = v[0].y * a + v[1].y * b + v[2].y * c, z = v[0].z * a + v[1].z * b + v[2].z * c;
        expect(y - ground(x, z), name).toBeGreaterThan(0.01);
        if (name !== "a wall's edge") expect(y - ground(x, z), name).toBeLessThan(0.18);
      }
    }
    expect(drawn, name).toBeGreaterThan(60);
  }
});

test("each is a whole person: one piece, with crisp edges and few enough triangles", () => {
  for (const [k, limbs] of OUTLINES.entries()) {
    const cut = cutOut(limbs, 0), join = cut.from.map((_, i) => i);
    const root = (i: number): number => (join[i] === i ? i : (join[i] = root(join[i])));
    for (let i = 0; i < cut.triangles.length; i += 3) (join[root(cut.triangles[i])] = root(cut.triangles[i + 1])), (join[root(cut.triangles[i + 1])] = root(cut.triangles[i + 2]));
    expect(new Set(cut.from.map((_, i) => root(i))).size, `outline ${k}`).toBe(1);
    expect(cut.triangles.length / 3).toBeGreaterThan(80);
    expect(cut.triangles.length / 3).toBeLessThan(560);
  }
});

test("none's burnt into water, and one's laid again only when the ground under it changes", () => {
  devastate(-500, 0, 5000);
  stepDevastation(1);
  diedAt(10, 0);
  const wet = made(none, () => 0, () => true);
  wet.look(0, 0);
  expect(wet.all()).toHaveLength(0);
  let y = 0;
  const s = made(none, () => y);
  const sent = () => s.meshes.filter((m) => m.visible && (m.userData.drape as () => boolean)()).length;
  s.look(0, 0);
  expect(sent()).toBe(2);
  s.look(0, 0);
  s.look(20, 0);
  expect(sent()).toBe(0);
  y = 0.5;
  s.look(20, 0);
  expect(sent()).toBe(2);
  expect(s.all()[0].foot.y).toBe(0.5);
});

test("along the pavements of any town laid waste: the same ones each time, whichever way its streets are read", () => {
  const key = (p: { x: number; z: number }) => `${p.x.toFixed(2)} ${p.z.toFixed(2)}`;
  const one = stoodAbout(street(), 0, 0).map(key).sort();
  expect(one.length).toBeGreaterThan(1);
  expect(stoodAbout(street(true), 0, 0).map(key).sort()).toEqual(one);
  const s = made(street());
  devastate(-300, 10, 9000);
  stepDevastation(9);
  let most = 0;
  for (let x = -900; x < 900; x += 60) s.look(x, 10), (most = Math.max(most, s.all().length));
  expect(most).toBeGreaterThan(1);
  expect(s.all().every((a) => devastated(a.foot.x, a.foot.z))).toBe(true);
  // never more than there's room for
  for (let k = 0; k < 60; k++) devastation()[0].dead = [...(devastation()[0].dead ?? []), 12000 + k * 7, 3];
  s.look(900, 10);
  expect(s.all()).toHaveLength(MOST);
  // the land put back: gone with it
  clearDevastation();
  s.update(900, 10, 0.01);
  expect(s.all()).toHaveLength(0);
});

test("who died where is in the saved game, near enough; not those found dead there afterwards", () => {
  devastate(100, 50, 2000);
  stepDevastation(0.5);
  diedAt(120.04, 60);
  stepDevastation(10);
  diedAt(130, 60);
  const kept = parseDevastation(JSON.parse(JSON.stringify(devastation())));
  expect(kept[0].dead).toEqual([200, 100]);
  restoreDevastation(kept);
  const s = made();
  s.look(110, 60);
  expect(s.all()[0].foot.x).toBeCloseTo(120);
  expect(parseDevastation([{ ...kept[0], dead: [1, "x"] }])[0].dead).toBeUndefined();
  expect(parseDevastation([{ ...kept[0], dead: [1] }])[0].dead).toBeUndefined();
});

test("there's just the room kept for the biggest outline there is, so they needn't all be cut out to know", () => {
  const most = (edge: number) => {
    const cuts = OUTLINES.map((l) => cutOut(l, edge));
    return { points: Math.max(...cuts.map((c) => c.from.length)), corners: Math.max(...cuts.map((c) => c.triangles.length)) };
  };
  expect(ROOM).toEqual({ core: most(0), rim: most(SOFT) });
});
