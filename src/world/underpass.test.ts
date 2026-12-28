import { expect, test } from "vitest";
import * as THREE from "three";
import { clearView } from "../camera/clearView";
import { firstHit } from "../combat/rays";
import { buildTerrainGeometry } from "./terrainMesh";
import { closesMouth, createLevels, insideHit, floorOr, flyIn, floorUnder, goesUnder, groundOver, keptIn, openMouths, viewIn, underCeiling, underpassFloor, underpassGroup, underpassLamps, underpassParts, within, type Underpass } from "./underpass";

// 100 m along +x, climbing a metre, the ground 5.6 m over its floor
const U: Underpass = { from: [10, 20, 50], to: [110, 20, 51], half: 8, headroom: 5, divided: true, ways: [7, 8].map((id) => ({ id, points: [10, 20, 110, 20], width: 6.5 })) };
const all = [U];

test("its floor runs from the foot of one cutting to the foot of the other, and is nowhere else", () => {
  expect(floorUnder(all, 10, 20)!.floor).toBeCloseTo(50);
  expect(floorUnder(all, 60, 27)!.floor).toBeCloseTo(50.5);
  expect(floorUnder(all, 110, 13)!.floor).toBeCloseTo(51);
  for (const [x, z] of [[9, 20], [111, 20], [60, 29], [60, 11]]) expect(floorUnder(all, x, z)).toBeUndefined();
});

test("who's down in it is on its floor, and who's on top of it isn't", () => {
  expect(underpassFloor(all, 60, 20, 50.5)).toBeCloseTo(50.5);
  expect(underpassFloor(all, 60, 20, 53)).toBeCloseTo(50.5); // (jumping)
  expect(underpassFloor(all, 60, 20, 56.1)).toBeUndefined();
  expect(groundOver(all, 60, 20, 57)).toBe(57);
  expect(groundOver(all, 12, 20, 52)).toBeCloseTo(50.02 + 5.6); // (on the lid, where the survey's still climbing)
  expect(groundOver(all, 5, 32, 52)).toBe(52); // (the cutting's bank)
});

test("the floor by how high up you are, as everything asks for it", () => {
  expect(floorOr(all, 60, 20, 50.5, 57)).toBeCloseTo(50.5);
  expect(floorOr(all, 60, 20, 57, 57)).toBe(57);
  expect(floorOr(all, 60, 20, undefined, 57)).toBe(57); // (nobody in particular: on top)
  expect(floorOr(all, 0, 20, 50, 50)).toBe(50);
  expect(floorOr([], 60, 20, 50, 57)).toBe(57);
});

test("the ground on the way in comes down to its floor: no hump at the mouth, whoever asks", () => {
  // (the survey's already a metre up at the mouth)
  for (const [x, z] of [[9.9, 20], [9.9, 27.5], [110.1, 13]]) {
    const floor = x < 60 ? 50 : 51;
    expect(floorOr(all, x, z, floor + 1, floor + 1)).toBeCloseTo(floor, 1);
    expect(floorOr(all, x, z, undefined, floor + 1)).toBeCloseTo(floor, 1);
  }
  let was = 50.4;
  for (let x = 0; x <= 12; x += 0.25) {
    const now = floorOr(all, x, 24, was, 50.2 + Math.max(0, x - 2) * 0.1);
    expect(Math.abs(now - was), `at ${x}`).toBeLessThan(0.21); // (nothing to bump over)
    was = now;
  }
  // (it climbs away at 5 cm a metre, as Vaughan Way does at both ends: any less and a car's sunk in the road that's drawn)
  expect(groundOver(all, 0, 20, 52)).toBeCloseTo(50.5);
  expect(groundOver(all, -4, 20, 52)).toBeCloseTo(50.7);
  expect(groundOver(all, -11, 20, 52)).toBe(52); // further off it's as it was
  expect(groundOver(all, 5, 20, 49.9)).toBe(49.9); // and it's never put up
});

test("down in it, its walls and the one between are what's in your way", () => {
  expect(keptIn(all, 60, 24, 50.5, 0.4)).toEqual({ x: 60, z: 24 });
  expect(keptIn(all, 60, 27.9, 50.5, 0.4)!.z).toBeCloseTo(27.15); // (its kerb, 0.45 m, and you)
  expect(keptIn(all, 60, 28.5, 50.5, 0.4)!.z).toBeCloseTo(27.15);
  expect(keptIn(all, 10, 27.6, 50, 0.4)!.z).toBeCloseTo(27.6); // (no shove aside as you come in)
  expect(keptIn(all, 60, 12.1, 50.5, 0.4)!.z).toBeCloseTo(12.85);
  expect(keptIn(all, 60, 20.1, 50.5, 0.4)!.z).toBeCloseTo(21.05); // the wall between
  expect(keptIn(all, 60, 19.9, 50.5, 0.4)!.z).toBeCloseTo(18.95);
  expect(keptIn(all, 60, 24, 57, 0.4)).toBeUndefined(); // on top
  expect(keptIn(all, 0, 24, 50, 0.4)).toBeUndefined();
  const slant = { ...U, from: [-1645.5, 5655.4, 56.6], to: [-1709.3, 5520.6, 58] } as Underpass, w = within(slant, -1690, 5580);
  const k = keptIn([slant], -1690, 5580, 57, 1)!, now = within(slant, k.x, k.z);
  expect(now.along).toBeCloseTo(w.along, 6);
  expect(Math.abs(now.across)).toBeLessThanOrEqual(slant.half - 1 + 1e-6);
});

test("the ground that closes a mouth is left out, and what's on top of it isn't", () => {
  const at = (x: number, z: number, y: number, up = 0) => [x, y, z, x + 1, y + up, z, x, y, z + 1];
  expect(closesMouth(all, at(13, 20, 51, 3))).toBe(true);
  expect(closesMouth(all, at(105, 24, 54))).toBe(true);
  expect(closesMouth(all, at(13, 20, 57))).toBe(false); // on top
  expect(closesMouth(all, at(5, 20, 50))).toBe(false); // the cutting's own floor
  expect(closesMouth(all, at(13, 32, 52))).toBe(false); // its bank
  expect(closesMouth(all, at(60, 20, 54))).toBe(false); // (a dip in the middle isn't a mouth)
});

test("the ground's mesh is opened at both mouths and nowhere else", () => {
  // 128 m of ground at 1 m: 5 m of banks over the way through, its cuttings at either end
  const n = 129, h = new Float32Array(n * n), from = 10, to = 110;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i, cut = Math.abs(j - 20) < 8 ? Math.min(1, Math.max(0, Math.min(x - from, to - x) / 6)) : 1;
    h[j * n + i] = 50.5 + cut * 6;
  }
  const g = buildTerrainGeometry(h, n, 1, 1), before = g.getIndex()!.count;
  openMouths(all, g, 0, 0);
  expect(g.getIndex()!.count).toBeLessThan(before);
  expect(before - g.getIndex()!.count).toBeLessThan(2 * 16 * 14 * 6);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const in1 = new THREE.Raycaster(new THREE.Vector3(5, 52.5, 24), new THREE.Vector3(1, 0, 0), 0, 110);
  expect(in1.intersectObject(mesh).length).toBe(0); // right through, a metre or two up
  expect(new THREE.Raycaster(new THREE.Vector3(60, 80, 20), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0].point.y).toBeCloseTo(56.5);
  // (on the way in it's under the road that's laid there, not over it)
  const hump = buildTerrainGeometry(h.map((y) => y + 1), n, 1, 1);
  openMouths(all, hump, 0, 0);
  expect(new THREE.Raycaster(new THREE.Vector3(8, 80, 24), new THREE.Vector3(0, -1, 0)).intersectObject(new THREE.Mesh(hump, mesh.material))[0].point.y).toBeLessThan(groundOver(all, 8, 24, 51.5));
  const far = buildTerrainGeometry(h, n, 1, 1), index = far.getIndex();
  expect(openMouths(all, far, 5000, 0).getIndex()).toBe(index);
});

test("the camera behind you down there stays in it, under its ceiling", () => {
  const room = viewIn(all, 60, 24, 50.5)!;
  expect(room.ceiling).toBeCloseTo(55.05); // (under the beams, or each one you drive past is all you see)
  const me = { x: 60, y: 52.1, z: 24 }, reach = (x: number, y: number, z: number) => clearView(me, { x, y, z }, { room });
  expect(reach(64, 53, 24)).toBe(1);
  expect(reach(60, 53, 30)).toBeLessThan(0.7); // its side
  expect(reach(60, 53, 18)).toBeLessThan(0.7); // the wall between
  expect(reach(64, 58, 24)).toBeLessThan(0.6); // its ceiling
  expect(viewIn(all, 60, 24, 57)).toBeUndefined();
  expect(viewIn(all, 60, 16, 50.5)!.points.filter((_, i) => i % 2).every((z) => z < 20)).toBe(true);
});

test("the map's own roads through it are known by their ids", () => {
  expect(goesUnder(all, "7:0")).toBe(true);
  expect(goesUnder(all, "8:3")).toBe(true);
  expect(goesUnder(all, "78:0")).toBe(false);
});

test("the way through is clear from end to end, both sides of the wall between, whichever way it runs", () => {
  for (const u of [U, { ...U, from: [-1645.5, 5655.4, 56.6], to: [-1709.3, 5520.6, 58] } as Underpass]) {
    const { road, concrete, lights } = underpassParts(u), mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const solid = new THREE.Mesh(concrete, mat), floor = new THREE.Mesh(road, mat);
    for (const m of [solid, floor]) m.position.set(u.from[0], u.from[2], u.from[1]), m.updateMatrixWorld();
    const length = Math.hypot(u.to[0] - u.from[0], u.to[1] - u.from[1]);
    const a = new THREE.Vector3(u.from[0], u.from[2], u.from[1]), way = new THREE.Vector3(u.to[0], u.to[2], u.to[1]).sub(a), across = new THREE.Vector3(-way.z, 0, way.x).normalize();
    for (const side of [-3, 3]) for (const up of [0.5, 2, 4.5]) {
      const eye = a.clone().addScaledVector(across, side).addScaledVector(way.clone().normalize(), -3);
      eye.y += up;
      expect(new THREE.Raycaster(eye, way.clone().normalize(), 0, length + 6).intersectObject(solid).length).toBe(0);
      const mid = a.clone().addScaledVector(way, 0.4).addScaledVector(across, side);
      expect(within(u, mid.x, mid.z).across).toBeCloseTo(side, 3);
      // a floor under it where it says, a ceiling over, walls either side
      const down = new THREE.Raycaster(mid.clone().setY(mid.y + up), new THREE.Vector3(0, -1, 0)).intersectObject(floor)[0];
      expect(down.point.y).toBeCloseTo(floorUnder([u], mid.x, mid.z)!.floor + 0.02, 2);
      const over = new THREE.Raycaster(mid.clone().setY(mid.y + up), new THREE.Vector3(0, 1, 0)).intersectObject(solid)[0];
      expect(over.distance).toBeLessThanOrEqual(u.headroom - up + 0.01);
      expect(over.distance).toBeGreaterThan(u.headroom - up - 0.31); // (a beam)
      for (const s of [-1, 1]) expect(new THREE.Raycaster(mid.clone().setY(mid.y + up), across.clone().multiplyScalar(s)).intersectObject(solid)[0].distance).toBeLessThan(8);
    }
    for (const g of [road, concrete, lights]) expect([...g.getAttribute("position").array].every(Number.isFinite)).toBe(true);
  }
});

test("a jump down there stops at its ceiling, however high you can jump", () => {
  const w = { pos: { x: 60, y: 50.5, z: 24 }, vy: 25 };
  let most = 0;
  for (let n = 0; n < 300; n++) {
    const was = { ...w.pos };
    w.vy -= 9.8 / 30;
    w.pos.y = Math.max(w.pos.y + w.vy / 30, floorOr(all, w.pos.x, w.pos.z, w.pos.y, 57));
    underCeiling(all, was, w);
    most = Math.max(most, w.pos.y);
  }
  expect(most).toBeGreaterThan(51.5);
  expect(most + 1.8).toBeLessThan(55.5);
  expect(w.pos.y).toBeCloseTo(50.5); // and you're back on its floor
  // on top of it, or nowhere near, you jump as ever
  for (const at of [{ x: 60, y: 57, z: 24 }, { x: 0, y: 50, z: 24 }]) {
    const free = { pos: { ...at, y: at.y + 9 }, vy: 5 };
    underCeiling(all, at, free);
    expect(free).toEqual({ pos: { ...at, y: at.y + 9 }, vy: 5 });
  }
});

test("it's faced, lined and lit, not bare: its scans, its lines, and lighter under each lamp than between", () => {
  const { road, concrete, lights } = underpassParts(U), dressed = [road, concrete];
  for (const g of dressed) {
    const n = g.getAttribute("position").count;
    expect(g.getAttribute("skin").count).toBe(n);
    expect(g.getAttribute("color").count).toBe(n);
    expect([...g.getAttribute("skin").array].filter((_, i) => i % 2 === 0).every((k) => k > 0)).toBe(true);
  }
  const p = road.getAttribute("position"), c = road.getAttribute("color");
  const lightAt = (x: number) => Math.max(...Array.from({ length: p.count }, (_, i) => (Math.abs(p.getX(i) - x) < 0.01 ? c.getX(i) : 0)));
  expect(lightAt(44)).toBeGreaterThan(lightAt(48) * 1.4);
  expect(lightAt(0)).toBeGreaterThan(lightAt(48) * 1.4); // (daylight at a mouth)
  expect(lights.getAttribute("position").count).toBe(2 * 12 * 60);
  // no hole in the road, from one side to the other, in front of a mouth or inside
  const under = new THREE.Mesh(road, new THREE.MeshBasicMaterial());
  for (const x of [-1, 30, 101]) for (let z = -7.9; z < 8; z += 0.13)
    if (x < 0 || x > 100 || Math.abs(z) > 0.2) expect(new THREE.Raycaster(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0)).intersectObject(under).length, `${x}, ${z}`).toBeGreaterThan(0);
  // (and the places the renderer lights it from are those)
  const box = new THREE.Box3().setFromBufferAttribute(lights.getAttribute("position") as THREE.BufferAttribute).translate(new THREE.Vector3(U.from[0], U.from[2], U.from[1])), at = underpassLamps(U);
  expect(at.length).toBe(24);
  for (const [x, z, y] of at) expect(box.containsPoint(new THREE.Vector3(x, y + 0.02, z))).toBe(true);
  // every face is turned to who's in it: from the middle of a carriageway, nothing seen from behind
  const group = underpassGroup(U);
  group.updateMatrixWorld(true);
  const eye = new THREE.Vector3(60, 52, 23), ray = new THREE.Raycaster();
  for (let k = 0; k < 200; k++) {
    const y = 1 - (2 * (k + 0.5)) / 200, r = Math.sqrt(1 - y * y), a = k * 2.399963;
    ray.set(eye, new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    const front = ray.intersectObject(group, true)[0];
    for (const part of group.children) ((part as THREE.Mesh).material as THREE.Material).side = THREE.DoubleSide;
    const any = ray.intersectObject(group, true)[0];
    for (const part of group.children) ((part as THREE.Mesh).material as THREE.Material).side = THREE.FrontSide;
    expect(front?.distance, `ray ${k}`).toBeCloseTo(any?.distance ?? NaN, 4);
  }
});

const unit = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };

test("a shot down there stops at its walls, the one down the middle and its ceiling, and goes out of either end", () => {
  const from = { x: 60, y: 52, z: 24 };
  const wall = insideHit(all, from, unit(0, 0, 1), 100)!;
  expect(wall.distance).toBeCloseTo(4);
  expect(wall.facing!.z).toBeCloseTo(-1);
  const middle = insideHit(all, from, unit(0, 0, -1), 100)!;
  expect(middle.distance).toBeCloseTo(3.8);
  expect(middle.facing!.z).toBeCloseTo(1);
  const over = insideHit(all, from, unit(0, 1, 0), 100)!;
  expect(over.distance).toBeCloseTo(3.5);
  expect(over.facing!.y).toBeCloseTo(-1);
  const along = insideHit(all, from, unit(1, 0.01, 0), 200)!;
  expect(along.distance).toBe(Infinity);
  expect(along.to).toBeCloseTo(50, 0);
  // from outside: in at a mouth, or into the end of the wall between; or nowhere near it
  expect(insideHit(all, { x: 0, y: 51.5, z: 24 }, unit(1, 0, 0.2), 100)!.distance).toBeCloseTo(20 * Math.hypot(1, 0.2));
  expect(insideHit(all, { x: 0, y: 51.5, z: 20 }, unit(1, 0, 0), 100)!.distance).toBeCloseTo(10);
  expect(insideHit(all, { x: 60, y: 60, z: 24 }, unit(0, -1, 0), 100)).toBeUndefined(); // (from on top: the lid)
  expect(insideHit(all, { x: 0, y: 60, z: 24 }, unit(1, 0, 0), 100)).toBeUndefined(); // (over it)
  expect(insideHit(all, { x: 60, y: 51, z: 60 }, unit(0, 0, -1), 100)).toBeUndefined(); // (into the bank)
});

test("a bullet in there makes its hole in the wall or the floor, whatever's on top", () => {
  const ground = (x: number, z: number, y?: number) => floorOr(all, x, z, y, 57), inside = createLevels(() => all).inside;
  const fired = (dir: ReturnType<typeof unit>) => firstHit({ x: 60, y: 52, z: 24 }, dir, 200, [], ground, undefined, undefined, undefined, inside);
  expect(fired(unit(0, 0, 1))).toMatchObject({ kind: "wall", facing: { z: -1 } });
  expect(fired(unit(0, 1, 0.1)).kind).toBe("wall");
  expect(fired(unit(0, 1, 0.1)).distance).toBeCloseTo(3.5 * Math.hypot(1, 0.1), 1); // (the ceiling itself, not short of it)
  const floor = fired(unit(0.5, -1, 0));
  expect(floor.kind).toBe("ground");
  expect(52 - floor.distance * -unit(0.5, -1, 0).y).toBeCloseTo(50.5, 1);
  expect(firstHit({ x: 60, y: 62, z: 24 }, unit(0, -1, 0), 200, [], ground, undefined, undefined, undefined, inside).distance).toBeCloseTo(5, 1); // (from above, the road on top)
  // somebody on the far side of the wall between is safe
  expect(firstHit({ x: 60, y: 51.5, z: 24 }, unit(0, 0, -1), 200, [{ x: 60, y: 50.5, z: 16 }], ground, undefined, undefined, undefined, inside).kind).toBe("wall");
});

test("who came in at a mouth is down in it, and who came over from the side is on top", () => {
  const l = createLevels(() => all), a = {}, b = {}, c = {};
  for (let x = 5; x < 60; x += 0.2) l.below(a, x, 24);
  expect(l.below(a, 60, 24)).toBe(true);
  expect(l.floor(a, 60, 24, 57)).toBeCloseTo(50.5);
  for (let z = 35; z > 24; z -= 0.2) l.below(b, 60, z);
  expect(l.below(b, 60, 24)).toBe(false);
  expect(l.floor(b, 60, 24, 57)).toBe(57);
  expect(l.below(c, 60, 24)).toBe(false); // (put there)
  for (let x = 60; x < 120; x += 0.2) l.below(a, x, 24);
  expect(l.below(a, 120, 24)).toBe(false);
});

test("whoever's after you comes round by a mouth: down to you, out after you, and round the wall between", () => {
  const go = (from: [number, number], start: boolean, to: { x: number; z: number }, toBelow: boolean) => {
    const l = createLevels(() => all), who = {}, at = { x: from[0], z: from[1] };
    if (start) for (let x = 5; x < from[0]; x += 0.2) l.below(who, x, from[1]);
    expect(l.below(who, at.x, at.z)).toBe(start);
    for (let n = 0; n < 4000; n++) {
      if (Math.hypot(at.x - to.x, at.z - to.z) < 1 && l.below(who, at.x, at.z) === toBelow) return n / 20;
      const w = l.way(who, at.x, at.z, to, toBelow), d = Math.hypot(w.x - at.x, w.z - at.z), s = Math.min(0.25, d);
      if (d < 1e-6) return Infinity;
      const next = { x: at.x + ((w.x - at.x) / d) * s, z: at.z + ((w.z - at.z) / d) * s };
      Object.assign(at, l.kept(who, next.x, next.z, 0.5) ?? next);
    }
    return Infinity;
  };
  const you = { x: 40, z: 24 };
  expect(go([60, 40], false, you, true)).toBeLessThan(60); // from the bank
  expect(go([40, 24], false, you, true)).toBeLessThan(60); // from right on top of you
  expect(go([60, 16], true, you, true)).toBeLessThan(80); // from the other side of the wall
  expect(go([60, 24], true, { x: 60, z: 45 }, false)).toBeLessThan(80); // out after you
  expect(go([60, 24], true, { x: 50, z: 22 }, false)).toBeLessThan(80); // and up on top
  expect(go([9, 24], false, { x: 60, z: 45 }, false)).toBeLessThan(15); // from just outside: not back in
  expect(go([6, 24], false, { x: -20, z: 30 }, false)).toBeLessThan(6); // and straight to you, out on the road
  expect(go([-20, 21], false, you, true)).toBeLessThan(60);
});

test("the free camera flies in at a mouth, stays in there however it's steered, and out of the far end", () => {
  for (const step of [0.3, 3]) for (const [side, vy] of [[0, 0], [0.4, 0.5], [-0.4, -0.5]]) {
    const p = { x: -10, y: 53, z: 24 };
    let inside = 0;
    for (let n = 0; n < 600 && p.x < 125; n++) {
      const was = { ...p };
      p.x += step;
      p.z += p.x > 12 && p.x < 100 ? side * step : 0;
      p.y += p.x > 12 && p.x < 100 ? vy * step : 0;
      if (!flyIn(all, was, p, 1.7)) p.y = Math.max(p.y, floorOr(all, p.x, p.z, Math.max(was.y, p.y), p.x < 10 ? 50 : p.x > 110 ? 51 : 57) + 1.7);
      else {
        inside++;
        const { floor, ceiling } = floorUnder(all, p.x, p.z)!;
        expect(p.y).toBeGreaterThan(floor + 1.6);
        expect(p.y).toBeLessThan(ceiling - 0.4);
        expect(p.z).toBeGreaterThan(20.4); // (its own side of the wall between)
        expect(p.z).toBeLessThan(27.8);
      }
    }
    expect(inside).toBeGreaterThan(90 / step);
    expect(p.y).toBeLessThan(57);
  }
  // over the top, or down onto the road above, it's not in it
  expect(flyIn(all, { x: 0, y: 60, z: 24 }, { x: 20, y: 60, z: 24 }, 1.7)).toBe(false);
  expect(flyIn(all, { x: 60, y: 59, z: 24 }, { x: 60, y: 54, z: 24 }, 1.7)).toBe(false);
  expect(flyIn(all, { x: 60, y: 57, z: 40 }, { x: 60, y: 53, z: 26 }, 1.7)).toBe(false); // (nor through its side)
});
