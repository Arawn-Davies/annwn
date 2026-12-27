import * as THREE from "three";
import { expect, test } from "vitest";
import { buildHumanFigure, FIGURE_SCALE } from "../npc/human";
import { BIKE_SEAT, riderTargets, turnBike } from "./bikeMesh";
import { BMX_BARS, buildBmxMesh } from "./bmxMesh";

test("it stands on the ground, smaller than a bicycle, and parked it's one draw", () => {
  const bike = buildBmxMesh(), box = new THREE.Box3().setFromObject(bike);
  expect(bike.scale.x).toBeCloseTo(FIGURE_SCALE, 6);
  expect(box.min.y).toBeCloseTo(0, 1);
  expect(box.max.y / FIGURE_SCALE).toBeLessThan(1.05);
  expect(bike.children.length).toBe(1);
});

test("its rider stands on the pedals all the way round, hands on the bars", () => {
  const holder = new THREE.Group(), bike = buildBmxMesh(0xd81e5b, true), rider = buildHumanFigure(4242);
  rider.group.position.set(0, BIKE_SEAT.y, BIKE_SEAT.z);
  holder.add(bike, rider.group);
  const at = (o: THREE.Object3D, local = new THREE.Vector3()) => o.localToWorld(local.clone());
  for (let k = 0; k < 8; k++) {
    const crank = (k / 8) * Math.PI * 2;
    turnBike(bike, crank, 0);
    rider.ride(riderTargets(crank, BMX_BARS));
    holder.updateMatrixWorld(true);
    for (const side of ["left", "right"]) {
      const foot = at(holder.getObjectByName(`${side}Shin`)!.parent!, new THREE.Vector3(0, -0.45, 0));
      expect(foot.distanceTo(at(bike.getObjectByName(`pedal:${side}`)!)), side).toBeLessThan(0.03);
      const hand = at(holder.getObjectByName(`${side}Arm`)!.parent!, new THREE.Vector3(0, -0.64, 0));
      expect(Math.abs(hand.y - at(bike.getObjectByName("bars")!).y), side).toBeLessThan(0.05);
    }
  }
});
