/**
 * Bullets you can see: each shot's drawn flying from the gun to where it went. Only for show: what it hit was settled when
 * the trigger was pulled (session.ts). One mesh of copies, so the web game and the native ports both draw it (a line, as
 * the shots were, the ports don't draw at all).
 */
import * as THREE from "three";

/** m/s: a third of a rifle's, or it'd cross the street between two frames. */
export const BULLET_SPEED = 260;
/** Seconds in the air at the least, however near what it hits is: a frame or two at 30 a second. */
const LEAST = 0.07;
/** Metres: the glowing length behind its nose, and how thick it is; and its thickness for each metre from your eye, so one
 * a street away's still a pixel or two. */
const STREAK = 2.4, THICK = 0.022, FAR_THICK = 0.0011;
const MOST = 96;

type Point = { x: number; y: number; z: number };
type Flight = { from: THREE.Vector3; way: THREE.Quaternion; along: THREE.Vector3; far: number; speed: number; at: number };

export function createBulletFlight(scene: THREE.Object3D) {
  // (its nose at the middle, its tail behind it along -z, a metre long till it's stretched)
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.15, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: 0xffdf9a }), MOST);
  mesh.name = "bullets";
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.userData.cullRadius = 1e9; // (the port's movers: never left out as a whole)
  scene.add(mesh);
  const flights: Flight[] = [];
  const nose = new THREE.Vector3(), size = new THREE.Vector3(), one = new THREE.Matrix4(), AHEAD = new THREE.Vector3(0, 0, 1);
  return {
    mesh,
    /** One fired, at `now` (seconds), from `from` to where it stops. */
    fire(from: Point, to: Point, now: number) {
      const start = new THREE.Vector3(from.x, from.y, from.z), along = new THREE.Vector3(to.x, to.y, to.z).sub(start), far = along.length();
      if (!(far > 0.05)) return;
      along.divideScalar(far);
      if (flights.length >= MOST) flights.shift();
      flights.push({ from: start, way: new THREE.Quaternion().setFromUnitVectors(AHEAD, along), along, far, speed: Math.min(BULLET_SPEED, far / LEAST), at: now });
    },
    /** Each frame: where they've all got to, seen from `eye`. */
    update(now: number, eye: Point) {
      let n = 0;
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i], gone = (now - f.at) * f.speed;
        // (seen on its last frame where it stops; its tail never sticks out behind the gun)
        if (gone >= f.far + STREAK || gone < 0) {
          flights.splice(i, 1);
          continue;
        }
        const head = Math.min(gone, f.far), tail = Math.max(0, gone - STREAK);
        nose.copy(f.from).addScaledVector(f.along, head);
        const thick = Math.max(THICK, FAR_THICK * Math.hypot(nose.x - eye.x, nose.y - eye.y, nose.z - eye.z));
        mesh.setMatrixAt(n++, one.compose(nose, f.way, size.set(thick, thick, Math.max(0.15, head - tail))));
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
