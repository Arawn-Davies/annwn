import { afterEach, describe, expect, it } from "vitest";
import type * as THREE from "three";
import { LANDMARK_MODELS } from "./landmarks";
import { FRONT_SPEED, MILE, NUKE_RADIUS, clearDevastation, devastate, devastated, devastation, healDevastation, HEALS, parseDevastation, restoreDevastation, passes, restoreWaste, rubble, rubbleTop, savedWaste, setWasteGround, stepDevastation, wasteData, wasteKind, WASTE } from "./devastation";
import { buildObstacleIndex, buildTopIndex, insideAny, topUnder } from "./obstacles";
import { isRuined } from "./ruins";
import { parseSave } from "../save";
import { DEFAULT_REGION } from "../region/active";

afterEach(clearDevastation);

describe("what a nuclear bomb has laid waste", () => {
  it("is twenty-five miles across from the middle, whatever way", () => {
    expect(NUKE_RADIUS).toBeCloseTo(25 * 1609.344, 0);
  });

  it("is reached by the front as it travels, not all at once", () => {
    devastate(1000, -2000);
    expect(devastated(1000, -1000)).toBe(false);
    stepDevastation(0.5);
    expect(devastated(1000, -2000 + FRONT_SPEED * 0.4)).toBe(true);
    expect(devastated(1000, -2000 + FRONT_SPEED * 0.6)).toBe(false);
  });

  it("stops at its edge", () => {
    devastate(0, 0);
    stepDevastation(1000);
    expect(devastated(NUKE_RADIUS - 1, 0)).toBe(true);
    expect(devastated(NUKE_RADIUS + 1, 0)).toBe(false);
    expect(stepDevastation(1)).toBe(false);
  });

  it("says while a front is still going out", () => {
    expect(stepDevastation(1)).toBe(false);
    devastate(0, 0);
    expect(stepDevastation(1)).toBe(true);
  });

  it("adds up over more than one", () => {
    devastate(0, 0);
    devastate(200000, 0);
    stepDevastation(1000);
    expect(devastated(0, 0) && devastated(200000, 0)).toBe(true);
    expect(devastated(100000, 0)).toBe(false);
  });

  it("is kept in a saved game, the front as far as it had got", () => {
    devastate(10, 20);
    stepDevastation(2);
    const kept = JSON.parse(JSON.stringify(devastation()));
    clearDevastation();
    expect(devastated(10, 20)).toBe(false);
    restoreDevastation(parseDevastation(kept));
    expect(devastated(10, 20 + FRONT_SPEED)).toBe(true);
    expect(devastated(10, 20 + FRONT_SPEED * 3)).toBe(false);
    stepDevastation(2);
    expect(devastated(10, 20 + FRONT_SPEED * 3)).toBe(true);
  });

  it("leaves out what isn't one, and an old save has none", () => {
    expect(parseDevastation(undefined)).toEqual([]);
    expect(parseDevastation("x")).toEqual([]);
    expect(parseDevastation([null, { x: 1, z: 2 }, { x: 1, z: "2", r: 3, reach: 1 }, { x: 1, z: 2, r: -3, reach: 1 }, { x: 1, z: 2, r: 9e9, reach: 9e9 }])).toEqual([{ x: 1, z: 2, r: 100 * MILE, reach: 100 * MILE }]);
  });

  it("keeps each region's own, for the saved game", () => {
    restoreWaste({ leicestershire: [{ x: 5, z: 5, r: 100, reach: 100 }] }, "ardudwy");
    expect(devastated(5, 5)).toBe(false);
    expect(savedWaste("ardudwy")).toEqual({ leicestershire: [{ x: 5, z: 5, r: 100, reach: 100 }] });
    devastate(0, 0);
    expect(Object.keys(savedWaste("ardudwy")!)).toEqual(["leicestershire", "ardudwy"]);
    restoreWaste(undefined, "ardudwy");
    expect(savedWaste("ardudwy")).toBeUndefined();
  });

  it("is read from a saved game, and a damaged one left out", () => {
    const save = { version: 1, mode: "walk", camera: { x: 0, y: 0, z: 0 }, walker: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, health: 100, wanted: 0, weapon: 1 };
    expect(parseSave(JSON.stringify(save))!.waste).toBeUndefined();
    const here = { x: 1, z: 2, r: 300, reach: 300 };
    expect(parseSave(JSON.stringify({ ...save, waste: { [DEFAULT_REGION]: [here, { x: "a" }], nowhere: [here] } }))!.waste).toEqual({ [DEFAULT_REGION]: [here] });
    expect(parseSave(JSON.stringify({ ...save, waste: 7 }))!.waste).toBeUndefined();
  });

  it("has the buildings down: no way in, nothing in your way, and your feet on the rubble", () => {
    const f = [0, 0, 10, 0, 10, 10, 0, 10], index = buildObstacleIndex([f], 64), tops = buildTopIndex([f], [30], 64);
    setWasteGround(() => 12);
    expect(insideAny(5, 5, index)).toBe(true);
    expect(topUnder(5, 5, 30, tops)).toBe(30);
    devastate(0, 0);
    stepDevastation(1);
    expect(isRuined({ id: 1, points: f })).toBe(true);
    expect(insideAny(5, 5, index)).toBe(false);
    expect(topUnder(5, 5, 12.4, tops)).toBeCloseTo(12 + rubble(5, 5), 9);
    expect(rubbleTop(5, 5) - 12).toBeGreaterThan(0.25);
    expect(rubbleTop(5, 5) - 12).toBeLessThan(0.7);
  });

  it("tells the shaders where, and nothing when there's none", () => {
    expect(wasteData()).toBeUndefined();
    devastate(7, 8, 100);
    stepDevastation(0.05);
    expect([...wasteData()!]).toEqual([7, 8, 50, 100]);
  });

  it("counts one as past you only when it's been over what's round about you too", () => {
    devastate(0, 0);
    stepDevastation(0.2);
    expect(passes(100, 0)).toBe(0);
    stepDevastation(0.4);
    expect(passes(100, 0)).toBe(1);
  });

  it("presses buildings and walls, blows over trees, scorches the ground, and leaves bridges and water be", () => {
    for (const n of ["buildings:walls", "buildings:far:3", "structure:castle", "structure-towers:a", "barriers:hedge", "walls", "vegetation:bushes:1"]) expect(wasteKind(n), n).toBe(WASTE.pressed);
    expect(wasteKind("vegetation:trees:2")).toBe(WASTE.tree);
    for (const n of ["tile:3_4", "backdrop", "roads:tarmac"]) expect(wasteKind(n), n).toBe(WASTE.scorched);
    for (const n of ["bridges", "water", "floodlights:lamp", ""]) expect(wasteKind(n), n).toBe(WASTE.none);
  });

  it("brings a landmark down, every piece of its model as the maps have them named", () => {
    for (const [model, make] of Object.entries(LANDMARK_MODELS)) {
      const o = make();
      o.name = `landmark:${model}`;
      o.traverse((m) => {
        const name = m.name || m.parent?.name || ""; // (as ports/core/js/capture.js names it)
        if ((m as THREE.Mesh).isMesh) expect(wasteKind(name), `${model}: ${name}`).toBe(WASTE.pressed);
      });
    }
  });

  it("lays out afresh what's round a small one once it stops, inside it or just outside", () => {
    devastate(0, 0, 160);
    expect(passes(0, 0)).toBe(0);
    stepDevastation(1);
    expect([passes(0, 0), passes(300, 0), passes(900, 0)]).toEqual([1, 1, 0]);
  });

  it("can be put back: all of it together, in a few seconds, and then nothing's been laid waste", () => {
    expect(healDevastation()).toBe(false);
    devastate(0, 0);
    stepDevastation(1000);
    expect(wasteData()![3]).toBeCloseTo(NUKE_RADIUS, 0);
    expect(healDevastation()).toBe(true);
    expect(stepDevastation(HEALS / 2)).toBe(false); // (no front going out)
    expect(devastated(100, 0)).toBe(true); // (nothing to walk into, till it's stood up again)
    expect(wasteData()![3]).toBeCloseTo(-0.5); // (for the shaders: half of it left to go, wherever it is)
    stepDevastation(HEALS);
    expect(devastated(100, 0)).toBe(false);
    expect(devastation()).toEqual([]);
    expect(wasteData()).toBeUndefined();
  });

  it("isn't in a game saved while it's being put back", () => {
    devastate(0, 0);
    stepDevastation(3);
    healDevastation();
    stepDevastation(1);
    expect(savedWaste("here")).toBeUndefined();
  });

  it("stops a front that's still going out, but not another that goes off after", () => {
    devastate(0, 0);
    stepDevastation(2);
    healDevastation();
    devastate(90000, 0);
    stepDevastation(HEALS + 1);
    expect(devastation()).toHaveLength(1);
    expect(devastated(90000, 0) && !devastated(0, 0)).toBe(true);
  });
});
