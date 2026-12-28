import * as T from "three";
import { type Appearance, fabric, hairDyes, tones } from "./appearance";
import { putOn, makeJob } from "./avatar";
import { type At, FINGER_BONES, boneMatrices } from "./body";
import { buildWeaponMesh, weaponGeometry } from "../combat/weaponMesh";
import { buildHumanFigure } from "./human";
import { lighterJob } from "./lighter";
import { createLocomotion, strideOf } from "./locomotion";
import type { Ragdoll } from "./ragdoll";
import { type Service, uniformJob } from "./uniforms";
import type { Job } from "../shared/slices";

/**
 * Somebody in the crowd, made to be drawn any number of times at once (throng.ts): all of them in one shape or two, at
 * several levels of detail, each point with the bones it goes with; and where those bones are at every point of a stride,
 * worked out once here instead of for each of them each frame.
 */
export type Likeness = {
  at: At;
  /** The most detail first: what's drawn for each (the first two in two pieces, skin and cloth). */
  levels: T.BufferGeometry[][];
  /** What they carry, if they do. */
  gun?: { id: Gun; shape: T.BufferGeometry };
  /** POSES of them, then (with a gun) ARMED carrying it and ARMED aiming it: CROWD_BONES bones each, 12 numbers a bone (its matrix's rows). */
  poses: Float32Array;
};
export type Gun = "pistol" | "carbine" | "assault_rifle";
export const CARRIED: Record<Service, Gun> = { police: "pistol", swat: "carbine", army: "assault_rifle", raf: "assault_rifle" };

/** The body's bones but the fingers', which stay as they're closed when it's made; and what's in its hand. */
export const CROWD_BONES = FINGER_BONES + 1;
const GUN = FINGER_BONES;
/** What in a shape takes the colour of whoever wears it: nothing, or their skin, their hair, their top or what's on their legs. */
export const TAKES = { none: 0, skin: 1, hair: 2, top: 3, legs: 4 } as const;

// ---------------------------------------------------------------- the body

/** Which limb each bone's of: what's joined up when it's drawn small never joins an arm to a side. */
const LIMB = [0, 1, 2, 2, 4, 4, 4, 3, 3, 5, 5, 5, 2, 3, /* halfway */ 2, 2, 4, 4, 3, 3, 5, 5, 2, 3, /* chest */ 0, /* gun */ 6];
type Points = { position: number[]; normal: number[]; color: number[]; bone: number[]; share: number[]; takes: number[]; index: number[] };
const points = (): Points => ({ position: [], normal: [], color: [], bone: [], share: [], takes: [], index: [] });
function shape(p: Points): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(Float32Array.from(p.position), 3));
  g.setAttribute("normal", new T.BufferAttribute(Float32Array.from(p.normal), 3));
  g.setAttribute("color", new T.BufferAttribute(Float32Array.from(p.color), 3));
  g.setAttribute("bone", new T.BufferAttribute(Uint8Array.from(p.bone), 4));
  g.setAttribute("share", new T.BufferAttribute(Float32Array.from(p.share), 4));
  g.setAttribute("takes", new T.BufferAttribute(Float32Array.from(p.takes), 1));
  return g.setIndex(new T.BufferAttribute(Uint32Array.from(p.index), 1));
}

/** How far off a colour is from being another in some light or shade. */
const offShade = (c: number[], from: T.Color): number => {
  const l = [c[0] / from.r, c[1] / from.g, c[2] / from.b].map((v) => Math.log(Math.max(v, 1e-4)));
  return Math.max(...l) - Math.min(...l) + 0.4 * Math.abs((l[0] + l[1] + l[2]) / 3);
};

/** Everything a dressed figure's drawn with, stood straight, in its own space: its skin and hair, and its clothes (of its own
 * colours, or everybody's: a uniform). Its head's first `headed` points are its own, and the rest a hat. */
function bodyOf(group: T.Group, who: Appearance, own: boolean, headed = Infinity): [T.BufferGeometry, T.BufferGeometry] {
  const skin = points(), cloth = points(), v = new T.Vector3(), one = new T.Matrix4(), sum = new T.Vector3(), n = new T.Vector3(), sumN = new T.Vector3();
  const joints = group.userData.joints as T.Object3D[], fingers = group.userData.fingers as [Float32Array, Float32Array] | undefined;
  const colours = { skin: new T.Color(tones[who.skin]), hair: new T.Color(hairDyes[who.dye]), top: new T.Color(fabric[who.topColour]), legs: new T.Color(fabric[who.legColour]) };
  const alike = Math.abs(colours.top.r - colours.legs.r) + Math.abs(colours.top.g - colours.legs.g) + Math.abs(colours.top.b - colours.legs.b) < 0.05;
  group.updateMatrixWorld(true);
  group.traverseVisible((o) => {
    const m = o as T.Mesh;
    if (!m.isMesh || !m.geometry.getAttribute("position") || m.name.startsWith("weapon:")) return;
    for (let a = m.parent; a && a !== group; a = a.parent) if (a.name.startsWith("weapon:")) return;
    const g = m.geometry, p = g.attributes.position, nm = g.attributes.normal, c = g.attributes.color, body = m.userData.worn && g.attributes.skinIndex;
    const isHair = m.name === "crown" || m.name === "lengths", isHead = m.name === "head", to = isHair || isHead || m.name === "bodySkin" ? skin : cloth, from = to.position.length / 3;
    // (a head, its hair and a shoe go with the joint they hang from)
    let rigid = 0;
    if (!body) { let j: T.Object3D | null = m; while (j && joints.indexOf(j) < 0) j = j.parent; rigid = j ? joints.indexOf(j) : 0; }
    one.copy(group.matrixWorld).invert().multiply(m.matrixWorld);
    // (where the eyes are, in the head's own space: the black of them. What's round them's eyelid, never hair)
    let eyeX = 0, eyeY = 0, black = 0;
    if (isHead) for (let i = 0; i < Math.min(headed, p.count); i++) if (Math.max(c.getX(i), c.getY(i), c.getZ(i)) < 0.04 && p.getZ(i) < -0.06) { eyeX += Math.abs(p.getX(i)); eyeY += p.getY(i); black++; }
    const lid = (i: number) => black > 0 && p.getZ(i) < -0.05 && Math.abs(Math.abs(p.getX(i)) - eyeX / black) < 0.026 && Math.abs(p.getY(i) - eyeY / black) < 0.013;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      n.fromBufferAttribute(nm, i);
      let limb = LIMB[rigid];
      if (body) {
        const at = g.attributes.skinIndex, by = g.attributes.skinWeight, bones = [0, 0, 0, 0], shares = [0, 0, 0, 0];
        sum.set(0, 0, 0); sumN.set(0, 0, 0);
        let most = 0;
        for (let k = 0; k < 4; k++) {
          const w = by.getComponent(i, k), b = at.getComponent(i, k);
          if (!w) continue;
          const f = b - FINGER_BONES, side = f >= 15 ? 1 : 0;
          bones[k] = f >= 0 ? 12 + side : b;
          shares[k] = w;
          if (w > most) { most = w; limb = LIMB[bones[k]]; }
          // (a finger's bent as it's to stay)
          const bent = f >= 0 ? fingers?.[side] : undefined;
          if (bent) {
            const e = 16 * (f - 15 * side);
            for (let r = 0; r < 3; r++) {
              sum.setComponent(r, sum.getComponent(r) + w * (bent[e + r] * v.x + bent[e + 4 + r] * v.y + bent[e + 8 + r] * v.z + bent[e + 12 + r]));
              sumN.setComponent(r, sumN.getComponent(r) + w * (bent[e + r] * n.x + bent[e + 4 + r] * n.y + bent[e + 8 + r] * n.z));
            }
          } else { sum.addScaledVector(v, w); sumN.addScaledVector(n, w); }
        }
        v.copy(sum); n.copy(sumN).normalize();
        to.bone.push(...bones);
        to.share.push(...shares);
      } else {
        v.applyMatrix4(one);
        n.transformDirection(one);
        to.bone.push(rigid, 0, 0, 0);
        to.share.push(1, 0, 0, 0);
      }
      to.position.push(v.x, v.y, v.z);
      to.normal.push(n.x, n.y, n.z);
      // what takes its wearer's own colour is kept as that colour's light and shade alone
      const rgb = [c.getX(i), c.getY(i), c.getZ(i)];
      let takes: number = TAKES.none, base: T.Color | undefined;
      if (own || to === skin) {
        if (to === skin) {
          if (!isHead || i < headed) {
          const s = offShade(rgb, colours.skin), h = offShade(rgb, colours.hair);
          if (isHair || (isHead && h < 0.35 && h < s && !lid(i))) { takes = TAKES.hair; base = colours.hair; }
          // (the red of lips and eyelids goes with the skin round it; an eye and what's in it are nobody's colour but their own)
          else if (s < 0.95 || (isHead && rgb[0] > (lid(i) ? 0.15 : 0.4) && rgb[2] < 0.45)) { takes = TAKES.skin; base = colours.skin; }
          }
        } else if (LIMB[rigid] < 4) {
          const t = offShade(rgb, colours.top), l = offShade(rgb, colours.legs), low = limb >= 4 || (limb === 0 && v.y < 0.97);
          if (Math.min(t, l) < 0.6) {
            const legs = alike ? low : l < t;
            takes = legs ? TAKES.legs : TAKES.top;
            base = legs ? colours.legs : colours.top;
          }
        }
      }
      to.takes.push(takes);
      to.color.push(...(base ? [rgb[0] / base.r, rgb[1] / base.g, rgb[2] / base.b] : rgb));
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) to.index.push(from + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) to.index.push(from + i);
  });
  return [shape(skin), shape(cloth)];
}

/**
 * Shapes joined into one and drawn smaller: every point in the same `cell` metres, of one limb and taking one colour, made
 * the one in the middle of them. Nobody's to see it from nearer than those are a dot or two across.
 */
export function smaller(from: T.BufferGeometry[], cell: number): T.BufferGeometry {
  const out = points(), cells = new Map<number, number>(), weight: number[] = [], shares: Map<number, number>[] = [], seen = new Set<number>();
  for (const g of from) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array, b = g.attributes.bone.array, s = g.attributes.share.array, t = g.attributes.takes.array, index = g.index!.array;
    const count = p.length / 3, to = new Uint32Array(count), area = new Float32Array(count);
    for (let i = 0; i < index.length; i += 3) {
      const [i0, i1, i2] = [index[i], index[i + 1], index[i + 2]].map((k) => 3 * k);
      const ax = p[i1] - p[i0], ay = p[i1 + 1] - p[i0 + 1], az = p[i1 + 2] - p[i0 + 2], bx = p[i2] - p[i0], by = p[i2 + 1] - p[i0 + 1], bz = p[i2 + 2] - p[i0 + 2];
      const a = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) + 1e-9;
      area[i0 / 3] += a; area[i1 / 3] += a; area[i2 / 3] += a;
    }
    for (let i = 0; i < count; i++) {
      let big = 0;
      for (let k = 1; k < 4; k++) if (s[4 * i + k] > s[4 * i + big]) big = k;
      // (a face is what's looked at: finer there)
      const limb = LIMB[b[4 * i + big]], size = limb === 1 ? cell * 0.5 : cell;
      const key = ((((Math.floor((p[3 * i] + 2) / size) * 512 + Math.floor((p[3 * i + 1] + 0.5) / size)) * 512 + Math.floor((p[3 * i + 2] + 2) / size)) * 8 + limb) * 8) + t[i];
      let at = cells.get(key);
      if (at === undefined) {
        cells.set(key, (at = weight.length));
        weight.push(0);
        shares.push(new Map());
        for (let k = 0; k < 3; k++) { out.position.push(0); out.normal.push(0); out.color.push(0); }
        out.takes.push(t[i]);
      }
      to[i] = at;
      const w = area[i];
      weight[at] += w;
      for (let k = 0; k < 3; k++) { out.position[3 * at + k] += w * p[3 * i + k]; out.normal[3 * at + k] += w * n[3 * i + k]; out.color[3 * at + k] += w * c[3 * i + k]; }
      for (let k = 0; k < 4; k++) if (s[4 * i + k]) shares[at].set(b[4 * i + k], (shares[at].get(b[4 * i + k]) ?? 0) + w * s[4 * i + k]);
    }
    for (let i = 0; i < index.length; i += 3) {
      let a = to[index[i]], b1 = to[index[i + 1]], c1 = to[index[i + 2]];
      if (a === b1 || b1 === c1 || a === c1) continue;
      while (a > b1 || a > c1) [a, b1, c1] = [b1, c1, a];
      const key = (a * 65536 + b1) * 65536 + c1;
      if (seen.has(key)) continue;
      seen.add(key);
      out.index.push(a, b1, c1);
    }
  }
  weight.forEach((w, at) => {
    const l = Math.hypot(out.normal[3 * at], out.normal[3 * at + 1], out.normal[3 * at + 2]) || 1;
    for (let k = 0; k < 3; k++) { out.position[3 * at + k] /= w || 1; out.normal[3 * at + k] /= l; out.color[3 * at + k] /= w || 1; }
    const best = [...shares[at]].sort((x, y) => y[1] - x[1]).slice(0, 4), all = best.reduce((x, [, y]) => x + y, 0) || 1;
    for (let k = 0; k < 4; k++) { out.bone.push(best[k]?.[0] ?? 0); out.share.push(best[k] ? best[k][1] / all : 0); }
  });
  return shape(out);
}

// ---------------------------------------------------------------- how they move

/** A stride's told in so many poses (and the first again, to go on to from the last). */
export const PHASES = 32;
/** Metres a second each stride's for, with nothing in their hands and with a gun. */
const PACES = [0.42, 1.35, 3.6, 5.6], PACES_ARMED = [1.35, 5.6];
/** How many poses there are of them: stood, then each pace's. */
export const POSES = 1 + PACES.length * (PHASES + 1), ARMED = 1 + PACES_ARMED.length * (PHASES + 1);

/** Which of those someone's in, moving at `speed` metres a second, `cycle` (0 to 1) of the way through a stride: between two of them, by the fraction. */
export function poseAt(speed: number, cycle: number, armed?: "carries" | "aims"): number {
  const from = !armed ? 0 : armed === "carries" ? POSES : POSES + ARMED;
  if (speed < 0.12) return from;
  const pace = armed ? (speed < 3 ? 0 : 1) : speed < 0.8 ? 0 : speed < 2.3 ? 1 : speed < 4.6 ? 2 : 3;
  return from + 1 + pace * (PHASES + 1) + (cycle - Math.floor(cycle)) * PHASES;
}
/** Metres to a whole stride at that speed, as poseAt has it. */
export const strideAt = (speed: number, armed = false): number =>
  strideOf(armed ? PACES_ARMED[speed < 3 ? 0 : 1] : PACES[speed < 0.8 ? 0 : speed < 2.3 ? 1 : speed < 4.6 ? 2 : 3]);

/** A figure's bones as it stands, as they're kept: 12 numbers each. */
const bent = new Float32Array(16 * 64), way = new T.Matrix4();
export function bonesInto(group: T.Group, into: Float32Array, pose: number, gun?: T.Object3D): void {
  boneMatrices(group, bent);
  if (gun) {
    group.updateMatrixWorld(true);
    way.copy(group.matrixWorld).invert().multiply(gun.matrixWorld).toArray(bent, 16 * GUN);
  } else bent.fill(0, 16 * GUN, 16 * GUN + 16);
  for (let b = 0, o = pose * CROWD_BONES * 12; b < CROWD_BONES; b++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) into[o++] = bent[16 * b + 4 * c + r];
}

type Figure = ReturnType<typeof buildHumanFigure>;
function* stridesJob(rig: Figure, into: Float32Array, from: number, paces: number[], gun?: T.Object3D, aims = false): Job {
  let pose = from;
  const still = createLocomotion(rig);
  still(0, 0, 1 / 60, 0, aims);
  bonesInto(rig.group, into, pose++, gun);
  for (const speed of paces) {
    // walked until it's settled into its stride, then on to the start of the next, and through that a pose at a time
    const step = createLocomotion(rig), stride = strideOf(speed);
    const go = (metres: number) => step(0, -metres, metres / speed, 0, aims);
    for (let k = 0; k < 90; k++) go(speed / 60);
    const rest = 1 - (rig.group.userData.cycle as number);
    for (let k = 0; k < 8; k++) go((rest / 8) * stride);
    yield;
    for (let k = 0; k <= PHASES; k++) {
      if (k) go(stride / PHASES);
      bonesInto(rig.group, into, pose++, gun);
      if ((k & 7) === 7) yield;
    }
  }
}

// ---------------------------------------------------------------- thrown about

/** The bones of each part a ragdoll has (ragdoll.ts: the legs, the body, the arms, the head), and the one halfway to it, if there is. */
const PARTS: { name: string; bones: number[]; half?: number }[] = [
  { name: "leftLeg", bones: [9, 10, 11, 21], half: 20 }, { name: "rightLeg", bones: [4, 5, 6, 17], half: 16 }, { name: "torso", bones: [0, 24] },
  { name: "leftArm", bones: [7, 8, 13, 19, 23], half: 18 }, { name: "rightArm", bones: [2, 3, 12, 15, 22], half: 14 }, { name: "head", bones: [1] },
];
const drawnIn = (into: Float32Array, pose: number, bone: number, x: number, y: number, z: number) =>
  into.set([0, 0, 0, x, 0, 0, 0, y, 0, 0, 0, z], (pose * CROWD_BONES + bone) * 12);

/** A figure (one that's been fitted to its body) as it's been thrown: its bones, with whatever's come off (`off`) drawn in to where it was joined. */
export function limpInto(rig: Figure, rag: Pick<Ragdoll, "limbs" | "lying">, off: ArrayLike<unknown> | undefined, into: Float32Array, pose: number): void {
  rig.animate(0, 0, false);
  const joints = PARTS.map(({ name }, k) => {
    const joint = rig.group.getObjectByName(name)!.parent!, side = Math.sign(joint.position.x), loose = side ? 1 : 0.35;
    joint.rotation.set(rag.limbs[k].angle * loose, 0, rag.limbs[(k + 3) % rag.limbs.length].angle * 0.5 * loose * (1 - rag.lying) + side * rag.limbs[k].out * rag.lying);
    return joint;
  });
  bonesInto(rig.group, into, pose);
  PARTS.forEach(({ bones, half }, k) => {
    if (!off?.[k]) return;
    const { x, y, z } = joints[k].position;
    for (const b of bones) drawnIn(into, pose, b, x, y, z);
    // (what's between the two is the body's, down to the stump)
    if (half !== undefined) into.copyWithin((pose * CROWD_BONES + half) * 12, pose * CROWD_BONES * 12, pose * CROWD_BONES * 12 + 12);
  });
}
/** Part `k` of one alone, as it's come off: everything else drawn in to where it was joined. Returns where that is, from its feet. */
export function partInto(rig: Figure, k: number, into: Float32Array, pose: number): T.Vector3 {
  rig.animate(0, 0, false);
  const at = rig.group.getObjectByName(PARTS[k].name)!.parent!.position, { bones, half } = PARTS[k];
  for (let b = 0; b < CROWD_BONES; b++)
    if (bones.includes(b) || b === half) into.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], (pose * CROWD_BONES + b) * 12);
    else drawnIn(into, pose, b, at.x, at.y, at.z);
  return at;
}

// ---------------------------------------------------------------- the two together

/** Metres from you that each level's drawn to (the last, as far as anyone is). */
export const REACHES = [6, 14, 34, 80, Infinity];

/** `who`, dressed (and in uniform), to be drawn over and over. */
export function* likenessJob(who: Appearance, service?: Service): Job<Likeness> {
  const made = yield* makeJob(who, "clear"), rig = buildHumanFigure(0, true, true), levels: T.BufferGeometry[][] = [];
  const id = service && CARRIED[service], gun = id && buildWeaponMesh(id);
  for (const fine of [0.62, 1]) {
    yield;
    let one = yield* lighterJob(made, fine);
    yield;
    const headed = one.head!.attributes.position.count;
    if (service) one = yield* uniformJob(one, who, service);
    putOn(who, "clear", one, rig.group);
    rig.hold(gun, true);
    rig.animate(0, 0, true);
    const fingers = rig.group.userData.fingers;
    rig.hold(undefined, false);
    rig.animate(0, 0, false);
    rig.group.userData.fingers = fingers;
    yield;
    levels.push(bodyOf(rig.group, who, !service, headed));
  }
  for (const cell of [0.024, 0.045, 0.085]) { yield; levels.push([smaller(levels[1], cell)]); }
  const poses = new Float32Array((POSES + (gun ? 2 * ARMED : 0)) * CROWD_BONES * 12);
  yield* stridesJob(rig, poses, 0, PACES);
  if (!gun) return { at: made.worn!.form.at, levels, poses };
  rig.hold(gun, true);
  yield* stridesJob(rig, poses, POSES, PACES_ARMED, gun);
  yield* stridesJob(rig, poses, POSES + ARMED, PACES_ARMED, gun, true);
  const g = weaponGeometry(id)!.clone(), all = g.attributes.position.count;
  const piece = g.index ? g : g.setIndex([...Array(all).keys()]);
  piece.setAttribute("bone", new T.BufferAttribute(Uint8Array.from({ length: 4 * all }, (_, k) => (k % 4 ? 0 : GUN)), 4));
  piece.setAttribute("share", new T.BufferAttribute(Float32Array.from({ length: 4 * all }, (_, k) => (k % 4 ? 0 : 1)), 4));
  piece.setAttribute("takes", new T.BufferAttribute(new Float32Array(all), 1));
  return { at: made.worn!.form.at, levels, gun: { id, shape: piece }, poses };
}
