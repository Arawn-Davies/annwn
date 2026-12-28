/**
 * Limbs off a body that's down (ragdoll.ts): each flies from where it was, tumbles, and comes to rest lying along
 * the ground. Drawn by the crowd (human.ts) as the same part it was, where it is now.
 */
import * as THREE from "three";
import { LIMBS, type Ragdoll } from "./ragdoll";

/** Which is which (in the order of human.ts PARTS). */
export const LEGS = [0, 1], TORSO = 2, ARMS = [3, 4], HEAD = 5;
/** All that can come off, and what they hang from last. */
export const COMES_OFF = [...LEGS, ...ARMS, HEAD];
/** Where each hangs from (as human.ts has them, from the feet), how far below that its middle is, and how thick it lies. */
export const HANGS: readonly { at: readonly [number, number, number]; middle: number; thick: number }[] = [
  { at: [-0.1, 0.9, 0], middle: -0.45, thick: 0.08 },
  { at: [0.1, 0.9, 0], middle: -0.45, thick: 0.08 },
  { at: [0, 0.9, 0], middle: 0.31, thick: 0.13 },
  { at: [-0.27, 1.47, 0], middle: -0.32, thick: 0.06 },
  { at: [0.27, 1.47, 0], middle: -0.32, thick: 0.06 },
  { at: [0, 1.52, 0], middle: 0.13, thick: 0.11 },
];
const WAIST = 0.9; // a body turns about its middle, this far over its feet
const GRAVITY = 9.81, KEEPS = 0.32, DRAG = 6, LAY = 9, STILL = 0.12, LONGEST = 1 / 30;

type V3 = { x: number; y: number; z: number };
/** `x, y, z` its middle; `turn` how it lies, its length up and down when it's not turned. */
export type Piece = V3 & { vx: number; vy: number; vz: number; turn: THREE.Quaternion; spin: THREE.Vector3; lifted: boolean; still: boolean };
/** Nothing left of it. */
export const GONE = "gone";
export type Off = (Piece | typeof GONE | undefined)[];

const UP = new THREE.Vector3(0, 1, 0), ACROSS = new THREE.Vector3(1, 0, 0), ON = new THREE.Vector3(0, 0, 1);
const q = new THREE.Quaternion(), v = new THREE.Vector3(), along = new THREE.Vector3(), lies = new THREE.Vector3(), face = new THREE.Vector3();

function rand(r: Ragdoll): number {
  r.seed = (Math.imul(r.seed, 1664525) + 1013904223) >>> 0;
  return r.seed / 4294967296;
}

/** Take `limb` off `r`, thrown at `push` m/s. False if it's off already. */
export function sever(r: Ragdoll, limb: number, push: V3): boolean {
  const off = (r.off ??= []);
  if (off[limb]) return false;
  const { at, middle } = HANGS[limb];
  const turn = new THREE.Quaternion().setFromAxisAngle(UP, r.heading).multiply(q.setFromAxisAngle(ACROSS, r.pitch)).multiply(q.setFromAxisAngle(ON, r.roll));
  v.set(at[0], at[1] + middle - WAIST, at[2]).applyQuaternion(turn);
  const speed = Math.hypot(push.x, push.y, push.z), any = () => (rand(r) - 0.5) * 2;
  off[limb] = {
    x: r.x + v.x, y: r.y + v.y, z: r.z + v.z,
    vx: push.x + any() * 0.8, vy: push.y + rand(r) * 0.8, vz: push.z + any() * 0.8,
    turn, spin: new THREE.Vector3(any(), any() * 0.4, any()).multiplyScalar(3 + speed * 0.9),
    lifted: !!r.lifted, still: false,
  };
  return true;
}

/** Everything off it, each its own way about `push`, and nothing left of its middle. */
export function blowApart(r: Ragdoll, push: V3): void {
  const speed = Math.hypot(push.x, push.y, push.z), wide = 1.2 + speed * 0.3;
  for (let limb = 0; limb < LIMBS; limb++) {
    if (limb === TORSO) continue;
    const a = ((limb + rand(r)) / LIMBS) * Math.PI * 2, k = 0.6 + rand(r) * 0.6;
    sever(r, limb, { x: push.x * k + Math.cos(a) * wide, y: push.y * k + rand(r) * wide, z: push.z * k + Math.sin(a) * wide });
  }
  (r.off ??= [])[TORSO] = GONE;
}

/** Move what's come off `r` on by `dt`. Whether any of it's still moving. */
export function stepSevered(r: Ragdoll, dt: number, ground: (x: number, z: number) => number,
  clear: (x: number, z: number) => { x: number; z: number } = (x, z) => ({ x, z })): boolean {
  if (!r.off || dt <= 0) return false;
  let moving = false;
  for (let limb = 0; limb < r.off.length; limb++) {
    const p = r.off[limb];
    if (!p || p === GONE || p.still) continue;
    if (!p.lifted) (p.y += ground(p.x, p.z)), (p.lifted = true); // (a body's made at height 0: pedestrians.ts)
    for (let left = dt; left > 1e-6 && !p.still; left -= LONGEST) fall(p, HANGS[limb].thick, limb === HEAD, Math.min(left, LONGEST), ground);
    const free = clear(p.x, p.z);
    if (free.x !== p.x || free.z !== p.z) (p.x = free.x), (p.z = free.z), (p.vx = p.vz = 0);
    if (!p.still) moving = true;
  }
  return moving;
}

function fall(p: Piece, thick: number, round: boolean, dt: number, ground: (x: number, z: number) => number): void {
  p.vy -= GRAVITY * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  const floor = ground(p.x, p.z) + thick;
  const on = p.y <= floor;
  if (on) {
    p.y = floor;
    p.vy = p.vy < -1.6 ? -p.vy * KEEPS : 0;
    const speed = Math.hypot(p.vx, p.vz), slow = speed > 0 ? Math.max(0, 1 - (DRAG * (round ? 0.4 : 1) * dt) / speed) : 0;
    p.vx *= slow;
    p.vz *= slow;
    // laid down along the ground, as it slopes there; a head rolls instead
    face.set(ground(p.x - 0.25, p.z) - ground(p.x + 0.25, p.z), 0.5, ground(p.x, p.z - 0.25) - ground(p.x, p.z + 0.25)).normalize();
    if (round) p.spin.set(p.vz / thick, 0, -p.vx / thick);
    else {
      p.spin.multiplyScalar(Math.max(0, 1 - 9 * dt));
      along.copy(UP).applyQuaternion(p.turn);
      lies.copy(along).addScaledVector(face, -along.dot(face));
      if (lies.lengthSq() < 1e-4) lies.set(1, 0, 0).addScaledVector(face, -face.x);
      lies.normalize();
      p.turn.premultiply(q.setFromUnitVectors(along, v.copy(along).lerp(lies, Math.min(1, LAY * dt)).normalize()));
    }
  }
  const fast = p.spin.length();
  if (fast > 1e-3) p.turn.premultiply(q.setFromAxisAngle(v.copy(p.spin).divideScalar(fast), fast * dt)).normalize();
  if (!on || p.vy || Math.hypot(p.vx, p.vz) > STILL || p.spin.length() > 0.5) return;
  if (!round && Math.abs(along.copy(UP).applyQuaternion(p.turn).dot(face)) > 0.03) return;
  p.still = true;
}

const turned = new THREE.Matrix4(), whole = new THREE.Vector3();
/** Where to draw `limb` of the crowd's parts now that it's `piece` (their size `scale`), into `out`. */
export function severedMatrix(piece: Piece | typeof GONE, limb: number, scale: number, out: THREE.Matrix4): THREE.Matrix4 {
  if (piece === GONE) return out.makeScale(0, 0, 0);
  return out.compose(v.set(piece.x, piece.y, piece.z), piece.turn, whole.setScalar(scale)).multiply(turned.makeTranslation(0, -HANGS[limb].middle, 0));
}
