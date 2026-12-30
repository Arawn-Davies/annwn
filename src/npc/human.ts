import { choices, defaultLook, fabric, type Appearance } from "./appearance";
import { buildWeaponMesh, weaponGeometry } from "../combat/weaponMesh";
import { createLocomotion } from "./locomotion";
import type { At } from "./body";
import { BAR, type Grip, heldHand, looseHand } from "./hands";
import { type Tailored, crowdJob, likenessFrom, shaggyFrom } from "./tailor";
import { type Likeness, limpInto, partInto } from "./likeness";
import { SHAGGY, coloursOf, dealerLook, serviceLook, streetLook } from "./looks";
import type { Ragdoll } from "./ragdoll";
import { createThrong } from "./throng";
import { type Shaggy, layShaggy, shaggyParts, wearShaggy, whole } from "./shaggy";
import type { Job } from "../shared/slices";
import { type BodyPose, POSE as HELD } from "../player/poses";
import { closeDetail } from "../render/closeDetail";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { eryri } from "../render/eryri";
import { COMES_OFF, GONE, HANGS, TORSO, severedMatrix } from "./severed";
import { type Outfit, accessories, chested, face, facialFeatures, hair } from "./wardrobe";
import { type Pedestrian, type WalkGraph, pedestrianPoseInto, type PedestrianPose } from "./pedestrians";
import { FOOT_Y, type Hands, ROW, WAS_X, WAS_Z, createWalkers, footing, newRow, strode } from "./walkers";

/**
 * Plain human figures: head and hair, torso, arms and legs, about 1.77 m tall,
 * standing at the origin and facing -Z. Generic stand-ins, not anyone in
 * particular.
 */

type Part = {
  name: string;
  /** Joint the part turns about when walking. */
  pivot: [number, number, number];
  make: () => THREE.BufferGeometry;
  /** +1 swings forward when the left leg does, -1 opposite, 0 not at all. */
  swing: number;
  /** How far it swings, radians. */
  reach: number;
  look: "skin" | "hair" | "coat" | "trousers";
};

const box = (w: number, h: number, d: number, dy: number) => () => new THREE.BoxGeometry(w, h, d).translate(0, dy, 0);

const PARTS: Part[] = [
  { name: "leftLeg", pivot: [-0.1, 0.9, 0], make: box(0.15, 0.9, 0.17, -0.45), swing: 1, reach: 0.5, look: "trousers" },
  { name: "rightLeg", pivot: [0.1, 0.9, 0], make: box(0.15, 0.9, 0.17, -0.45), swing: -1, reach: 0.5, look: "trousers" },
  { name: "torso", pivot: [0, 0.9, 0], make: box(0.42, 0.62, 0.24, 0.31), swing: 0, reach: 0, look: "coat" },
  { name: "leftArm", pivot: [-0.27, 1.47, 0], make: box(0.11, 0.64, 0.12, -0.32), swing: -1, reach: 0.4, look: "coat" },
  { name: "rightArm", pivot: [0.27, 1.47, 0], make: box(0.11, 0.64, 0.12, -0.32), swing: 1, reach: 0.4, look: "coat" },
  {
    name: "head",
    pivot: [0, 1.52, 0],
    make: () => new THREE.SphereGeometry(0.12, 14, 10).translate(0, 0.13, 0),
    swing: 0,
    reach: 0,
    look: "skin",
  },
  {
    name: "hair",
    pivot: [0, 1.52, 0],
    make: () => new THREE.SphereGeometry(0.126, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.15, 0.005),
    swing: 0,
    reach: 0,
    look: "hair",
  },
];

const HEAD = PARTS.findIndex((p) => p.name === "head");

const LOOKS = {
  skin: [0xf1c9a5, 0xe0ac86, 0xc68e64, 0x9a6844, 0x6b4630, 0xf5d5bc],
  hair: [0x2a1e16, 0x4a3222, 0x7a5a36, 0xb08a52, 0x8a8a88, 0x1a1a1a, 0x9c4a24],
  coat: [0x2f4a6b, 0x6b2f3a, 0x3d5a3a, 0x6a5a3c, 0x4a4a52, 0x7a6a8a, 0x8a5a2a, 0x2a5a5a, 0xb0a890, 0x3a3a3a],
  trousers: [0x23262e, 0x2e3a52, 0x3e3a34, 0x55504a, 0x1c1c1c, 0x4a4238],
};
/** A police officer from any distance, in either engine: a high-visibility jacket, dark trousers and a black cap (what
 * hair shows of it), whatever else they've on close to (wardrobe.ts). */
const POLICE: Partial<Record<Part["look"], number>> = { coat: 0xc9de1e, trousers: 0x141a2b, hair: 0x0d1016 };
/** Of armed police (black from the helmet down), a soldier and an airman. */
type Service = "swat" | "army" | "raf";
const UNIFORM: Record<Service, Partial<Record<Part["look"], number>>> = {
  swat: { coat: 0x15181d, trousers: 0x101216, hair: 0x0b0c0f },
  army: { coat: 0x656847, trousers: 0x42482f },
  raf: { coat: 0x506779, trousers: 0x27394c },
};
const DEALER = { coat: 0x101010, trousers: 0x4a4a4a }; // dark hoodie, grey joggers

/** A repeatable pick from a list for person `seed` and part of the outfit `salt`. */
function pick<T>(list: T[], seed: number, salt: number): T {
  const h = Math.imul((seed + 1) * 2654435761 ^ (salt * 40503), 0x45d9f3b) >>> 0;
  return list[(h >>> 8) % list.length];
}

// Dewi: shaggy brown from head to foot (his hair, his beard, his coat of it)
const HAIRY: Record<Part["look"], number> = { skin: 0xc79a7a, hair: 0x3b2a1e, coat: 0x5a3e2b, trousers: 0x4a3324 };

function colourFor(look: Part["look"], seed: number, police: boolean, dealer = false, hairy = false): number {
  if (hairy) return HAIRY[look];
  if (police && POLICE[look] !== undefined) return POLICE[look]!;
  if (dealer && (look === "coat" || look === "trousers")) return DEALER[look];
  const salt = { skin: 1, hair: 2, coat: 3, trousers: 4 }[look];
  return pick(LOOKS[look], seed, salt);
}

/** People are drawn at this fraction of life size: life size, 1.77 m, with the life-size cars and buildings (at 0.6
 * they were 1.06 m, a child's height, up to a car's waist). */
export const FIGURE_SCALE = 1;
const STRIDE = 1.5 * FIGURE_SCALE; // metres per full cycle of the legs

/** A leg's length, hip to sole, and an arm's, shoulder to hand (the figure's own units). */
const LEG = 0.9;

// ERYRI's people (from f60f31f): limbs and a jacket turned as tapering sections, not boxes; a shaped face and hair
// (wardrobe.ts). Both ports use these for the player. Crowds can use the cheaper shapes.
function profile(points: [number, number][], depth: number) {
  return new THREE.LatheGeometry(points.map(([y, radius]) => new THREE.Vector2(radius, y)), 12).scale(1, 1, depth);
}
const trouser = () => profile([[-0.9, 0], [-0.89, 0.068], [-0.63, 0.081], [-0.45, 0.075], [-0.15, 0.095], [0, 0.096], [0.04, 0]], 1.09);
const sleeve = () => profile([[-0.65, 0], [-0.633, 0.046], [-0.6, 0.047], [-0.587, 0.056], [-0.36, 0.06], [-0.28, 0.058], [-0.08, 0.072], [0, 0.066], [0.045, 0.038], [0.054, 0]], 1.04);
// The collar and shoulder slope follow the neck. Keep the same ring count
// for instanced crowds, with more room across the chest than the lower back.
function jacket() {
  const g = profile([[-0.035, 0], [-0.02, 0.204], [0.08, 0.201], [0.21, 0.174],
    [0.42, 0.199], [0.535, 0.218], [0.58, 0.196], [0.625, 0.105], [0.657, 0.092], [0.661, 0]], 1);
  return chested(g);
}
const DETAILED: Record<string, () => THREE.BufferGeometry> = { leftLeg: trouser, rightLeg: trouser, torso: jacket, leftArm: sleeve, rightArm: sleeve, head: face, hair };
/** A part's shape: ERYRI's when `detailed`, else the plain one. */
const shapeOf = (part: Part, detailed: boolean) => (detailed && DETAILED[part.name]) || part.make;
const ARM = 0.64;

/** Swimming, how far forward a figure lies (radians from upright): face down, nearly flat in the water. */
const SWIM_LEAN = 1.3;
/** Swimming, how far its feet are lifted from where they'd stand: its back at the water's surface (walker.ts SWIM_SINK under it). */
/** Seated (`seat()`), how far the hips (the cushion) are over the figure's origin: put it that far under a seat. */
export const SEATED_DROP = 0.9 * FIGURE_SCALE;
export const SWIM_LIFT = 0.93; // (its feet 0.32 m under: lying in the water, the head and shoulders out)

/** One figure as a scene object, for the player; `animate` poses it at a point in its stride. */
const POSE: PedestrianPose = { x: 0, z: 0, heading: 0, fallen: 0 };
export function buildHumanFigure(seed: number, detailed = eryri(), player = false): {
  group: THREE.Group;
  animate: (phase: number, pitch?: number, aiming?: boolean) => void;
  /** Pose as if sitting in a car seat: legs forward, hands out to the wheel. */
  sit: () => void;
  /** Sat as a passenger: thighs forward, knees bent square, the shins down to the floor, the hands on the lap. */
  seat: () => void;
  /**
   * Swimming at `phase` in its stroke: lying forward, face down, the arms going round in a crawl (one over as the
   * other pulls) and the legs kicking. Where it is in the water is the caller's (SWIM_LIFT up from its feet).
   */
  glide: (seconds: number) => void;
  swim: (phase: number) => void;
  /**
   * Held as `pose` says (player/poses.ts), `much` of the way there (0 to 1) from how it was just posed: falling,
   * tumbling, getting up. Tips the figure about its hips, so put it where its feet would be first, each frame.
   */
  body: (pose: BodyPose, much: number) => void;
  /**
   * Riding a bicycle (items/bikeMesh.ts, the figure where BIKE_SEAT puts it), `targets` its pedals and bars in the
   * figure's own units (bikeMesh.ts riderTargets): each foot on its pedal (thigh and shin to it, the knee
   * bending), leaning forward to the bars, the head up.
   */
  ride: (targets: { left: THREE.Vector3; right: THREE.Vector3; bars: THREE.Vector3; splay?: number }) => void;
  /** Both arms up in the air, or back down. */
  cheer: (up: boolean) => void;
  /** Hang its arms from the shoulders, elbows and wrists of a body that's one piece (body.ts). */
  fit: (at: At) => void;
  /** Hold `item` in the right hand (undefined for empty), and raise the arm to aim if `aim`. */
  hold: (item: THREE.Object3D | undefined, aim: boolean) => void;
} {
  const group = new THREE.Group();
  group.scale.setScalar(FIGURE_SCALE);
  const joints: { joint: THREE.Object3D; part: Part; pivot: THREE.Vector3 }[] = [];
  let armLength = ARM;
  const knees = new Map<string, THREE.Object3D>(); // each leg's knee: its shin hangs from it
  const elbows: THREE.Group[] = [];
  const wrists: THREE.Group[] = [];
  /** The body it's been fitted to, whose hands close on things (hands.ts). */
  let shape: At | undefined;
  const ankles: THREE.Group[] = [];
  let held = false;
  /** What's held, if it takes both hands, and how far along it the other one goes. */
  let long: { item: THREE.Object3D; fore: number } | undefined;
  /** What's in the right hand, and how that hand's turned from its forearm to have it as it should be. */
  let carried: THREE.Object3D | undefined;
  const turned = new THREE.Quaternion();
  for (const part of PARTS) {
    const joint = new THREE.Group();
    joint.position.set(...part.pivot);
    const material = new THREE.MeshStandardMaterial({ color: colourFor(part.look, seed, false), roughness: 0.85 });
    if (part.look === "coat" || part.look === "trousers") closeDetail(material, "twill");
    if (part.name.endsWith("Leg")) {
      // a leg in two, thigh and shin, hinged at the knee (straight, it's the one box it was)
      const thigh = new THREE.Mesh(detailed ? profile([[-0.47, 0], [-0.45, 0.075], [-0.4, 0.08], [-0.15, 0.095], [0, 0.096], [0.045, 0]], 1.1) : new THREE.BoxGeometry(0.15, LEG / 2, 0.17).translate(0, -LEG / 4, 0), material);
      thigh.name = part.name;
      const knee = new THREE.Group();
      knee.position.y = -LEG / 2;
      const shin = new THREE.Mesh(detailed ? profile([[-0.4, 0], [-0.39, 0.072], [-0.29, 0.068], [-0.14, 0.082], [0, 0.075], [0.03, 0]], 1.06) : new THREE.BoxGeometry(0.15, LEG / 2, 0.17).translate(0, -LEG / 4, 0), material);
      shin.name = part.name.replace("Leg", "Shin");
      knee.add(shin);
      if (detailed) {
        // ERYRI: a shoe on the end of it
        const shoe = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshStandardMaterial({ color: 0x282421, roughness: 0.57 }));
        shoe.scale.set(0.079, 0.064, 0.14);
        shoe.position.set(0, -0.386, -0.046);
        shoe.name = part.name.replace("Leg", "Shoe");
        if (player) {
          const ankle = new THREE.Group();
          ankle.name = part.name.replace("Leg","Ankle");
          ankle.position.y = -0.35;
          shoe.position.y += 0.35;
          ankle.add(shoe);
          knee.add(ankle);
          ankles.push(ankle);
        } else knee.add(shoe);
      }
      joint.add(thigh, knee);
      knees.set(part.name, knee);
    } else {
      const mesh = new THREE.Mesh(shapeOf(part, detailed)(), material);
      mesh.name = part.name;
      joint.add(mesh);
      if (detailed && part.name.endsWith("Arm")) {
        // ERYRI: a hand at the end of the sleeve
        const hand = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({ color: colourFor("skin", seed, false) }));
        hand.scale.set(0.044, 0.074, 0.052);
        hand.position.y = -0.654;
        hand.name = part.name.replace("Arm", "Hand");
        if (player) {
          const elbow = new THREE.Group();
          elbow.name = part.name.replace("Arm","Elbow");
          elbow.position.set(0,-0.327,0.021);
          hand.position.sub(elbow.position);
          elbow.add(hand);
          joint.add(elbow);
          elbows.push(elbow);
          const wrist = new THREE.Group();
          wrist.name = part.name.replace("Arm","Wrist");
          wrist.position.set(0,-0.225,0);
          elbow.add(wrist);
          wrists.push(wrist);
        } else joint.add(hand);
      }
    }
    group.add(joint);
    joints.push({ joint, part, pivot: new THREE.Vector3(...part.pivot) });
  }
  if (player) {
    // (what bends the one-piece body: body.ts boneMatrices)
    const named = (name: string) => joints.find((j) => j.part.name === name)!.joint;
    group.userData.joints = [named("torso"), named("head"), named("rightArm"), elbows[1], named("rightLeg"), knees.get("rightLeg")!, ankles[1],
      named("leftArm"), elbows[0], named("leftLeg"), knees.get("leftLeg")!, ankles[0], wrists[1], wrists[0]];
    const resting = () => (group.userData.joints as THREE.Object3D[]).map((joint) => {
      const at = joint.position.clone();
      for (let o = joint.parent; o && o !== group; o = o.parent) at.add(o.position);
      return at;
    });
    group.userData.rest = resting();
    group.userData.fit = (at: At) => {
      // (whatever it's doing now, it goes on doing)
      const off = joints.map(({ joint, pivot }) => joint.position.clone().sub(pivot));
      for (const one of joints) one.joint.position.copy(one.pivot);
      for (const one of joints) if (one.part.name.endsWith("Arm")) {
        const side = one.part.name.startsWith("left") ? -1 : 1, [x, y, z] = at.shoulder;
        one.pivot.set(side * x, y, z);
        one.joint.position.copy(one.pivot);
        const elbow = elbows[side < 0 ? 0 : 1];
        elbow.position.set(side * (at.elbow[0] - x), at.elbow[1] - y, at.elbow[2] - z);
        wrists[side < 0 ? 0 : 1].position.set(side * (at.wrist[0] - at.elbow[0]), at.wrist[1] - at.elbow[1], at.wrist[2] - at.elbow[2]);
        // (in the palm: on past the wrist, the way the forearm goes)
        const grip = new THREE.Vector3(side * at.wrist[0], at.wrist[1], at.wrist[2]), from = new THREE.Vector3(side * at.elbow[0], at.elbow[1], at.elbow[2]);
        elbow.userData.grip = grip.clone().sub(from).add(grip.sub(from).normalize().multiplyScalar(0.085));
      }
      shape = at;
      for (const known of out) known.clear();
      grasp();
      // (its shins hang where they are under its hips)
      for (const [name, knee] of knees) knee.position.set((name.startsWith("left") ? -1 : 1) * (at.knee[0] - 0.1), at.knee[1] - 0.9, at.knee[2]);
      armLength = at.shoulder[1] - at.wrist[1] + 0.085;
      fitted = true;
      group.userData.rest = resting();
      joints.forEach(({ joint }, k) => joint.position.add(off[k]));
    };
    // Two extra draws for the close-up figure only. The trim follows the
    // existing joints, including in the driver's seat and on a bicycle.
    const trim = new THREE.MeshStandardMaterial({ color: 0x282128, roughness: 0.78 });
    const head = joints.find((j) => j.part.name === "head")!.joint;
    const faceTrim = new THREE.Mesh(facialFeatures(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    faceTrim.name = "facialFeatures";
    head.add(faceTrim);
    const chest = joints.find((j) => j.part.name === "torso")!.joint;
    const collar = profile([[0.568, 0.156], [0.605, 0.162], [0.679, 0.123], [0.682, 0.091], [0.616, 0.085]], 0.88);
    const hem = profile([[-0.019, 0.212], [0.002, 0.215], [0.028, 0.213]], 0.65);
    const zip = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -0.138), new THREE.Vector3(0, 0.21, -0.118),
      new THREE.Vector3(0, 0.52, -0.155), new THREE.Vector3(0, 0.653, -0.127),
    ]), 14, 0.006, 5);
    const pockets = [-1, 1].map((side) => new THREE.TubeGeometry(new THREE.LineCurve3(
      new THREE.Vector3(side * 0.137, 0.09, -0.098), new THREE.Vector3(side * 0.082, 0.227, -0.108),
    ), 1, 0.006, 5));
    const jacketTrim = new THREE.Mesh(mergeGeometries([collar, hem, zip, ...pockets]), trim);
    jacketTrim.name = "jacketTrim";
    chest.add(jacketTrim);
  }
  /** How far across from its joint a sleeve's shoulder end is, as it's dressed now (avatar.ts). */
  const insets = new WeakMap<THREE.BufferGeometry, number>();
  let fitted = false;
  const shoulderInset = (joint: THREE.Object3D) => {
    if (fitted) return 0; // (its joint is where its shoulder is)
    const g = (joint.children.find((c) => c.name.endsWith("Arm")) as THREE.Mesh).geometry;
    let inset = insets.get(g);
    if (inset === undefined) {
      const p = g.attributes.position;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > -0.07) {
        lo = Math.min(lo, p.getX(i));
        hi = Math.max(hi, p.getX(i));
      }
      insets.set(g, (inset = lo <= hi ? (lo + hi) / 2 : 0));
    }
    return inset;
  };
  group.rotation.order = "YXZ"; // (turned to face its way first, then lying forward to swim)
  /** Back to standing: every joint at its pivot, knees straight, upright (after riding, which moves them). */
  let gliding = false;
  const hips = new THREE.Vector3();
  const showWeapon = (visible: boolean) => {
    if (carried) carried.visible = visible;
  };
  /** Each hand's fingers: on what it holds, closed on a bar, or loose. */
  const hands = (right: Float32Array | undefined, left: Float32Array | undefined) => {
    const now = group.userData.fingers as [Float32Array, Float32Array] | undefined;
    if (right && left && !(now?.[0] === right && now[1] === left)) group.userData.fingers = [right, left];
  };
  const fists = () => { if (shape) hands(heldHand(shape, "bar", false, BAR).fingers, heldHand(shape, "bar", true, BAR).fingers); };
  /** Put what's carried in the right hand, that hand closed on it, and work out how it's turned to hold it along the arm. */
  const grasp = () => {
    turned.identity();
    if (!carried) return;
    // (a gun's barrel along the raised arm; a club held up and forward)
    LEVEL.setFromAxisAngle(ACROSS, held ? -Math.PI / 2 : 2.1);
    if (shape) {
      const mine = heldHand(shape, carried.name, false, carried.userData.grip ?? BAR);
      carried.quaternion.copy(mine.turn).invert();
      carried.position.copy(mine.wrist).negate().applyQuaternion(carried.quaternion);
      turned.copy(LEVEL).multiply(mine.turn);
    } else {
      carried.quaternion.copy(LEVEL);
      carried.position.copy(PALM).sub(wrists[1].position);
    }
  };
  const stand = () => {
    if (gliding) { showWeapon(true); gliding = false; }
    group.rotation.x = 0;
    group.rotation.z = 0;
    for (const { joint, pivot } of joints) {
      joint.position.copy(pivot);
      joint.rotation.set(0, 0, 0);
    }
    for (const k of knees.values()) k.rotation.x = 0;
    for (const elbow of elbows) elbow.rotation.set(0,0,0);
    if (wrists.length) {
      wrists[0].quaternion.identity();
      wrists[1].quaternion.copy(turned);
      if (carried && !shape) carried.quaternion.copy(LEVEL.setFromAxisAngle(ACROSS, held ? -Math.PI / 2 : 2.1));
      if (shape) hands(carried ? heldHand(shape, carried.name, false, carried.userData.grip ?? BAR).fingers : looseHand(shape, false), looseHand(shape, true));
    }
    for (const ankle of ankles) ankle.rotation.set(0,0,0);
  };
  // --- a long gun, in both hands
  const armOf = (k: 0 | 1) => joints.find((j) => j.part.name === (k ? "rightArm" : "leftArm"))!.joint;
  const PALM = new THREE.Vector3(0, -0.31, 0); // (from the elbow, on a figure that's not been fitted to its body)
  const upper = new THREE.Quaternion(), fore = new THREE.Quaternion(), dir = new THREE.Vector3(), off = new THREE.Vector3(), bone = new THREE.Vector3(), at = new THREE.Vector3();
  const LEVEL = new THREE.Quaternion(), spin = new THREE.Quaternion(), way = new THREE.Quaternion(), ACROSS = new THREE.Vector3(1, 0, 0), right = new THREE.Vector3(), left = new THREE.Vector3(), pole = new THREE.Vector3();
  /**
   * Put a wrist (a palm, on a figure that's not been fitted) at `to` in the figure's own frame, the elbow out towards
   * `pole`: the shoulder and the elbow turned to suit, and the wrist to have the hand turned as `hand` says.
   */
  const reach = (k: 0 | 1, to: THREE.Vector3, pole: THREE.Vector3, hand?: THREE.Quaternion): THREE.Quaternion => {
    const joint = armOf(k), elbow = elbows[k], palm: THREE.Vector3 = hand ? wrists[k].position : PALM;
    const a = elbow.position.length(), b = palm.length();
    dir.copy(to).sub(joint.position);
    const d = THREE.MathUtils.clamp(dir.length(), Math.abs(a - b) + 0.01, a + b - 0.002);
    dir.normalize();
    const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
    off.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    at.copy(dir).multiplyScalar(x).addScaledVector(off, h); // (the elbow, from the shoulder)
    upper.setFromUnitVectors(bone.copy(elbow.position).divideScalar(a), off.copy(at).divideScalar(a));
    bone.copy(palm).divideScalar(b).applyQuaternion(upper);
    fore.setFromUnitVectors(bone, off.copy(dir).multiplyScalar(d).sub(at).normalize()).multiply(upper);
    if (hand) {
      // (as much of the hand's turning as goes round the forearm's own length is shared: the forearm rolls with it)
      const rel = wrists[k].quaternion.copy(fore).invert().multiply(hand);
      bone.copy(palm).divideScalar(b);
      let roll = 2 * Math.atan2(rel.x * bone.x + rel.y * bone.y + rel.z * bone.z, rel.w);
      roll = Math.atan2(Math.sin(roll), Math.cos(roll));
      fore.multiply(spin.setFromAxisAngle(bone, 0.6 * roll));
      rel.copy(fore).invert().multiply(hand);
    }
    joint.quaternion.copy(upper);
    elbow.quaternion.copy(upper).invert().multiply(fore);
    return fore;
  };
  /** The same, the elbow out as far as leaves the wrist straightest (found once for each way of holding each thing, every STEP up or down). */
  const STEP = 0.4;
  const out = [new Map<string, number>(), new Map<string, number>()];
  const by = (k: 0 | 1, hand: THREE.Quaternion, to: THREE.Vector3, angle: number) => reach(k, to, pole.set((k ? 1 : -1) * Math.sin(angle), -Math.cos(angle), 0.12), hand);
  /** `place` puts the wrist and the hand (`right` or `left`, `way`) where they go at a pitch. */
  const ease = (k: 0 | 1, pitch: number, name: string, place: (pitch: number) => THREE.Vector3) => {
    const best = (n: number) => {
      const key = `${name} ${n}`, known = out[k].get(key);
      if (known !== undefined) return known;
      const to = place(n * STEP);
      let least = Infinity, best = 0;
      for (let angle = -0.2; angle < 1.75; angle += 0.15) {
        by(k, way, to, angle);
        bone.copy(wrists[k].position).normalize();
        const turn = bone.angleTo(off.copy(bone).applyQuaternion(wrists[k].quaternion));
        // (hanging rather than out to the side, so long as the wrist can: 60 degrees or so)
        const bent = turn * turn + 8 * Math.max(0, turn - 1.05) + 0.5 * Math.max(0, angle) ** 2;
        if (bent < least) { least = bent; best = angle; }
      }
      out[k].set(key, best);
      return best;
    };
    const n = Math.floor(pitch / STEP), angle = THREE.MathUtils.lerp(best(n), best(n + 1), pitch / STEP - n);
    by(k, way, place(pitch), angle);
  };
  /** Half turned, the left shoulder leading, as you'd stand to shoot. */
  const BLADED = -0.62;
  const holdLong = (item: THREE.Object3D, ahead: number, pitch: number, aiming: boolean) => {
    const [l, r] = [armOf(0), armOf(1)], turn = aiming ? BLADED : BLADED * 0.4;
    joints.find((j) => j.part.name === "torso")!.joint.rotation.y = turn;
    for (const arm of [l, r]) arm.position.set(arm.position.x * Math.cos(turn), arm.position.y, arm.position.z - arm.position.x * Math.sin(turn));
    const shoulder = r.position.y;
    /** Where the gun is, and which way it points. */
    const lie = (pitch: number) => {
      if (aiming) {
        // raised and lowered from the shoulder, along where you look, its butt against the front of it, whatever its length
        LEVEL.setFromAxisAngle(ACROSS, pitch);
        right.set(0.115, 0.005, -THREE.MathUtils.clamp((item.userData.butt ?? 0.33) - 0.04, 0.27, 0.345)).applyQuaternion(LEVEL).add(off.set(0, shoulder, 0));
      } else {
        // carried low, across you
        LEVEL.setFromUnitVectors(off.set(0, 0, -1), bone.set(-0.75, -0.4, -0.53).normalize());
        right.set(0.06, shoulder - 0.24, -0.22);
      }
      return right;
    };
    if (shape) {
      // each wrist where its hand's to be to hold it, as it lies
      const how = `${item.name} ${aiming}`, at = aiming ? pitch : 0;
      const mine = heldHand(shape, item.name, false, item.userData.grip ?? BAR), other = item.userData.other ? heldHand(shape, item.name, true, item.userData.other) : undefined;
      const place = (one: typeof mine) => (pitch: number) => { const gun = lie(pitch); way.copy(LEVEL).multiply(one.turn); return gun.add(off.copy(one.wrist).applyQuaternion(LEVEL)); };
      ease(1, at, how, place(mine));
      if (other) ease(0, at, how, place(other));
      hands(mine.fingers, other ? other.fingers : looseHand(shape, true));
      return;
    }
    lie(pitch);
    // (as far along it as the other arm can go)
    left.set(0, -0.005, -Math.min(ahead, aiming ? 0.34 : 0.3)).applyQuaternion(LEVEL).add(right);
    item.quaternion.copy(reach(1, right, pole.set(0.8, -1, 0.1))).invert().multiply(LEVEL);
    reach(0, left, pole.set(-0.5, -1, 0));
  };
  /** The angle (about x) a limb hanging straight down turns to point from `from` to `to` (y, z), as rotation.x. */
  const aim = (fy: number, fz: number, ty: number, tz: number) => Math.atan2(-(tz - fz), -(ty - fy));
  return {
    group,
    fit: (at) => (group.userData.fit as (a: typeof at) => void)?.(at),
    animate(phase: number, pitch = 0, aiming = true) {
      stand();
      for (const { joint, part } of joints) joint.rotation.x = part.swing * Math.sin(phase) * part.reach;
      // the knee bends as the leg swings back (the heel coming up), straight as it reaches forward
      for (const { joint, part } of joints) {
        const knee = knees.get(part.name);
        if (knee) knee.rotation.x = Math.min(0, joint.rotation.x) * 1.4;
      }
      if (held && long && elbows.length) holdLong(long.item, long.fore, pitch, aiming);
      else if (held && aiming) joints.find((j) => j.part.name === "rightArm")!.joint.rotation.x = Math.PI / 2 + pitch; // follow the crosshair
    },
    hold(item: THREE.Object3D | undefined, aim: boolean) {
      const arm = wrists[1] ?? joints.find((j) => j.part.name === "rightArm")!.joint;
      for (const c of [...arm.children]) if (c.name.startsWith("weapon:")) arm.remove(c);
      held = aim;
      carried = item;
      if (item) {
        item.position.set(arm.userData.gripX ?? 0, -0.62, 0.02);
        // models are full size, like the figure's own parts, and scale with it
        item.rotation.set(aim ? -Math.PI / 2 : 2.1, 0, 0); // a gun's barrel along the raised arm; a club held up and forward
        arm.add(item);
      }
      long = item && aim && item.userData.fore ? { item, fore: item.userData.fore as number } : undefined;
      if (wrists.length) {
        grasp();
        wrists[1].quaternion.copy(turned);
        if (shape) hands(item ? heldHand(shape, item.name, false, item.userData.grip ?? BAR).fingers : looseHand(shape, false), looseHand(shape, true));
      }
    },
    cheer(up: boolean) {
      for (const { joint, part } of joints) {
        if (part.name.endsWith("Arm")) {
          joint.rotation.x = up ? Math.PI * 0.95 : 0;
          joint.rotation.z = up ? (part.name.startsWith("left") ? 0.25 : -0.25) : 0;
        }
      }
    },
    body(pose: BodyPose, much: number) {
      const mix = (from: number, to: number) => from + (to - from) * much;
      const bend = pose[HELD.bend] * much;
      const hang = (joint: THREE.Object3D, pivot: THREE.Vector3) => {
        // (the back bends at the hips: the head and arms go with it)
        const y = pivot.y - 0.9, z = pivot.z;
        joint.position.set(pivot.x, 0.9 + y * Math.cos(bend) - z * Math.sin(bend), y * Math.sin(bend) + z * Math.cos(bend));
      };
      for (const { joint, part, pivot } of joints) {
        const left = part.name.startsWith("left"), side = left ? -1 : 1;
        if (part.name.endsWith("Arm")) {
          const at = HELD.arms[left ? 0 : 1], out = side * pose[at + 1];
          joint.rotation.set(mix(joint.rotation.x, pose[at] + bend), mix(joint.rotation.y, 0), mix(joint.rotation.z, out));
          hang(joint, pivot);
          // (raised about its own shoulder, as under a parachute: glide)
          const inset = shoulderInset(joint), turn = joint.rotation.z, high = Math.sin(turn / 2) ** 2;
          joint.position.x += inset * (1 - Math.cos(turn)) - side * 0.014 * high;
          joint.position.y += 0.006 * high - inset * Math.sin(turn);
          const elbow = elbows[left ? 0 : 1];
          if (elbow) elbow.rotation.set(mix(elbow.rotation.x, pose[at + 2]), mix(elbow.rotation.y, 0), mix(elbow.rotation.z, side * pose[at + 3]));
        } else if (part.name.endsWith("Leg")) {
          const at = HELD.legs[left ? 0 : 1];
          joint.rotation.set(mix(joint.rotation.x, pose[at]), mix(joint.rotation.y, 0), mix(joint.rotation.z, side * pose[at + 1]));
          joint.position.set(mix(joint.position.x, pivot.x), mix(joint.position.y, pivot.y), mix(joint.position.z, pivot.z));
          const knee = knees.get(part.name), ankle = ankles[left ? 0 : 1];
          if (knee) knee.rotation.x = mix(knee.rotation.x, pose[at + 2]);
          if (ankle) ankle.rotation.set(mix(ankle.rotation.x, pose[at + 3]), mix(ankle.rotation.y, 0), mix(ankle.rotation.z, 0));
        } else if (part.name === "torso") {
          joint.rotation.set(mix(joint.rotation.x, pose[HELD.bend]), mix(joint.rotation.y, 0), mix(joint.rotation.z, 0));
          joint.position.copy(pivot);
        } else {
          joint.rotation.set(mix(joint.rotation.x, pose[HELD.bend] + pose[HELD.nod]), mix(joint.rotation.y, 0), mix(joint.rotation.z, 0));
          hang(joint, pivot);
        }
      }
      // tipped and rolled about the hips, and those at their height off the ground
      group.rotation.x = pose[HELD.lean] * much;
      group.rotation.z = pose[HELD.roll] * much;
      hips.set(0, 0.9 * FIGURE_SCALE, 0).applyEuler(group.rotation);
      group.position.x -= hips.x;
      group.position.y += mix(0.9, pose[HELD.hips]) * FIGURE_SCALE - hips.y;
      group.position.z -= hips.z;
    },
    glide(seconds: number) {
      stand();
      gliding = true;
      showWeapon(false);
      fists();
      const swing = Math.sin(seconds * 1.65);
      for (const {joint, part, pivot} of joints) {
        const side = part.name.startsWith("left") ? -1 : 1;
        if (part.name.endsWith("Arm")) {
          // (raised about its own shoulder: a dressed sleeve's is in from the joint, and turned about that, it swung
          // out clear of the body)
          const turn = side * 2.3, inset = shoulderInset(joint);
          joint.rotation.z = turn;
          joint.position.set(pivot.x + inset * (1 - Math.cos(turn)) - side * 0.014, pivot.y - inset * Math.sin(turn) + 0.006, pivot.z); // (a raised arm takes its shoulder in and up)
          const elbow = elbows[side < 0 ? 0 : 1];
          if (elbow) elbow.rotation.z = side * 0.95;
        } else if (part.name.endsWith("Leg")) {
          joint.rotation.set(0.42 + 0.12*swing + side*0.06, 0, side*0.09);
          const knee = knees.get(part.name);
          if (knee) knee.rotation.x = -0.64 - 0.10*Math.sin(seconds*1.65 - 0.6);
        } else if (part.name === "torso") joint.rotation.x = 0.06 + swing*0.025;
      }
    },
    swim(phase: number) {
      stand();
      group.rotation.x = -SWIM_LEAN;
      for (const { joint, part } of joints) {
        if (part.name === "leftArm") joint.rotation.x = Math.PI + phase; // (straight up past the head, then pulling)
        else if (part.name === "rightArm") joint.rotation.x = phase;
        else if (part.name.endsWith("Leg")) joint.rotation.x = part.swing * 0.35 * Math.sin(phase * 3);
        else joint.rotation.x = 0;
      }
    },
    ride({ left, right, bars, splay = 0 }) {
      stand();
      fists();
      // each foot on its pedal: the thigh and shin to it (two equal bones), the knee forward
      for (const [name, pedal] of [["leftLeg", left], ["rightLeg", right]] as const) {
        const { joint, part } = joints.find((j) => j.part.name === name)!;
        const [, hy, hz] = part.pivot;
        const knee = knees.get(name)!, behind = knee.position.z;
        // (its knee isn't quite under its hip: the pedal's that much further off, whichever way the thigh points)
        for (let k = 0; k < 5; k++) {
          const y = pedal.y + behind * Math.sin(joint.rotation.x), z = pedal.z - behind * Math.cos(joint.rotation.x);
          const bend = Math.acos(Math.min(Math.hypot(y - hy, z - hz), LEG * 0.999) / LEG); // (each bone half the leg: the triangle's base angle)
          joint.rotation.x = aim(hy, hz, y, z) + bend;
          knee.rotation.x = -2 * bend;
        }
        joint.rotation.z = name === "leftLeg" ? -splay : splay; // (its knees apart, round whatever it's astride)
      }
      // leaning forward from the hips until the hands reach the bars (the arms straight to them)
      const hip = PARTS.find((p) => p.name === "torso")!.pivot;
      const arm = joints.find((j) => j.part.name === "rightArm")!.pivot;
      const up = arm.y - hip[1], back = arm.z - hip[2];
      const shoulder = (lean: number) => ({ y: hip[1] + up * Math.cos(lean) + back * Math.sin(lean), z: hip[2] - up * Math.sin(lean) + back * Math.cos(lean) });
      let lo = 0, hi = 1.4;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2, s = shoulder(mid);
        if (Math.hypot(bars.y - s.y, bars.z - s.z) > armLength) lo = mid;
        else hi = mid;
      }
      const lean = (lo + hi) / 2, s = shoulder(lean);
      for (const { joint, part, pivot } of joints) {
        if (part.name.endsWith("Leg")) continue;
        const ry = pivot.y - hip[1], rz = pivot.z - hip[2];
        joint.position.set(pivot.x, hip[1] + ry * Math.cos(lean) + rz * Math.sin(lean), hip[2] - ry * Math.sin(lean) + rz * Math.cos(lean));
        if (part.name === "torso") joint.rotation.x = -lean;
        else if (part.name.endsWith("Arm")) joint.rotation.x = aim(s.y, s.z, bars.y, bars.z);
        else joint.rotation.x = -lean * 0.4; // (the head up, looking ahead)
      }
    },
    sit() {
      stand();
      fists();
      for (const { joint, part } of joints) {
        if (part.name.endsWith("Leg")) joint.rotation.x = Math.PI / 2;
        else if (part.name.endsWith("Arm")) joint.rotation.x = 1.1;
        else joint.rotation.x = 0;
      }
    },
    seat() {
      stand();
      for (const { joint, part } of joints) {
        if (part.name.endsWith("Leg")) {
          joint.rotation.x = Math.PI / 2;
          knees.get(part.name)!.rotation.x = -Math.PI / 2;
        } else if (part.name.endsWith("Arm")) joint.rotation.x = 0.6;
        else joint.rotation.x = 0;
      }
    },
  };
}

/** How far along its stride a figure is after walking `distance` metres. */
export function strideAfter(phase: number, distance: number): number {
  return (phase + (distance / STRIDE) * Math.PI * 2) % (Math.PI * 2);
}

const PALM = 0.668; // metres down a simple figure's arm to the middle of its hand (wardrobe.ts)
const LIE_LIFT = 0.12 * FIGURE_SCALE; // metres: half the body's depth, so a fallen figure lies on the ground

/** Every pedestrian as a figure, one instanced mesh per body part, room for `capacity`. */
export function pedestrianLook(seed: number): Appearance {
  const id = Math.abs(seed) % 10;
  const a = defaultLook(id % 2 ? "Female" : "Male");
  a.build = choices.build[Math.floor(id / 2)];
  a.skin = choices.skin[(id * 5 + 2) % choices.skin.length];
  a.hair = (["Fade","Bob","Curls","Long","Crop","Bun","Swept","Plait","Afro","Ponytail"] as const)[id];
  a.dye = choices.dye[(id*3) % choices.dye.length];
  a.face = choices.face[id % choices.face.length];
  a.top = (["Polo","Baby tee","T-shirt","Varsity jacket","Field jacket","Hoodie","Shirt","Long sleeve tee","Jumper","Moto jacket"] as const)[id];
  a.legs = (["Chinos","Jeans","Joggers","Leggings","Cargo trousers"] as const)[id%5];
  a.topColour = choices.topColour[(id*7+2)%choices.topColour.length];
  a.legColour = (["Navy","Denim","Graphite","Black","Slate"] as const)[id%5];
  a.accessory = "None";
  return a;
}

export function createCrowd(capacity: number, detailed = eryri(), addClose?: (group: THREE.Group) => void, tailored?: Tailored, hands?: Hands) {
  const group = new THREE.Group();
  group.name = "crowd";
  const cap = Math.max(capacity, 1);
  const meshes = PARTS.map((part) => {
    const mesh = new THREE.InstancedMesh(shapeOf(part, detailed)(), new THREE.MeshStandardMaterial({ roughness: 0.85 }), cap);
    if (part.look === "coat" || part.look === "trousers") closeDetail(mesh.material, "twill");
    mesh.name = `crowd:${part.name}`;
    mesh.frustumCulled = false; // they move, so the mesh's bounds are never right for long
    group.add(mesh);
    return mesh;
  });
  // ERYRI: small things (eyes and brows, a beard, long hair, a hood, a zip, police caps and vests, boots, hands),
  // each moving with its part, drawn only on those within TRIM_NEAR (wardrobe.ts)
  const TRIM_NEAR = 42;
  // Everybody's drawn as themselves (likeness.ts, throng.ts) once who they look like has been made; until then, and if there
  // are more of them than there's room for, as the plain figures here. The native renderer takes the two apart.
  const throng = addClose ? createThrong() : undefined;
  /** Who each looks like (looks.ts; -1, nobody that's made), and their own colours. */
  const identity = new Int16Array(cap).fill(-1), own = new Float64Array(cap * 4);
  /** How each is walking (walkers.ts): kept by who they are, not which place they're in. */
  const walks = new WeakMap<Pedestrian, Float64Array>();
  /** The native game's hands, if it lends them: they draw whoever's as they'd ordinarily be. */
  const walkers = hands && throng ? createWalkers(cap, hands) : undefined;
  // the one being made: seconds of work on a slow machine, so a few milliseconds of it a frame, unless there's a thread for it
  let making: { id: number; job: Job<Likeness> } | undefined;
  const MAKING = 3;
  /** What a thrown body's worked out on, for each look (its joints are where its own are). */
  const rigs = new Map<number, ReturnType<typeof buildHumanFigure>>(), ats = new Map<number, Likeness["at"]>();
  const take = (id: number, one: Likeness) => { ats.set(id, one.at); throng!.take(id, one); };
  const wanted = (id: number) => {
    if (making) return;
    const sent = tailored?.(id);
    if (sent) take(id, likenessFrom(sent));
    else if (sent !== null) making = { id, job: crowdJob(id) };
  };
  const place = new THREE.Matrix4(), feet = new THREE.Matrix4(), size = new THREE.Vector3(), as: number[] = [];
  // a region's great shaggy man (shaggy.ts): himself this near, being twice the size, and a wide plain figure further off
  const SHAGGY_NEAR = 75, SHAGGY_MAKE = 200;
  const shaggy = new Uint8Array(cap);
  let great: { figure: ReturnType<typeof buildHumanFigure>; step: ReturnType<typeof createLocomotion> } | undefined, growing: Job<Shaggy> | undefined;
  const grow = () => {
    const sent = tailored?.(SHAGGY);
    if (sent === null) return;
    let made = sent ? shaggyFrom(sent) : undefined;
    if (!made) for (const until = Date.now() + MAKING, job = (growing ??= shaggyParts()); !made && Date.now() < until; ) { const next = job.next(); if (next.done) made = next.value; }
    if (!made) return;
    growing = undefined;
    const figure = buildHumanFigure(4242, true, true);
    wearShaggy(figure, made);
    figure.group.visible = false;
    great = { figure, step: createLocomotion(figure) };
    addClose!(figure.group);
  };
  const outfits: Outfit[] = [];
  const sizes = new Float32Array(cap*3);
  const proportion = new THREE.Vector3();
  const trim = (detailed ? accessories() : []).map((item) => {
    const mesh = new THREE.InstancedMesh(item.geometry, new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: item.geometry.hasAttribute("color") }), cap);
    mesh.frustumCulled = false;
    mesh.name = "crowd:" + item.name;
    mesh.count = 0;
    group.add(mesh);
    return { mesh, source: meshes[PARTS.findIndex((p) => p.name === item.joint)], colour: item.colour };
  });
  // the guns of whoever's armed, each in one piece
  const GUNS_NEAR = 120;
  const armed = (id: NonNullable<Pedestrian["gun"]>) => {
    const mesh = new THREE.InstancedMesh(weaponGeometry(id)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), cap);
    mesh.frustumCulled = false;
    mesh.name = `crowd:${id}`;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  };
  const guns = { pistol: armed("pistol"), carbine: armed("carbine"), assault_rifle: armed("assault_rifle") };
  const white = new THREE.Color(1, 1, 1);
  // where a limb's come off: raw, on it and on what it came off (made once there's one)
  const STUMPS = 64, STUMP_NEAR = 60;
  const stumps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 5).scale(1, 0.45, 1), new THREE.MeshStandardMaterial({ roughness: 0.35 }), STUMPS);
  stumps.frustumCulled = false;
  stumps.name = "crowd:stumps";
  stumps.setColorAt(0, white);
  stumps.count = 0;
  group.add(stumps);
  const raw = new THREE.Color(0x4a0508), seat = new THREE.Matrix4();
  const stump = (part: THREE.Matrix4, down: number, wide: number) => {
    if (stumps.count >= STUMPS) return;
    stumps.setMatrixAt(stumps.count, seat.makeScale(wide, 1, wide).setPosition(0, down, 0).premultiply(part));
    stumps.setColorAt(stumps.count++, raw);
  };
  /** How someone with a gun has it: where it is (before their size), the way it points, and how far their shoulders are
   * turned to it; `left`, the hand to a pistol that's aimed. */
  const HOLDS = {
    long: {
      aims: { at: [0.1, 1.5, -0.45], way: [0, 0, -1], turned: -0.62, left: undefined },
      carries: { at: [0.1, 1.04, -0.28], way: [-0.6, -0.6, -0.53], turned: -0.25, left: undefined },
    },
    pistol: {
      aims: { at: [0.02, 1.54, -0.6], way: [0, 0, -1], turned: 0, left: [-0.05, -0.035, 0.03] },
      carries: { at: [0.27, 0.86, -0.27], way: [0, -0.85, -0.5], turned: 0, left: undefined },
    },
  } as const;
  /** The gun and the parts of whoever holds it that aren't as they'd be without, each from their feet: both hands on it,
   * their arms (one piece each) as long as that takes. Worked out here for each gun, not when the first officer draws one. */
  const holding = (id: NonNullable<Pedestrian["gun"]>, aims: boolean) => {
    const how = HOLDS[id === "pistol" ? "pistol" : "long"][aims ? "aims" : "carries"], { grip, other } = buildWeaponMesh(id)!.userData as { grip: Grip; other?: Grip };
    const v = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]), to = v(how.at);
    const gun = new THREE.Matrix4().lookAt(new THREE.Vector3(), v(how.way), new THREE.Vector3(0, 1, 0)).setPosition(to);
    const shoulders = new THREE.Matrix4().makeRotationY(how.turned), parts: [number, THREE.Matrix4][] = [];
    const place = (name: string) => { const k = PARTS.findIndex((p) => p.name === name); return { k, from: v(PARTS[k].pivot).applyMatrix4(shoulders) }; };
    if (how.turned) { const { k, from } = place("torso"); parts.push([k, shoulders.clone().setPosition(from)]); }
    const left = other?.at ?? how.left;
    for (const [name, hand] of [["rightArm", grip.at], ["leftArm", left]] as const) {
      if (!hand) continue;
      const { k, from } = place(name), arm = v(hand).applyMatrix4(gun).sub(from), long = arm.length();
      parts.push([k, new THREE.Matrix4().compose(from, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), arm.normalize()), new THREE.Vector3(1, long / PALM, 1))]);
    }
    return { gun, parts };
  };
  const both = (id: NonNullable<Pedestrian["gun"]>) => ({ aims: holding(id, true), carries: holding(id, false) });
  const held = { pistol: both("pistol"), carbine: both("carbine"), assault_rifle: both("assault_rifle") };
  const colour = new THREE.Color();
  // everyone's clothes, a colour per part: only those drawn are packed into the meshes, at the front, so
  // each figure's colours go with them into whichever place they're drawn in
  const clothes = new Float32Array(cap * PARTS.length * 3);
  /** Dress figure `i`: as police, a dealer, Dewi (`hairy`), or in clothes chosen by `seed` (by default its number). */
  const dress = (i: number, police: boolean, dealer = false, seed = i, hairy = false, service?: Service) => {
    const theirs = coloursOf(seed), plain = !police && !service && !hairy && !dealer;
    identity[i] = hairy || !throng ? -1 : service ? serviceLook(service, seed) : police ? serviceLook("police", seed) : dealer ? dealerLook(seed) : streetLook(seed);
    own.set(theirs, 4 * i);
    if (dealer) own.set([fabric.Black, fabric.Slate], 4 * i + 2); // (dark clothes, whoever they are)
    shaggy[i] = hairy ? 1 : 0;
    const cloth = (look: Part["look"]) => {
      if (throng && (plain || (!hairy && (look === "skin" || (look === "hair" && !police))))) return theirs[["skin", "hair", "coat", "trousers"].indexOf(look)];
      if (service && UNIFORM[service][look] !== undefined) return UNIFORM[service][look]!;
      return colourFor(look, seed, police, dealer, hairy);
    };
    PARTS.forEach((part, k) => {
      colour.setHex(cloth(part.look));
      clothes.set([colour.r, colour.g, colour.b], (i * PARTS.length + k) * 3);
    });
    if (detailed || throng) {
      const long = throng && plain ? Math.abs(seed) % 2 === 1 : !police && !hairy && seed % 4 === 1;
      const width = throng && plain ? [1,0.89,1.05,1.11,1.16][Math.floor((Math.abs(seed) % 10)/2)] * (long ? 0.92 : 1) : pick([0.87,0.94,1,1.06,1.14],seed,8);
      sizes.set(hairy ? [1.55,1.02,1.7] : [width,pick([0.94,0.97,1,1.03],seed,9),width],i*3);
      outfits[i] = {
        style: police ? 0 : pick([1,2,3,4,5,6],seed,10),
        hair: cloth("hair"),
        coat: cloth("coat"),
        skin: cloth("skin"),
        police: police && !service, long, beard: hairy || (!long && seed % 3 === 0), hood: dealer || (!police && seed % 2 === 0),
      };
    }
  };
  for (let i = 0; i < cap; i++) dress(i, false);
  for (const m of meshes) m.setColorAt(0, colour); // (makes the meshes' colour arrays)

  const phase = new Float32Array(cap);
  const lastX = new Float32Array(cap).fill(NaN);
  const lastZ = new Float32Array(cap).fill(NaN);
  const body = new THREE.Matrix4();
  const joint = new THREE.Matrix4();
  const swing = new THREE.Matrix4();
  const out = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const tip = new THREE.Quaternion();
  const one = new THREE.Vector3(FIGURE_SCALE, FIGURE_SCALE, FIGURE_SCALE);
  const sized = new THREE.Vector3(); // one figure's own size (Dewi's twice the rest)
  const up = new THREE.Vector3(0, 1, 0);
  const across = new THREE.Vector3(1, 0, 0);
  const forward = new THREE.Vector3(0, 0, 1);
  const spin = new THREE.Quaternion();
  const flail = new THREE.Matrix4();
  // a ragdoll turns about the middle of the body, not the feet (figures are drawn scaled)
  const centre = new THREE.Matrix4().makeTranslation(0, -0.9, 0);

  /** What was worked out for a body that's come to rest, while it's still where it was: a street of them, limb by limb, was
   * worked out every frame. */
  const resting = new WeakMap<Ragdoll, { x: number; y: number; z: number; body: THREE.Matrix4; parts?: Float32Array[] }>();
  const restOf = (rag: Ragdoll) => {
    const rest = rag.settled ? resting.get(rag) : undefined;
    return rest && rest.x === rag.x && rest.y === rag.y && rest.z === rag.z ? rest : undefined;
  };
  /** Where a ragdoll's body is: thrown there, tumbled and rolled, the middle of it at its height. */
  const thrown = (rag: Ragdoll, scale: number) => {
    const rest = restOf(rag);
    if (rest) return body.copy(rest.body);
    pos.set(rag.x, rag.y, rag.z);
    quat.copy(turn.setFromAxisAngle(up, rag.heading)).multiply(tip.setFromAxisAngle(across, rag.pitch)).multiply(spin.setFromAxisAngle(forward, rag.roll));
    body.compose(pos, quat, sized.copy(one).multiplyScalar(scale)).multiply(centre);
    if (rag.settled) resting.set(rag, { x: rag.x, y: rag.y, z: rag.z, body: body.clone() });
    return body;
  };
  /** Somebody drawn as they are, in one piece or several: false if there's no room for them. */
  const asThemselves = (i: number, id: number, who: Pedestrian, pose: PedestrianPose, away: number, groundHeight: (x: number, z: number, who?: Pedestrian) => number, dt: number): boolean => {
    const cloth = own.subarray(4 * i, 4 * i + 4), scale = (who.scale ?? 1) * sizes[3 * i + 1], { rag } = pose;
    let walk = walkers?.row(who) ?? walks.get(who);
    if (!walk) walks.set(who, (walk = newRow(new Float64Array(ROW), i, pose.x, pose.z)));
    if (rag) {
      walk[WAS_X] = pose.x;
      walk[WAS_Z] = pose.z;
      let rig = rigs.get(id);
      if (!rig) {
        rigs.set(id, (rig = buildHumanFigure(0, true, true)));
        rig.fit(ats.get(id)!);
      }
      thrown(rag, scale);
      // (blown to bits, there's no middle to draw)
      const middle = rag.off?.[TORSO] !== GONE;
      if (middle) {
        as.length = 0;
        for (const l of rag.limbs) as.push(l.angle, l.out);
        as.push(rag.lying, ...COMES_OFF.map((k) => (rag.off?.[k] ? 1 : 0)));
        const how = throng!.limp(who, 0, as, (into, k) => limpInto(rig!, rag, rag.off, into, k));
        if (how === undefined || !throng!.put(id, body, how, cloth, away)) return false;
      }
      for (const k of rag.off ? COMES_OFF : []) {
        const off = rag.off![k], wide = HANGS[k].middle < -0.4 ? 1.25 : 1, [x, y, z] = PARTS[k].pivot;
        if (!off) continue;
        if (off !== GONE) {
          // (one pose for that part of everybody who looks like this: where it is now is severed.ts's)
          const at = rig.group.getObjectByName(PARTS[k].name)!.parent!.position, part = throng!.limp(rig, k, [1], (into, p) => partInto(rig!, k, into, p));
          severedMatrix(off, k, scale, out);
          if (part !== undefined) throng!.put(id, place.multiplyMatrices(out, feet.makeTranslation(-at.x, -at.y, -at.z)), part, cloth, away);
          if (away < STUMP_NEAR) stump(out, 0, wide);
        }
        if (middle && away < STUMP_NEAR) stump(out.multiplyMatrices(body, joint.makeTranslation(x, y, z)), 0, wide);
      }
      return true;
    }
    const gun = who.gun, held = gun && pose.fallen === 0 ? (who.aims ? "aims" : "carries") : undefined;
    const at = strode(walk, pose.x, pose.z, dt, scale, !pose.fallen, !!gun, held);
    if (footing(walk, pose.x, pose.z, away)) walk[FOOT_Y] = groundHeight(pose.x, pose.z, who);
    if (pose.fallen) {
      pos.set(pose.x, walk[FOOT_Y] + LIE_LIFT * pose.fallen, pose.z);
      quat.copy(turn.setFromAxisAngle(up, pose.heading)).multiply(tip.setFromAxisAngle(across, (-Math.PI / 2) * pose.fallen));
      place.compose(pos, quat, size.setScalar(scale));
    } else {
      // (on their feet, only turned about the upright: the same matrix, written straight in)
      const s = Math.sin(pose.heading) * scale, c = Math.cos(pose.heading) * scale;
      place.set(c, 0, s, pose.x, 0, scale, 0, walk[FOOT_Y], -s, 0, c, pose.z, 0, 0, 0, 1);
    }
    return throng!.put(id, place, at, cloth, away, !!held);
  };

  return {
    group,
    /** Everybody who's drawn as themselves: a group to put in the scene, or for the native renderer to take. */
    throng,
    walkers,
    capacity: cap,
    dress,
    /** Pose everyone; those beyond `range` of the viewer are not drawn. Returns how many are drawn. */
    update(
      peds: Pedestrian[],
      graph: WalkGraph,
      groundHeight: (x: number, z: number, who?: Pedestrian) => number,
      viewerX: number,
      viewerZ: number,
      range: number,
      _dt: number,
    ): number {
      const count = Math.min(peds.length, cap);
      let drawn = 0, themselves = 0, nearest = Infinity, next = -1;
      throng?.begin();
      if (making) for (const until = Date.now() + MAKING; making && Date.now() < until; ) {
        const done = making.job.next();
        if (done.done) { take(making.id, done.value); making = undefined; }
      }
      for (const item of trim) item.mesh.count = 0;
      for (const mesh of Object.values(guns)) mesh.count = 0;
      stumps.count = 0;
      if (great) great.figure.group.visible = false;
      // (those the native side's drawn are done with; the others, and all of them in the web game, are drawn here)
      const left = walkers ? hands!.draw(peds, walkers.of, walkers.rows, identity, own, sizes, throng!.made, groundHeight, viewerX, viewerZ, range, _dt, walkers.left) : count;
      if (walkers) themselves = walkers.left[left];
      for (let n = 0; n < left; n++) {
        const i = walkers ? walkers.left[n] : n;
        const pose = pedestrianPoseInto(peds[i], graph, POSE);
        const near = Math.hypot(pose.x - viewerX, pose.z - viewerZ) <= range;
        if (!near) {
          lastX[i] = NaN;
          continue;
        }
        const moved = Number.isNaN(lastX[i]) ? 0 : Math.hypot(pose.x - lastX[i], pose.z - lastZ[i]);
        if (moved < 3 && pose.fallen === 0) phase[i] = strideAfter(phase[i], moved);
        lastX[i] = pose.x;
        lastZ[i] = pose.z;
        if (shaggy[i] && addClose) {
          const away = Math.hypot(pose.x - viewerX, pose.z - viewerZ);
          if (!great && away < SHAGGY_MAKE) grow();
          if (great && !great.figure.group.visible && away < SHAGGY_NEAR && whole(pose)) {
            const f = great.figure.group, size = peds[i].scale ?? 1, floor = groundHeight(pose.x, pose.z, peds[i]);
            const dx = (pose.x - f.position.x) / size, dz = (pose.z - f.position.z) / size;
            f.visible = true;
            themselves++;
            if (pose.fallen || pose.rag) { layShaggy(great.figure, pose, floor, size); continue; }
            f.position.set(pose.x, floor, pose.z);
            f.rotation.set(0, pose.heading, 0);
            f.scale.setScalar(size);
            // (his own great strides, not twice as many of anyone's)
            great.step(dx, dz, _dt, 0, false, pose.heading);
            continue;
          }
        }
        if (throng && identity[i] >= 0) {
          const away = Math.hypot(pose.x - viewerX, pose.z - viewerZ), id = identity[i];
          if (throng.has(id)) {
            if (asThemselves(i, id, peds[i], pose, away, groundHeight, _dt)) { themselves++; continue; }
          } else if (away < nearest) { nearest = away; next = id; }
        }
        // drawn in the next place: their clothes go there with them
        const slot = drawn++;
        for (let k = 0; k < PARTS.length; k++) {
          const from = (i * PARTS.length + k) * 3;
          (meshes[k].instanceColor!.array as Float32Array).set(clothes.subarray(from, from + 3), slot * 3);
        }
        const rag = pose.rag;
        if (rag) {
          thrown(rag, peds[i].scale ?? 1);
        } else {
          pos.set(pose.x, groundHeight(pose.x, pose.z, peds[i]) + LIE_LIFT * pose.fallen, pose.z);
          quat.copy(turn.setFromAxisAngle(up, pose.heading)).multiply(tip.setFromAxisAngle(across, (-Math.PI / 2) * pose.fallen));
          body.compose(pos, quat, sized.copy(one).multiplyScalar(peds[i].scale ?? 1));
        }
        if ((detailed || identity[i] >= 0) && !rag) body.scale(proportion.fromArray(sizes,i*3));
        const walking = pose.fallen === 0 && moved > 1e-4 ? 1 : 0;
        const rest = rag && !rag.off ? restOf(rag) : undefined;
        if (rest?.parts) {
          for (let k = 0; k < PARTS.length; k++) (meshes[k].instanceMatrix.array as Float32Array).set(rest.parts[k], slot * 16);
        } else if (rag) {
          PARTS.forEach((part, k) => {
            joint.makeTranslation(part.pivot[0], part.pivot[1], part.pivot[2]);
            const j = part.name === "hair" ? HEAD : k, off = rag.off?.[j];
            if (off) {
              // (it's come off: severed.ts)
              meshes[k].setMatrixAt(slot, severedMatrix(off, j, peds[i].scale ?? 1, out));
              if (off === GONE || j !== k || Math.hypot(pose.x - viewerX, pose.z - viewerZ) > STUMP_NEAR) return;
              const wide = HANGS[j].middle < -0.4 ? 1.25 : 1;
              stump(out, 0, wide);
              if (rag.off![TORSO] !== GONE) stump(out.multiplyMatrices(body, joint), 0, wide);
              return;
            }
            const limb = rag.limbs[j], flung = rag.limbs[(j + 3) % rag.limbs.length].angle * 0.5; // (the hair goes with the head)
            const loose = part.pivot[0] ? 1 : 0.35; // (a back and a neck bend less than an arm)
            swing.makeRotationX(limb.angle * loose).multiply(flail.makeRotationZ(flung * loose * (1 - rag.lying) + Math.sign(part.pivot[0]) * limb.out * rag.lying));
            out.multiplyMatrices(body, joint).multiply(swing);
            meshes[k].setMatrixAt(slot, out);
          });
          if (rest) rest.parts = PARTS.map((_, k) => (meshes[k].instanceMatrix.array as Float32Array).slice(slot * 16, slot * 16 + 16));
        } else {
          // on their feet: each part is the body, moved to its pivot, swung about x. Written straight into the
          // instance arrays (the same matrices as body × translation × rotation, without building and multiplying
          // three a part: the Switch posed 80 people a frame in 2.5 ms that way)
          const b = body.elements;
          const sw = Math.sin(phase[i]) * walking;
          for (let k = 0; k < PARTS.length; k++) {
            const part = PARTS[k];
            const [px, py, pz] = part.pivot;
            const a = part.swing * sw * part.reach;
            const c = Math.cos(a), sn = Math.sin(a);
            const e = meshes[k].instanceMatrix.array as Float32Array;
            const o = slot * 16;
            e[o] = b[0]; e[o + 1] = b[1]; e[o + 2] = b[2]; e[o + 3] = b[3];
            e[o + 4] = c * b[4] + sn * b[8]; e[o + 5] = c * b[5] + sn * b[9]; e[o + 6] = c * b[6] + sn * b[10]; e[o + 7] = c * b[7] + sn * b[11];
            e[o + 8] = c * b[8] - sn * b[4]; e[o + 9] = c * b[9] - sn * b[5]; e[o + 10] = c * b[10] - sn * b[6]; e[o + 11] = c * b[11] - sn * b[7];
            e[o + 12] = b[0] * px + b[4] * py + b[8] * pz + b[12];
            e[o + 13] = b[1] * px + b[5] * py + b[9] * pz + b[13];
            e[o + 14] = b[2] * px + b[6] * py + b[10] * pz + b[14];
            e[o + 15] = b[3] * px + b[7] * py + b[11] * pz + b[15];
          }
        }
        // armed: their gun, and their hands on it
        const gun = peds[i].gun;
        if (gun && !rag && pose.fallen === 0) {
          const { gun: at, parts } = held[gun][peds[i].aims ? "aims" : "carries"];
          for (const [k, m] of parts) meshes[k].setMatrixAt(slot, out.multiplyMatrices(body, m));
          if (Math.hypot(pose.x - viewerX, pose.z - viewerZ) < GUNS_NEAR) {
            guns[gun].setMatrixAt(guns[gun].count, out.multiplyMatrices(body, at));
            guns[gun].setColorAt(guns[gun].count++, white);
          }
        }
        // ERYRI: their details, on those near, each where its part is now
        if (trim.length && Math.hypot(pose.x - viewerX, pose.z - viewerZ) < TRIM_NEAR)
          for (const item of trim) {
            const tint = item.colour(outfits[i]);
            if (tint === undefined) continue;
            item.source.getMatrixAt(slot, out);
            item.mesh.setMatrixAt(item.mesh.count, out);
            item.mesh.setColorAt(item.mesh.count++, colour.setHex(tint));
          }
      }
      for (const m of meshes) {
        m.count = drawn;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
      for (const mesh of [...trim.map((item) => item.mesh), ...Object.values(guns), stumps])
        if (mesh.count) {
          mesh.instanceMatrix.needsUpdate = true;
          mesh.instanceColor!.needsUpdate = true;
        }
      throng?.end();
      if (next >= 0) wanted(next);
      return drawn + themselves;
    },
  };
}
