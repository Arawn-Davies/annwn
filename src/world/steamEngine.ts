import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ENGINE_LENGTH } from "./rollingStock";

/**
 * A steam tank engine (an 0-6-2, as worked many a branch), its chimney along -Z: the boiler and smokebox, a tank each
 * side, the cab and the bunker behind it, in black, with red buffer beams and brass on the dome. Its wheels and rods go
 * round (`turnWheels`) while it's near enough to see.
 */

const BLACK = 0x16181b, RED = 0x9c1f1c, BRASS = 0xb99243, STEEL = 0x9aa0a5, DARK = 0x0c0d0e, COAL = 0x101113, WOOD = 0x5a4630, CREAM = 0xe9e2c8;
const DRIVERS = [-2.3, -0.45, 1.4], TRAILER = 3.5, WHEEL = 0.62, SMALL = 0.45, CRANK = 0.3, GAUGE = 0.72, RODS = 0.98;
const CROSSHEAD = -3.25; // (where the piston's rod ends, half way through its stroke)

type Bit = { g: THREE.BufferGeometry; hex: number };
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex = BLACK): Bit => ({ g: new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex });
/** A round bar along the engine from `z0` to `z1`. */
const barrel = (r: number, z0: number, z1: number, x: number, y: number, hex = BLACK, r1 = r, sides = 24): Bit => ({
  g: new THREE.CylinderGeometry(r1, r, z1 - z0, sides).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2),
  hex,
});
const upright = (r0: number, r1: number, h: number, x: number, y: number, z: number, hex = BLACK): Bit => ({ g: new THREE.CylinderGeometry(r1, r0, h, 18).translate(x, y + h / 2, z), hex });

let coat: THREE.MeshStandardMaterial | undefined;
/** `bits` in one, each in its colour. */
function inOne(bits: Bit[], name: string): THREE.Mesh {
  const c = new THREE.Color();
  const parts = bits.map(({ g, hex }) => {
    const p = g.index ? g.toNonIndexed() : g, n = p.getAttribute("position").count, rgb = new Float32Array(n * 3);
    p.deleteAttribute("uv");
    c.setHex(hex);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    return p.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  });
  const m = new THREE.Mesh(mergeGeometries(parts)!, (coat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 })));
  m.name = name;
  m.castShadow = true;
  return m;
}

/** A wheel of radius `r` across the engine at `x`: its tyre, its spokes and its boss, the cranked ones weighted opposite
 * their pin (`pin`: which way that is from the middle, radians). */
function wheel(r: number, x: number, pin?: number): Bit[] {
  const across = (g: THREE.BufferGeometry) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  const out: Bit[] = [{ g: across(new THREE.TorusGeometry(r - 0.05, 0.06, 6, 28)), hex: STEEL }, { g: new THREE.CylinderGeometry(0.13, 0.13, 0.16, 12).rotateZ(Math.PI / 2).translate(x, 0, 0), hex: BLACK }];
  const spokes = r > 0.5 ? 12 : 9;
  for (let k = 0; k < spokes; k++) out.push({ g: across(new THREE.BoxGeometry(0.05, r - 0.1, 0.05).translate(0, (r - 0.1) / 2, 0).rotateZ((k / spokes) * Math.PI * 2)), hex: BLACK });
  if (pin !== undefined) {
    out.push({ g: across(new THREE.CylinderGeometry(r - 0.08, r - 0.08, 0.06, 10, 1, false, 0, 1.5).rotateX(Math.PI / 2)).rotateX(-pin + 0.75 + Math.PI), hex: BLACK });
    out.push({ g: new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10).rotateZ(Math.PI / 2).translate(x + Math.sign(x) * 0.12, Math.sin(pin) * CRANK, -Math.cos(pin) * CRANK), hex: STEEL });
  }
  return out;
}

function body(): Bit[] {
  const out: Bit[] = [];
  // the frames, the running plate, the beams and buffers
  out.push(box(1.9, 0.4, 9.3, 0, 1.0, 0, DARK), box(2.6, 0.06, 9.6, 0, 1.3, 0));
  for (const end of [-1, 1]) {
    out.push(box(2.5, 0.45, 0.12, 0, 1.06, end * 4.82, RED), box(0.12, 0.25, 0.3, 0, 1.0, end * 5.0, STEEL));
    for (const x of [-0.87, 0.87]) {
      out.push(barrel(0.12, end > 0 ? 4.85 : -5.35, end > 0 ? 5.35 : -4.85, x, 1.06, BLACK));
      out.push(barrel(0.23, end > 0 ? 5.35 : -ENGINE_LENGTH / 2, end > 0 ? ENGINE_LENGTH / 2 : -5.35, x, 1.06, STEEL));
    }
  }
  // the boiler, its bands, the smokebox on its saddle and the door in its front
  out.push(barrel(0.7, -2.95, 1.45, 0, 2.3), barrel(0.77, -4.25, -2.95, 0, 2.3, DARK), box(1.25, 0.75, 1.25, 0, 1.6, -3.6, DARK));
  for (const z of [-2.9, -1.6, 0.2]) out.push(barrel(0.715, z, z + 0.05, 0, 2.3, BRASS));
  out.push(barrel(0.6, -4.33, -4.25, 0, 2.3, DARK, 0.63), barrel(0.05, -4.44, -4.33, 0, 2.3, STEEL), box(0.5, 0.04, 0.03, 0, 2.3, -4.42, STEEL), box(0.03, 0.45, 0.03, 0.05, 2.2, -4.44, STEEL));
  // the chimney, the dome, the safety valves and the whistle
  out.push(upright(0.3, 0.2, 0.18, 0, 2.95, -3.65, DARK), upright(0.2, 0.23, 0.62, 0, 3.1, -3.65, DARK), upright(0.27, 0.27, 0.07, 0, 3.7, -3.65, DARK));
  out.push(upright(0.36, 0.33, 0.34, 0, 2.9, -1.0, BRASS), { g: new THREE.SphereGeometry(0.33, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3.24, -1.0), hex: BRASS });
  for (const x of [-0.12, 0.12]) out.push(upright(0.07, 0.07, 0.35, x, 2.95, 0.75, BRASS));
  out.push(upright(0.025, 0.025, 0.4, 0.45, 2.85, 1.2, BRASS));
  // a tank each side, lined, with its filler
  for (const s of [-1, 1]) {
    out.push(box(0.55, 1.25, 4.0, s * 1.02, 1.95, -0.55));
    for (const [y, h, z, d] of [[2.48, 0.025, -0.55, 3.8], [1.42, 0.025, -0.55, 3.8], [1.95, 1.08, -2.44, 0.025], [1.95, 1.08, 1.34, 0.025]]) out.push(box(0.01, h, d, s * 1.3, y, z, RED));
    out.push(upright(0.17, 0.17, 0.12, s * 1.02, 2.57, -1.7, DARK));
    out.push(box(0.03, 0.03, 3.6, s * 0.76, 2.78, -1.6, STEEL)); // (the handrail)
    out.push(barrel(0.3, -4.1, -3.15, s * RODS, 0.98, BLACK), barrel(0.31, -4.14, -4.1, s * RODS, 0.98, STEEL)); // (the cylinder)
    out.push(box(0.09, 0.05, 1.0, s * RODS, 1.12, -2.65, STEEL)); // (its slide bar)
    for (const z of [1.75, 3.3]) out.push(box(0.4, 0.04, 0.35, s * 1.15, 0.62, z), box(0.03, 0.7, 0.3, s * 1.0, 0.95, z)); // (the steps)
  }
  // the cab: its sides with their openings, the plates across it with their round windows, and its roof
  for (const s of [-1, 1]) {
    out.push(box(0.05, 1.0, 1.9, s * 1.28, 1.82, 2.4), box(0.05, 1.05, 0.3, s * 1.28, 2.84, 1.6), box(0.05, 1.05, 0.3, s * 1.28, 2.84, 3.2), box(0.01, 0.025, 1.7, s * 1.31, 2.2, 2.4, RED));
  }
  for (const [z, low] of [[1.45, 1.32], [3.35, 1.32]] as const) {
    const plate = new THREE.Shape();
    plate.moveTo(-1.28, low);
    plate.lineTo(1.28, low);
    plate.lineTo(1.28, 3.36);
    plate.quadraticCurveTo(0, 3.9, -1.28, 3.36);
    plate.closePath();
    for (const x of [-0.8, 0.8]) plate.holes.push(new THREE.Path().absarc(x, 3.05, 0.2, 0, Math.PI * 2, true));
    out.push({ g: new THREE.ExtrudeGeometry(plate, { depth: 0.05, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, z), hex: BLACK });
  }
  const roof = new THREE.Shape();
  roof.moveTo(-1.42, 3.32);
  roof.quadraticCurveTo(0, 3.96, 1.42, 3.32);
  roof.lineTo(1.42, 3.38);
  roof.quadraticCurveTo(0, 4.02, -1.42, 3.38);
  roof.closePath();
  out.push({ g: new THREE.ExtrudeGeometry(roof, { depth: 2.5, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, 1.2), hex: DARK });
  out.push(box(2.4, 0.06, 1.9, 0, 1.36, 2.4, WOOD), box(0.9, 1.2, 0.3, 0, 2.0, 1.65, DARK), barrel(0.06, 1.82, 1.86, -0.2, 2.5, CREAM), barrel(0.06, 1.82, 1.86, 0.15, 2.55, CREAM)); // (its floor, the fire's front, two gauges)
  // the bunker, and its coal
  out.push(box(2.5, 1.35, 1.35, 0, 2.0, 4.05));
  for (let k = 0; k < 16; k++) {
    const a = k * 2.399, r = 0.22 * Math.sqrt(k);
    out.push({ g: new THREE.IcosahedronGeometry(0.2 + (k % 3) * 0.05, 0).rotateY(a * 3).translate(Math.cos(a) * r * 1.2, 2.72 - r * 0.12, 4.05 + Math.sin(a) * r * 0.55), hex: COAL });
  }
  // a lamp at the foot of the chimney
  out.push(box(0.16, 0.24, 0.16, 0, 3.05, -4.3, CREAM));
  return out;
}

/** The right side's cranks a quarter turn behind the left's. */
const PIN = { [-1]: 0, 1: -Math.PI / 2 } as Record<-1 | 1, number>;
const coupling = (s: number): Bit[] => [
  box(0.05, 0.1, DRIVERS[2] - DRIVERS[0], s * RODS, 0, (DRIVERS[0] + DRIVERS[2]) / 2, STEEL),
  ...DRIVERS.map((z): Bit => ({ g: new THREE.CylinderGeometry(0.1, 0.1, 0.07, 12).rotateZ(Math.PI / 2).translate(s * RODS, 0, z), hex: STEEL })),
];
const REACH = DRIVERS[1] - CROSSHEAD;
/** The rod from the crosshead back to the middle wheels, its front end at the middle. */
const connecting = (s: number): Bit[] => [box(0.05, 0.12, REACH, s * (RODS + 0.07), 0, REACH / 2, STEEL), box(0.16, 0.2, 0.22, s * (RODS + 0.02), 0, 0, STEEL)];

/** How many of an engine's bits are put together at a time. */
const BITS = 8;
/** The engine: `standing`, its wheels and rods as part of it; and `turning`, the same ones to go round, hidden. */
export function steamEngine(): THREE.Group {
  const making = steamEngineBit();
  for (;;) {
    const bit = making.next();
    if (bit.done) return bit.value;
  }
}
/** The same, a bit at a time. */
export function* steamEngineBit(): Generator<void, THREE.Group> {
  const g = new THREE.Group();
  const all = body(), some: THREE.Mesh[] = [];
  for (let k = 0; k < all.length; k += BITS) {
    some.push(inOne(all.slice(k, k + BITS), "engine"));
    yield;
  }
  g.add(new THREE.Mesh(mergeGeometries(some.map((m) => m.geometry))!, coat));
  g.children[0].name = "engine";
  g.children[0].castShadow = true;
  yield;
  g.userData.chimney = CHIMNEY; // (where steam.ts lets it out)
  const turning = new THREE.Group();
  turning.name = "turning";
  // (the three pairs of them the same)
  const drivers = inOne([...wheel(WHEEL, -GAUGE, PIN[-1]), ...wheel(WHEEL, GAUGE, PIN[1])], "drivers");
  for (const z of DRIVERS) {
    const m = drivers.clone();
    m.position.set(0, WHEEL, z);
    turning.add(m);
  }
  yield;
  for (const s of [-1, 1] as const) {
    const rod = inOne(coupling(s), "coupling"), con = inOne(connecting(s), "connecting");
    turning.add(rod, con);
    yield;
  }
  const small = inOne([...wheel(SMALL, -GAUGE), ...wheel(SMALL, GAUGE)], "trailers");
  small.position.set(0, SMALL, TRAILER);
  turning.add(small);
  g.add(turning);
  yield;
  // (the same, stood still, in one: from far off nobody can tell)
  roll(turning, 0);
  turning.updateMatrixWorld(true);
  const still = new THREE.Mesh(mergeGeometries((turning.children as THREE.Mesh[]).map((m) => m.geometry.clone().applyMatrix4(m.matrix)))!, coat);
  still.name = "standing";
  still.castShadow = true;
  g.add(still);
  turning.visible = false;
  return g;
}

/** The wheels and rods as they are `along` metres on. */
function roll(turning: THREE.Object3D, along: number): void {
  const a = along / WHEEL;
  let side: -1 | 1 = -1;
  for (const m of turning.children) {
    if (m.name === "drivers") m.rotation.x = -a;
    else if (m.name === "trailers") m.rotation.x = -along / SMALL;
    else {
      // (where the pins are: `PIN` round from the front, and on by as much as the wheels have turned)
      const t = PIN[side] + a, y = WHEEL + Math.sin(t) * CRANK, z = -Math.cos(t) * CRANK;
      if (m.name === "coupling") m.position.set(0, y, z);
      else {
        const pinZ = DRIVERS[1] + z, dy = y - 0.98, foot = pinZ - Math.sqrt(REACH * REACH - dy * dy);
        m.position.set(0, 0.98, foot);
        m.rotation.x = -Math.asin(dy / REACH);
        side = 1; // (each side's two, one after the other)
      }
    }
    m.updateMatrix();
  }
}

/** An engine's wheels and rods turned to where they are `along` metres on, if it's `near` enough to see them go. */
export function turnWheels(engine: THREE.Object3D, along: number, near: boolean): void {
  const turning = engine.getObjectByName("turning"), standing = engine.getObjectByName("standing");
  if (!turning || !standing) return;
  turning.visible = near;
  standing.visible = !near;
  if (near) roll(turning, along);
}

/** Where its chimney is, in its own metres. */
export const CHIMNEY = { y: 3.8, z: -3.65 };
