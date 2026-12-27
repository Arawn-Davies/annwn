/**
 * Bullet holes: where a shot lands on a building, the ground or a vehicle, a dark hole in a chipped ring that stays a while. One
 * instanced mesh, so they're all a single draw, and a pool: past `most` of them the oldest is used again. One in
 * a vehicle goes with it; else they don't move, and the ports are sent them again only when something has changed
 * (`userData.still`: port.ts moversFrame).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Shootable } from "./hitShape";
import type { Weapon } from "./weapons";

const LASTS = 180; // seconds
const OFF = 0.02; // metres out from what it's in, clear of it
const HOLE = 0.022, CHIPPED = 0.05; // metres across the middle, half: bigger than life, to be seen from across a street
const SIDES = 9;

/** Facing along Z: the chipped ring, its edge ragged, and the hole a hair in front of it. */
function shape(): THREE.BufferGeometry {
  const disc = (r: number, z: number, shade: number, ragged: number) => {
    const g = new THREE.CircleGeometry(r, SIDES).translate(0, 0, z), p = g.getAttribute("position");
    for (let i = 1; i < p.count; i++) {
      const k = 1 - ragged * ((((i - 1) % SIDES) * 5) % 4) / 3; // (the last corner is the first again: the same)
      p.setXY(i, p.getX(i) * k, p.getY(i) * k);
    }
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(shade), 3));
    return g;
  };
  return mergeGeometries([disc(CHIPPED, 0, 0.3, 0.45), disc(HOLE, 0.004, 0.01, 0.2)])!;
}

type V3 = { x: number; y: number; z: number };
type Hole = { matrix: THREE.Matrix4; until: number; on?: { ride: Ride; local: THREE.Matrix4 } };
/** A vehicle with holes in it, and where it was when they were last put on it. */
type Ride = { matrix(): THREE.Matrix4 | undefined; was: THREE.Matrix4 };

/** How big a hole `w` makes, against a pistol's; 0: none (nothing with a bullet). */
export function boreOf(w: Weapon): number {
  if (!w.magazine || w.round || w.id === "stun_gun" || w.id === "flare_gun") return 0;
  if (w.pellets) return 0.6;
  if (!w.loud) return 0.5;
  return w.slot === "rifle" || w.slot === "heavy" ? (w.damage >= 150 ? 1.7 : 1.25) : w.damage >= 50 ? 1.2 : 1;
}

export function bulletHoles(add: (o: THREE.Object3D) => void, most = 256) {
  const mesh = new THREE.InstancedMesh(shape(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), most);
  mesh.name = "bullet holes";
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.userData.still = true;
  mesh.userData.cullRadius = 1e9;
  add(mesh);
  let holes: Hole[] = []; // the oldest first
  const rides = new Map<object, Ride>();
  const at = new THREE.Vector3(), out = new THREE.Vector3(), size = new THREE.Vector3();
  const FRONT = new THREE.Vector3(0, 0, 1), turn = new THREE.Quaternion(), roll = new THREE.Quaternion();
  const show = () => {
    holes.forEach((h, i) => mesh.setMatrixAt(i, h.matrix));
    mesh.count = holes.length;
    mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    /** One at `place`, in a surface facing `normal` (a unit vector), `scale` times the usual size; in `vehicle`, going with it. */
    mark(place: V3, normal: V3, now: number, scale = 1, vehicle?: Shootable) {
      const from = vehicle && (vehicle.rides ?? vehicle.matrix)();
      if (vehicle && !from) return;
      out.set(normal.x, normal.y, normal.z);
      at.set(place.x, place.y, place.z).addScaledVector(out, OFF);
      turn.setFromUnitVectors(FRONT, out).multiply(roll.setFromAxisAngle(FRONT, (place.x * 7 + place.y * 11 + place.z * 13) % (Math.PI * 2)));
      if (holes.length >= most) holes.shift();
      const hole: Hole = { matrix: new THREE.Matrix4().compose(at, turn, size.setScalar(scale)), until: now + LASTS };
      if (vehicle && from) {
        const ride = rides.get(vehicle.key) ?? { matrix: vehicle.rides ?? vehicle.matrix, was: from.clone() };
        rides.set(vehicle.key, ride);
        hole.on = { ride, local: from.clone().invert().multiply(hole.matrix) };
      }
      holes.push(hole);
      show();
    },
    /** The old ones gone, and those in a vehicle where it is now: once it's been moved, each frame. */
    update(now: number) {
      if (!holes.length) return;
      let changed = false;
      for (const [key, ride] of rides) {
        const m = ride.matrix(), mine = holes.filter((h) => h.on?.ride === ride);
        if (!m || !mine.length) {
          rides.delete(key);
          if (mine.length) holes = holes.filter((h) => h.on?.ride !== ride);
          changed ||= !!mine.length;
        } else if (!m.equals(ride.was)) {
          ride.was.copy(m);
          for (const h of mine) h.matrix.multiplyMatrices(m, h.on!.local);
          changed = true;
        }
      }
      if (holes.length && holes[0].until <= now) {
        holes = holes.filter((h) => h.until > now);
        changed = true;
      }
      if (changed) show();
    },
    clear() {
      if (!holes.length) return;
      holes = [];
      rides.clear();
      show();
    },
  };
}
