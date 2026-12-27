import { expect, test } from "vitest";
import * as THREE from "three";
import { dressBallast, dressHedges, dressPlatforms, dressRails, dressTimber, dressWalls, matterOf, shelterShape } from "./dress";
import { buildBarrierGeometry } from "./barriers";
import { trackGeometry } from "./trackMesh";
import { trackOf } from "./railway";
import { platformSlabs } from "./stations";

const flat = () => 0;
const track = trackGeometry([trackOf([0, 0, 30, 0])], flat);
const top = (g: THREE.BufferGeometry) => (g.computeBoundingBox(), g.boundingBox!);
/** Every triangle wound to face the way its corners do. */
function wound(g: THREE.BufferGeometry): boolean {
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    const face = b.sub(a).cross(c.sub(a));
    if (face.length() > 1e-6 && face.dot(new THREE.Vector3().fromBufferAttribute(n, i)) < 0) return false;
  }
  return true;
}
const skins = (g: THREE.BufferGeometry) => new Set(Array.from({ length: g.getAttribute("skin").count }, (_, i) => g.getAttribute("skin").getX(i)));

test("the ballast stands up to the sleepers with a shoulder down into the ground, the rails with sides", () => {
  const stone = dressBallast(track.ballast.slice()), box = top(stone);
  expect(box.max.y).toBeLessThan(0.27); // (a sleeper's top)
  expect(box.max.y).toBeGreaterThan(0.2);
  expect(box.min.y).toBeLessThan(-0.15);
  expect(box.max.z - box.min.z).toBeGreaterThan(4.4);
  const rails = dressRails(track.rails.slice());
  expect(top(rails).max.y).toBeCloseTo(0.32);
  expect(skins(rails)).toEqual(new Set([matterOf("rail"), matterOf("rust")]));
  expect(wound(rails)).toBe(true);
});

test("a platform's slabs meet: no step where one laid level at its own height follows another", () => {
  const slope = (x: number) => x * 0.02;
  const g = dressPlatforms(platformSlabs([[0, 0, 20, 0, 40, 0]], [3], slope)!);
  const p = g.getAttribute("position"), n = g.getAttribute("normal"), k = g.getAttribute("skin");
  const at = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) if (k.getX(i) === matterOf("asphalt") && n.getY(i) > 0.6 && Math.abs(p.getX(i) - 20) < 1) at.set("join", [...(at.get("join") ?? []), p.getY(i)].filter((y) => y > 0.8));
  const ys = at.get("join")!;
  expect(ys.length).toBeGreaterThan(3);
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.001);
  expect(skins(g)).toEqual(new Set([matterOf("asphalt"), matterOf("stoneSquared"), matterOf("concrete")]));
});

test("walls are stone, fences timber, and a hedge has leaves standing out of it", () => {
  const run = [{ id: "a", kind: "wall", points: [0, 0, 10, 0] }, { id: "b", kind: "hedge", points: [0, 0, 10, 0] }];
  expect(skins(dressWalls(buildBarrierGeometry(run, "wall", flat)))).toEqual(new Set([matterOf("stoneRubble")]));
  const { mass, sprays } = dressHedges(buildBarrierGeometry(run, "hedge", flat));
  expect(top(sprays).max.y).toBeGreaterThan(top(mass).max.y + 0.1);
  expect(sprays.index!.count / 6).toBeGreaterThan(60);
  const post = dressTimber(new THREE.BoxGeometry(0.1, 1.2, 0.1)), n = post.getAttribute("normal"), k = post.getAttribute("skin");
  for (let i = 0; i < k.count; i++) if (Math.abs(n.getY(i)) < 0.5) expect(k.getX(i)).toBe(matterOf("woodUp"));
});

test("a shelter is as big as the block it's solid as", () => {
  const box = top(shelterShape());
  expect(box.min.y).toBeCloseTo(-1.2);
  expect(box.max.y).toBeCloseTo(1.19);
  expect(wound(shelterShape())).toBe(true);
});
