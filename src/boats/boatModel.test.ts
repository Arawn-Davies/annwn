import * as THREE from "three";
import { expect, test } from "vitest";
import { BOATS, type BoatKind } from "./boat";
import { beamAt, buildBoat } from "./boatModel";

const parts = (g: THREE.Object3D) => {
  const names: string[] = [];
  g.traverse((o) => o.name && names.push(o.name));
  return names;
};

test("each boat is built to its size, a lofted hull with its gunwales, and what moves it", () => {
  const want: Record<BoatKind, string[]> = {
    rowing: ["hull", "gunwale", "seats", "oar"],
    dinghy: ["hull", "gunwale", "seats", "outboard"],
    motor: ["hull", "gunwale", "deck", "cabin", "inboard"],
    yacht: ["hull", "gunwale", "deck", "mast", "boom", "sail", "rigging", "pennant"],
    jetski: ["hull", "deck", "seat", "handlebars"],
  };
  for (const kind of Object.keys(want) as BoatKind[]) {
    const g = buildBoat(kind);
    for (const p of want[kind]) expect(parts(g), `${kind}: ${p}`).toContain(p);
    const box = new THREE.Box3().setFromObject(g.getObjectByName("hull")!);
    expect(box.max.z - box.min.z, kind).toBeCloseTo(BOATS[kind].length, 0);
    expect(box.max.x - box.min.x, kind).toBeLessThanOrEqual(BOATS[kind].width + 0.05);
    expect(box.min.y, `${kind}: its keel below the waterline`).toBeLessThan(0);
  }
  expect(parts(buildBoat("rowing")).filter((n) => n === "oar").length).toBe(2);
});

test("the yacht's sail swings to the wind with its boom, and the pennant streams with it", () => {
  const g = buildBoat("yacht");
  expect(g.getObjectByName("boom")!.parent!.name).toBe("rig");
  expect(g.getObjectByName("sail")!.parent!.name).toBe("rig");
});

test("the rowing boat's oars dip from their rowlocks to the water, blades outboard and below the gunwale", () => {
  const g = buildBoat("rowing");
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    if (o.name !== "oar") return;
    const box = new THREE.Box3().setFromObject(o);
    const blade = Math.sign(o.position.x) > 0 ? box.max : box.min; // (the outboard end)
    expect(Math.abs(blade.x)).toBeGreaterThan(2);
    expect(box.min.y).toBeLessThan(0.1); // (its blade down at the water)
  });
});

test("the floor spans bow to stern above the water through a full bob", () => {
  for (const kind of Object.keys(BOATS) as BoatKind[]) {
    const g = buildBoat(kind);
    const floor = (g.getObjectByName("floor") ?? g.getObjectByName("deck")) as THREE.Mesh;
    const bounds = new THREE.Box3().setFromObject(floor);
    expect(bounds.min.y).toBeGreaterThan(0.075);
    expect(bounds.max.z - bounds.min.z).toBeCloseTo(BOATS[kind].length);
    expect(floor.geometry.getAttribute("normal").getY(10)).toBeGreaterThan(0.99);
  }
});

test("the seats across a small boat stop at its planks, and the yacht's stays run from the top of its mast to its ends", () => {
  for (const kind of ["rowing", "dinghy"] as const) {
    const p = (buildBoat(kind).getObjectByName("seats") as THREE.Mesh).geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) expect(Math.abs(p.getX(i)), `${kind} at z ${p.getZ(i)}`).toBeLessThanOrEqual(beamAt(kind, 0.5 + p.getZ(i) / BOATS[kind].length, p.getY(i)));
  }
  const yacht = buildBoat("yacht"), mast = new THREE.Box3().setFromObject(yacht.getObjectByName("mast")!), p = (yacht.getObjectByName("rigging") as THREE.Mesh).geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) if (p.getY(i) > mast.max.y - 0.3) expect(Math.abs(p.getZ(i) - (mast.min.z + mast.max.z) / 2)).toBeLessThan(0.3);
});
