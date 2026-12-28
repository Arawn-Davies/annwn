import * as THREE from "three";
import type { Building } from "./buildings";
import { facadeLayout } from "./facades";
import { cutBox, type CutBox } from "./groundCut";
import { type Plan, STOREY } from "./storeys";

/**
 * What a room's lit by: its lamps and the daylight in its windows. `room.userData.lights` where whoever fitted it out
 * put any; otherwise plain ones across each floor. `roomNumbers` packs what matters where you are for the shader both
 * versions share (render/roomShade.ts): the nearest lamps and windows, each weaker the nearer it is to being the one
 * left out, so none's ever seen to come on or go off.
 */
export type RoomLamp = { x: number; y: number; z: number; colour: number; power: number; reach: number; kind?: "pendant" | "strip" | "spot" };
export type RoomWindow = { x: number; y: number; z: number; ux: number; uz: number; nx: number; nz: number; w: number; h: number };
export type RoomLight = {
  lamps: RoomLamp[];
  windows: RoomWindow[];
  box: CutBox;
  top: number;
  /** All its lamps' light and its windows' day, spread over its floor: what comes back off its walls. */
  mean: [number, number, number];
  day: number;
  /** The lamps in it are its own (`userData.lights`), with their fittings; or these, with none. */
  given: boolean;
};

export const ROOM_LAMPS = 12;
export const ROOM_WINDOWS = 8;
const HEAD = 16, EACH = 8;
/** How many numbers the shader's given: four rows of four, then two rows a lamp and two a window. */
export const ROOM_NUMBERS = HEAD + EACH * (ROOM_LAMPS + ROOM_WINDOWS);

const APART = 3.6; // metres between a plain room's own lamps
const USUAL = 0.066, GIVEN = 0.4; // how much light a square metre of floor has, usually; and what a room's own lamps add up to for that
const BRIGHTEST = 2.2; // a lamp
const OFF_WALLS = 0.7; // and off its walls

/** Whether (x, z) is inside the footprint `p` and `off` metres clear of its walls. */
export function clearInside(p: number[], x: number, z: number, off = 0): boolean {
  let within = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], ex = p[i] - ax, ez = p[i + 1] - az, qx = x - ax, qz = z - az;
    if (az > z !== p[i + 1] > z && qx < (ex * qz) / ez) within = !within;
    const t = Math.max(0, Math.min(1, (qx * ex + qz * ez) / (ex * ex + ez * ez || 1)));
    if (off && (qx - ex * t) ** 2 + (qz - ez * t) ** 2 < off * off) return false;
  }
  return within;
}

function areaOf(p: number[]) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a / 2);
}

const heightOf = (b: Building, plan: Plan, k: number) =>
  k < plan.storeys - 1 ? STOREY - 0.05 : Math.min(2.6, Math.max(2.3, b.top - 0.3 - (plan.floor0 + k * STOREY)));

/** Plain lamps for a room with none: evenly over each floor, wherever there's floor under them. */
function plainLamps(b: Building, plan: Plan, box: CutBox): RoomLamp[] {
  const out: RoomLamp[] = [];
  const nu = Math.max(1, Math.round((2 * box.hu) / APART)), nv = Math.max(1, Math.round((2 * box.hv) / APART));
  for (let k = 0; k < plan.storeys; k++) {
    const y = plan.floor0 + k * STOREY + heightOf(b, plan, k) - 0.12;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = ((i + 0.5) / nu * 2 - 1) * box.hu, v = ((j + 0.5) / nv * 2 - 1) * box.hv;
      const x = box.cx + u * box.ux - v * box.uz, z = box.cz + u * box.uz + v * box.ux;
      if (clearInside(b.points, x, z, OFF_WALLS)) out.push({ x, y, z, colour: 0xfff0dc, power: 1, reach: 7, kind: "strip" });
    }
    if (!out.some((p) => p.y === y)) out.push({ x: box.cx, y, z: box.cz, colour: 0xfff0dc, power: 1, reach: 7, kind: "strip" });
  }
  return out;
}

export function roomLight(b: Building, room: THREE.Object3D, plan: Plan, ground: (x: number, z: number) => number): RoomLight {
  const box = cutBox(b.points, plan.floor0, -0.1);
  const given = room.userData.lights as RoomLamp[] | undefined;
  let lamps = given?.length ? given : plainLamps(b, plan, box);
  const windows = facadeLayout(b, ground).windows.map((w) => ({ x: w.x, y: (w.y0 + w.y1) / 2, z: w.z, ux: w.ux, uz: w.uz, nx: -w.nx, nz: -w.nz, w: w.w, h: w.y1 - w.y0 }));
  const floors = Math.max(8, areaOf(b.points)) * plan.storeys, c = new THREE.Color();
  const mean: [number, number, number] = [0, 0, 0];
  for (const p of lamps) {
    c.setHex(p.colour).multiplyScalar(p.power / floors);
    mean[0] += c.r;
    mean[1] += c.g;
    mean[2] += c.b;
  }
  if (given?.length) {
    // (as an eye used to the room has it: a jeweller's ten times as brightly lit as a pub looks a third brighter, not
    // white all over; and nothing right by a lamp burnt out)
    const much = 0.3 * mean[0] + 0.59 * mean[1] + 0.11 * mean[2] || 1, eye = (USUAL * (much / GIVEN) ** 0.12) / much;
    lamps = lamps.map((p) => ({ ...p, power: Math.min(BRIGHTEST, p.power * eye) }));
    for (let k = 0; k < 3; k++) mean[k] *= eye;
  }
  return { lamps, windows, box, top: plan.floor0 + (plan.storeys - 1) * STOREY + 2.7, mean, day: windows.reduce((s, w) => s + w.w * w.h, 0) / floors, given: !!given?.length };
}

type Point = { x: number; y: number; z: number };
/** The `most` of `all` nearest `eye`, and how much of each: whole near by, none by the time it'd be left out. */
function nearest<P extends Point>(all: P[], eye: Point, most: number): { one: P; much: number }[] {
  const by = all.map((one) => ({ one, d: Math.hypot(one.x - eye.x, one.z - eye.z) })).sort((a, b) => a.d - b.d);
  const end = by[most]?.d;
  return by.slice(0, most).map(({ one, d }) => ({ one, much: end === undefined ? 1 : 1 - THREE.MathUtils.smoothstep(d, end * 0.6, end) }));
}

const c = new THREE.Color();
/** The room as the shader takes it, seen from `eye`; its places measured from `from`. */
export function roomNumbers(light: RoomLight, eye: Point, into = new Float32Array(ROOM_NUMBERS), from: Point = { x: 0, y: 0, z: 0 }): Float32Array {
  const { box, mean } = light, storey = (y: number) => Math.floor((y - box.floor + 0.05) / STOREY), k = storey(eye.y);
  const lamps = nearest(light.lamps.filter((p) => storey(p.y) === k), eye, ROOM_LAMPS);
  const windows = nearest(light.windows.filter((w) => storey(w.y) === k), eye, ROOM_WINDOWS);
  const far = light.lamps.length > ROOM_LAMPS && lamps.length ? Math.hypot(lamps[lamps.length - 1].one.x - eye.x, lamps[lamps.length - 1].one.z - eye.z) : 1e4;
  into.fill(0);
  into.set([lamps.length, windows.length, far, STOREY, box.cx - from.x, box.cz - from.z, box.ux, box.uz, box.hu, box.hv, box.floor - from.y, light.top - from.y, ...mean, light.day]);
  lamps.forEach(({ one, much }, i) => {
    c.setHex(one.colour).multiplyScalar(one.power * much);
    into.set([one.x - from.x, one.y - from.y, one.z - from.z, one.reach, c.r, c.g, c.b, one.kind === "spot" ? 2 : one.kind === "strip" ? 1 : 0], HEAD + i * EACH);
  });
  windows.forEach(({ one, much }, i) => into.set([one.x - from.x, one.y - from.y, one.z - from.z, one.w / 2, one.nx, one.nz, one.h / 2, much], HEAD + (ROOM_LAMPS + i) * EACH));
  return into;
}

/** Fittings for a room's plain lamps, and what its floors, walls and ceilings are made of where nobody's said. */
export function roomFinish(room: THREE.Object3D, light: RoomLight) {
  const kinds: [RegExp, number][] = [[/^floor/, 20], [/^(walls|reveals)$/, 23], [/^ceiling/, 23]];
  room.traverse((o) => {
    const m = o as THREE.Mesh, kind = kinds.find(([name]) => m.isMesh && name.test(m.name))?.[1];
    if (kind) (m.material as THREE.Material).userData.detailKind ??= kind;
  });
  if (light.given || !light.lamps.length) return;
  const { ux, uz } = light.box, one = new THREE.BoxGeometry(1.2, 0.05, 0.22).rotateY(-Math.atan2(uz, ux));
  const glow = new THREE.InstancedMesh(one, new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: 0xfff6e8 }), light.lamps.length), at = new THREE.Matrix4();
  light.lamps.forEach((p, k) => glow.setMatrixAt(k, at.makeTranslation(p.x, p.y + 0.08, p.z)));
  glow.name = "roomGlow";
  room.add(glow);
}
