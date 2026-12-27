/**
 * Bullet holes: where a shot lands on a building or the ground, a dark hole in a chipped ring that stays a while. One
 * instanced mesh, so they're all a single draw, and a pool: past `most` of them the oldest is used again. They don't
 * move, so the ports are sent them again only when there's a new one or one goes (`userData.still`: port.ts moversFrame).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const LASTS = 180; // seconds
const OFF = 0.02; // metres out from what it's in, clear of it
const HOLE = 0.045, CHIPPED = 0.095; // metres across the middle, half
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
type Hole = { matrix: THREE.Matrix4; until: number };

export function bulletHoles(add: (o: THREE.Object3D) => void, most = 128) {
  const mesh = new THREE.InstancedMesh(shape(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), most);
  mesh.name = "bullet holes";
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.userData.still = true;
  mesh.userData.cullRadius = 1e9;
  add(mesh);
  let holes: Hole[] = []; // the oldest first
  const at = new THREE.Vector3(), out = new THREE.Vector3(), size = new THREE.Vector3();
  const FRONT = new THREE.Vector3(0, 0, 1), turn = new THREE.Quaternion(), roll = new THREE.Quaternion();
  const show = () => {
    holes.forEach((h, i) => mesh.setMatrixAt(i, h.matrix));
    mesh.count = holes.length;
    mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    /** One at `place`, in a surface facing `normal` (a unit vector), `scale` times the usual size. */
    mark(place: V3, normal: V3, now: number, scale = 1) {
      out.set(normal.x, normal.y, normal.z);
      at.set(place.x, place.y, place.z).addScaledVector(out, OFF);
      turn.setFromUnitVectors(FRONT, out).multiply(roll.setFromAxisAngle(FRONT, (place.x * 7 + place.y * 11 + place.z * 13) % (Math.PI * 2)));
      if (holes.length >= most) holes.shift();
      holes.push({ matrix: new THREE.Matrix4().compose(at, turn, size.setScalar(scale)), until: now + LASTS });
      show();
    },
    /** The old ones gone. */
    update(now: number) {
      if (!holes.length || holes[0].until > now) return;
      holes = holes.filter((h) => h.until > now);
      show();
    },
    clear() {
      if (!holes.length) return;
      holes = [];
      show();
    },
  };
}

const REACH = 0.3; // metres either way the ground's slope is taken over
/** Which way ground of `height` faces at (x, z). */
export function groundFacing(height: (x: number, z: number) => number, x: number, z: number): V3 {
  const dx = height(x - REACH, z) - height(x + REACH, z), dz = height(x, z - REACH) - height(x, z + REACH), up = 2 * REACH;
  const l = Math.hypot(dx, up, dz);
  return { x: dx / l, y: up / l, z: dz / l };
}
