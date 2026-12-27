// A BMX, laid out for the people's figure as the bicycle is (bikeMesh.ts), and turned by the same turnBike: small wheels,
// a low frame, its saddle well down out of the way (you ride it stood on the pedals), high bars and pegs on the hubs.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FIGURE_SCALE } from "../npc/human";
import { buildNitroFlames } from "../player/nitroFx";
import { BB, crankParts, pedalAt, wheelParts } from "./bikeMesh";
import { type Parts, painted, tube } from "./parts";

/** Its wheels' radius, in the figure's own units (a 20 inch wheel's). */
export const BMX_WHEEL = 0.26;
const REAR = new THREE.Vector3(0, BMX_WHEEL, 0.44);
const FRONT = new THREE.Vector3(0, BMX_WHEEL, -0.52);
const SEAT = new THREE.Vector3(0, 0.56, 0.2);
const HEAD_TOP = new THREE.Vector3(0, 0.66, -0.4);
const HEAD_FOOT = new THREE.Vector3(0, 0.52, -0.44);
/** Where the hands go: the bars' grips, each side. */
export const BMX_BARS = new THREE.Vector3(0.26, 0.98, -0.38);

const BLACK = 0x1b1b1b;
const STEEL = 0x9aa0a6;

function frameParts(parts: Parts, colour: number) {
  tube(parts, SEAT, HEAD_TOP, 0.02, colour);
  tube(parts, BB, SEAT, 0.02, colour);
  tube(parts, BB, HEAD_FOOT, 0.024, colour);
  tube(parts, HEAD_FOOT, HEAD_TOP, 0.026, colour);
  for (const s of [-1, 1]) {
    const side = (v: THREE.Vector3) => v.clone().setX(s * 0.045);
    tube(parts, side(BB), side(REAR), 0.013, colour);
    tube(parts, side(SEAT), side(REAR), 0.012, colour);
    tube(parts, side(HEAD_FOOT), side(FRONT), 0.014, colour);
    for (const hub of [REAR, FRONT]) tube(parts, side(hub), hub.clone().setX(s * 0.13), 0.018, STEEL); // the pegs
    // the bars: out and up from the stem, and across the top to each grip
    const foot = new THREE.Vector3(s * 0.04, HEAD_TOP.y + 0.04, HEAD_TOP.z - 0.02), bend = new THREE.Vector3(s * 0.13, BMX_BARS.y, BMX_BARS.z);
    tube(parts, foot, bend, 0.013, STEEL);
    tube(parts, bend, BMX_BARS.clone().setX(s * (BMX_BARS.x + 0.05)), 0.013, STEEL);
    tube(parts, BMX_BARS.clone().setX(s * (BMX_BARS.x - 0.05)), BMX_BARS.clone().setX(s * (BMX_BARS.x + 0.06)), 0.021, BLACK);
  }
  const cross = BMX_BARS.y - 0.12;
  tube(parts, new THREE.Vector3(-0.1, cross, BMX_BARS.z - 0.005), new THREE.Vector3(0.1, cross, BMX_BARS.z - 0.005), 0.016, colour); // the crossbar, in its pad
  tube(parts, HEAD_TOP, new THREE.Vector3(0, HEAD_TOP.y + 0.05, HEAD_TOP.z - 0.02), 0.03, BLACK); // the stem
  tube(parts, SEAT, new THREE.Vector3(0, 0.62, 0.22), 0.012, STEEL);
  painted(parts, new THREE.BoxGeometry(0.1, 0.04, 0.22).translate(0, 0.635, 0.21), BLACK);
  tube(parts, BB.clone().setX(0.05).add(new THREE.Vector3(0, 0.09, 0)), REAR.clone().setX(0.05).add(new THREE.Vector3(0, 0.03, 0)), 0.005, BLACK); // the chain
  tube(parts, BB.clone().setX(0.05).add(new THREE.Vector3(0, -0.09, 0)), REAR.clone().setX(0.05).add(new THREE.Vector3(0, -0.03, 0)), 0.005, BLACK);
}

// one geometry a colour and one material for them all, as the bicycles have
const made = new Map<string, THREE.BufferGeometry>();
let material: THREE.MeshStandardMaterial | undefined;
function geometry(key: string, make: (parts: Parts) => void): THREE.BufferGeometry {
  let g = made.get(key);
  if (!g) {
    const parts: Parts = [];
    make(parts);
    made.set(key, (g = mergeGeometries(parts)!));
  }
  return g;
}

/** A BMX in paint `colour`. `ridden`: its wheels and cranks apart, to turn (bikeMesh.ts turnBike); else a single draw. */
export function buildBmxMesh(colour = 0xd81e5b, ridden = false): THREE.Group {
  const bike = new THREE.Group();
  bike.name = "bmx";
  bike.scale.setScalar(FIGURE_SCALE);
  bike.userData.colour = colour;
  material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });
  const mesh = (g: THREE.BufferGeometry, name: string) => {
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.castShadow = true;
    return m;
  };
  const wheel = geometry("wheel", (parts) => wheelParts(parts, BMX_WHEEL)), cranks = geometry("crank", crankParts);
  if (!ridden) {
    const moved = (g: THREE.BufferGeometry, p: THREE.Vector3) => g.clone().translate(p.x, p.y, p.z);
    bike.add(mesh(geometry(`parked:${colour}`, (parts) => {
      frameParts(parts, colour);
      parts.push(moved(wheel, REAR), moved(wheel, FRONT), moved(cranks.clone().rotateX(0.6), BB));
    }), "frame"));
    return bike;
  }
  bike.add(mesh(geometry(`frame:${colour}`, (parts) => frameParts(parts, colour)), "frame"));
  for (const [name, hub] of [["wheel:rear", REAR], ["wheel:front", FRONT]] as const) {
    const w = mesh(wheel, name);
    w.position.copy(hub);
    bike.add(w);
  }
  const crank = mesh(cranks, "crank");
  crank.position.copy(BB);
  for (const side of [-1, 1] as const) {
    const pedal = new THREE.Object3D();
    pedal.name = side > 0 ? "pedal:right" : "pedal:left";
    pedal.position.copy(pedalAt(0, side).sub(BB));
    crank.add(pedal);
  }
  bike.add(crank, buildNitroFlames([[0, BMX_WHEEL, REAR.z + 0.12]], 1.3));
  const bars = new THREE.Object3D();
  bars.name = "bars";
  bars.position.set(0, BMX_BARS.y, BMX_BARS.z);
  bike.add(bars);
  return bike;
}
