import * as THREE from "three";
import { expect, test } from "vitest";
import { WEAPONS } from "./weapons";
import { buildWeaponMesh, muzzleOf, weaponGeometry } from "./weaponMesh";

const guns = WEAPONS.filter((w) => w.slot !== "melee" && !["grenade", "petrol_bomb", "mine"].includes(w.id));
const boxOf = (id: string) => new THREE.Box3().setFromObject(buildWeaponMesh(id)!);

test("every weapon but bare fists has a model to hold", () => {
  for (const w of WEAPONS) {
    const m = buildWeaponMesh(w.id);
    if (w.id === "fists") expect(m).toBeUndefined();
    else {
      expect(m, w.id).toBeDefined();
      expect(m!.name).toBe(`weapon:${w.id}`);
      const size = boxOf(w.id).getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y, size.z), w.id).toBeGreaterThan(0.1);
      expect(Math.max(size.x, size.y, size.z), w.id).toBeLessThan(1.3);
    }
  }
});

test("no two look alike, and none's only a few boxes", () => {
  const seen = new Set<string>();
  for (const w of WEAPONS) {
    if (w.id === "fists") continue;
    const g = weaponGeometry(w.id)!, points = g.getAttribute("position");
    expect(points.count / 3, w.id).toBeGreaterThan(90);
    expect(points.count / 3, w.id).toBeLessThan(6000);
    const colours = new Set<string>(), c = g.getAttribute("color");
    for (let i = 0; i < c.count; i++) colours.add([c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(3)).join());
    expect(colours.size, w.id).toBeGreaterThan(1);
    for (const a of [points, g.getAttribute("normal")]) for (const v of a.array) if (!Number.isFinite(v)) throw new Error(`${w.id}: ${v}`);
    const size = boxOf(w.id).getSize(new THREE.Vector3());
    seen.add([points.count, ...size.toArray().map((v) => v.toFixed(3))].join());
  }
  expect(seen.size).toBe(WEAPONS.length - 1);
});

test("a gun's barrel goes forward from the hand and its grip's in it; a club goes down from it", () => {
  for (const { id } of guns) {
    const b = boxOf(id);
    expect(-b.min.z, id).toBeGreaterThan(0.08);
    expect(b.min.y, id).toBeLessThan(-0.03);
    expect(b.max.y, id).toBeGreaterThan(0.03);
    expect(Math.max(-b.min.x, b.max.x), id).toBeLessThan(0.2);
  }
  for (const { id } of WEAPONS.filter((w) => w.slot === "melee" && w.id !== "fists")) expect(boxOf(id).min.y, id).toBeLessThan(-0.12);
});

test("they're one or two pieces to draw, whatever they're made of, and what's shared isn't made twice", () => {
  for (const w of WEAPONS) {
    const a = buildWeaponMesh(w.id), b = buildWeaponMesh(w.id);
    if (!a || !b) continue;
    expect(a.children.length, w.id).toBeLessThan(3);
    expect(a).not.toBe(b);
    expect((a.children[0] as THREE.Mesh).geometry).toBe((b.children[0] as THREE.Mesh).geometry);
  }
});

test("what's held in both hands says so, and where the other hand goes: along the barrel, ahead of the first", () => {
  for (const { id, slot } of guns) {
    const fore = buildWeaponMesh(id)!.userData.fore as number | undefined;
    if (slot === "pistol" || id === "machine_pistol" || id === "sawn_off") expect(fore, id).toBeUndefined();
    else expect(fore, id).toBeGreaterThan(0.1);
  }
});

test("a gun knows where its barrel ends, wherever it's held", () => {
  for (const w of guns) {
    const gun = buildWeaponMesh(w.id)!, box = boxOf(w.id), hand = new THREE.Group(), you = new THREE.Group();
    const here = muzzleOf(gun)!;
    expect(here.z, w.id).toBeCloseTo(box.min.z, 1);
    expect(here.x, w.id).toBeGreaterThanOrEqual(box.min.x);
    expect(here.x, w.id).toBeLessThanOrEqual(box.max.x);
    you.add(hand.add(gun));
    you.position.set(100, 5, 200);
    hand.rotation.y = Math.PI / 2; // (pointing west)
    expect(muzzleOf(you)!.distanceTo(new THREE.Vector3(100 + here.z, 5 + here.y, 200 - here.x)), w.id).toBeLessThan(1e-3);
  }
  expect(muzzleOf(new THREE.Group())).toBeUndefined();
  expect(muzzleOf(buildWeaponMesh("cricket_bat")!)).toBeUndefined();
});
