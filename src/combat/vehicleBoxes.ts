/** The vehicles about, as a bullet meets them (rays.ts HitBox): the same for both games. */
import * as THREE from "three";
import type { Vehicle } from "../npc/traffic";
import type { TrafficPose } from "../npc/trafficSystem";
import { CAR_KINDS, type CarKind, sizeOf } from "../player/carKinds";
import { vehicleShape } from "../player/plainVehicle";
import { type HitShape, hitShape } from "./hitShape";
import type { Unit } from "./pursuit";
import type { HitBox } from "./rays";

const heightOf = (kind: CarKind): number => (CAR_KINDS[kind].own ? 3.4 : 1.6 * CAR_KINDS[kind].scale[1]);

let family: HitShape | undefined;
/** The traffic: one instanced mesh, so each is found by its place in it. */
export function trafficBoxes(t: { vehicles: Vehicle[]; poses(): TrafficPose[]; meshes: THREE.InstancedMesh[] }): HitBox[] {
  const shape = () => (family ??= hitShape(t.meshes.slice(0, 3).map(({ geometry }) => ({ geometry }))));
  return t.poses().flatMap((p, i) => {
    const v = t.vehicles[i];
    if (!v) return [];
    const [w, h, l] = CAR_KINDS[v.kind ?? "hatchback"].scale;
    return [{ x: p.x, y: v.y ?? 0, z: p.z, heading: p.heading, length: 4.3 * l, width: 1.8 * w, height: 1.6 * h, key: v, shape, place: () => {
      const k = t.vehicles.indexOf(v), m = new THREE.Matrix4();
      if (k < 0) return undefined;
      t.meshes[0].getMatrixAt(k, m);
      return m;
    } }];
  });
}

/** What's after you by road. */
export const unitBoxes = (units: readonly Unit[]): HitBox[] =>
  units.map((u) => ({ x: u.x, y: u.y, z: u.z, heading: u.heading, ...sizeOf(u.kind), height: heightOf(u.kind), mesh: u.drawn.mesh, shape: () => vehicleShape(u.kind) }));

/** The buses and coaches out on their rounds. */
export const coachBoxes = (coaches: readonly { mesh: THREE.Object3D; bus?: boolean; done?: boolean }[]): HitBox[] =>
  coaches.flatMap((c) => {
    if (c.done || !c.mesh.visible) return [];
    const kind = c.bus ? "bus" : "coach", { x, y, z } = c.mesh.position;
    return [{ x, y, z, heading: c.mesh.rotation.y, ...sizeOf(kind), height: heightOf(kind), key: c, shape: () => vehicleShape(kind), place: () => {
      if (c.done) return undefined;
      c.mesh.updateWorldMatrix(true, false);
      return c.mesh.matrixWorld;
    } }];
  });

/** Your own car, stood there: `still` whether `mesh` is still it (not the bike you've got on, or the next car you took). */
export const carBox = (car: { x: number; y: number; z: number; heading: number }, kind: CarKind, mesh: THREE.Object3D, still: () => boolean): HitBox =>
  ({ x: car.x, y: car.y, z: car.z, heading: car.heading, ...sizeOf(kind), height: heightOf(kind), key: car, shape: () => vehicleShape(kind), place: () => {
    if (!still()) return undefined;
    mesh.updateWorldMatrix(true, false);
    return mesh.matrixWorld;
  } });
