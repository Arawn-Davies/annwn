import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { type Parts, painted, rounded, tube } from "../items/parts";
import type { buildHumanFigure } from "../npc/human";
import { buildNitroFlames } from "../player/nitroFx";
import { lettering } from "../player/vehicleMesh";
import type { Aircraft } from "./flight";

/**
 * The helibike: a hover bike in angular white panels edged in black and orange, a long pointed nose, a padded seat, two
 * big dark panels at its tail, a minigun slung under the nose, and the jets it hangs on. About 3 m long, its nose along
 * -Z, its skids 0.75 m below its middle.
 */
const PANEL = 0xd9d6ce, FRAME = 0x25272a, ORANGE = 0xc2601f, COWL = 0x9a4420, PAD = 0x17181a, STEEL = 0x6d7175, POD = 0x20252d, NAVY = 0x141b26;

type P = [z: number, y: number];
type Wide = (z: number, y: number) => number;

const area = (p: P[]) => p.reduce((s, [z, y], i) => (s + z * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y), 0) / 2;
/** An outline drawn in by `d` all round. */
function inset(p: P[], d: number): P[] {
  const way = Math.sign(area(p));
  return p.map(([z, y], i) => {
    const [az, ay] = p[(i + p.length - 1) % p.length], [bz, by] = p[(i + 1) % p.length];
    const l1 = Math.hypot(z - az, y - ay), l2 = Math.hypot(bz - z, by - y);
    const n1 = [(-(y - ay) / l1) * way, ((z - az) / l1) * way], n2 = [(-(by - y) / l2) * way, ((bz - z) / l2) * way];
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [z + (n1[0] + n2[0]) * k, y + (n1[1] + n2[1]) * k];
  });
}

/** A solid of the outline `pts` seen from its left, from x = `from` out to x = `to` (both across it), bevelled at `to`. */
function solid(pts: P[], from: Wide, to: Wide, bevel: number): THREE.BufferGeometry {
  if (area(pts) < 0) pts = [...pts].reverse();
  const top = inset(pts, bevel), v: number[] = [];
  const tri = (...at: [number, P][]) => at.forEach(([x, [z, y]]) => v.push(x, y, z));
  for (const f of THREE.ShapeUtils.triangulateShape(top.map(([z, y]) => new THREE.Vector2(z, y)), [])) {
    const [a, b, c] = f.map((i) => top[i]);
    tri([to(...a), a], [to(...c), c], [to(...b), b]);
  }
  for (const f of THREE.ShapeUtils.triangulateShape(pts.map(([z, y]) => new THREE.Vector2(z, y)), [])) {
    const [a, b, c] = f.map((i) => pts[i]);
    tri([from(...a), a], [from(...b), b], [from(...c), c]);
  }
  pts.forEach((p, i) => {
    const j = (i + 1) % pts.length, q = pts[j], ends: [number, P][][] = [
      [[to(...top[i]), top[i]], [to(...top[j]), top[j]], [to(...q) - bevel, q], [to(...p) - bevel, p]],
      [[to(...p) - bevel, p], [to(...q) - bevel, q], [from(...q), q], [from(...p), p]],
    ];
    for (const [a, b, c, d] of ends) tri(a, c, d), tri(a, b, c);
  });
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

const mirrored = (g: THREE.BufferGeometry) => {
  const m = g.clone().scale(-1, 1, 1), p = m.getAttribute("position");
  for (let i = 0; i < p.count; i += 3)
    for (let k = 0; k < 3; k++) {
      const t = p.getComponent(i + 1, k);
      p.setComponent(i + 1, k, p.getComponent(i + 2, k));
      p.setComponent(i + 2, k, t);
    }
  m.computeVertexNormals();
  return m;
};

/** The nose: rings of a half cross-section (top, side, keel), joined up flat-faced; its top one colour, its underside another. */
function cowl(parts: Parts) {
  const rings: { z: number; at: [number, number][] }[] = [
    { z: -0.62, at: [[0.12, 0.6], [0.23, 0.49], [0.11, 0.26]] },
    { z: -1.0, at: [[0.12, 0.735], [0.235, 0.53], [0.1, 0.29]] },
    { z: -1.28, at: [[0.07, 0.63], [0.145, 0.5], [0.06, 0.38]] },
    { z: -1.53, at: [[0.012, 0.485], [0.022, 0.468], [0.012, 0.448]] },
  ];
  const upper: number[] = [], under: number[] = [];
  const quad = (to: number[], a: number[], b: number[], c: number[], d: number[]) => to.push(...a, ...b, ...c, ...a, ...c, ...d);
  const at = (r: (typeof rings)[number], i: number, s: number) => [r.at[i][0] * s, r.at[i][1], r.z];
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k], b = rings[k + 1];
    quad(upper, at(a, 0, -1), at(a, 0, 1), at(b, 0, 1), at(b, 0, -1));
    quad(under, at(a, 2, 1), at(a, 2, -1), at(b, 2, -1), at(b, 2, 1));
    for (const i of [0, 1]) {
      const to = i ? under : upper;
      quad(to, at(a, i, 1), at(a, i + 1, 1), at(b, i + 1, 1), at(b, i, 1));
      quad(to, at(b, i, -1), at(b, i + 1, -1), at(a, i + 1, -1), at(a, i, -1));
    }
  }
  const back = rings[0];
  quad(under, at(back, 0, 1), at(back, 0, -1), at(back, 1, -1), at(back, 1, 1));
  quad(under, at(back, 1, 1), at(back, 1, -1), at(back, 2, -1), at(back, 2, 1));
  for (const [v, colour] of [[upper, COWL], [under, FRAME]] as const) {
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    painted(parts, g, colour);
  }
}

/** Where its jets blow, as they're drawn: under the middle, and out of the tail. */
const JETS: [number, number, number][] = [[0.2, -0.52, -0.16], [0.2, -0.52, 0.09], [-0.2, -0.52, -0.16], [-0.2, -0.52, 0.09]];
const TAIL_JETS: [number, number, number][] = [[0.16, -0.12, 0.93], [-0.16, -0.12, 0.93]];
/** The rider's hips over it, in its own space; and in the figure's own units from its feet, what they hold on to. */
const SEAT = { x: 0, y: -0.455, z: 0.05 };
const GRIPS = new THREE.Vector3(0.3, 0.6, -0.6), PEGS = new THREE.Vector3(0.27, -0.1, 0.3);
export const HOVERBIKE_RIDER = {
  left: new THREE.Vector3(-PEGS.x, PEGS.y - SEAT.y, PEGS.z - SEAT.z),
  right: new THREE.Vector3(PEGS.x, PEGS.y - SEAT.y, PEGS.z - SEAT.z),
  bars: new THREE.Vector3(GRIPS.x, GRIPS.y - SEAT.y, GRIPS.z - SEAT.z),
  splay: 0.3,
};

export function buildHoverbikeMesh(): THREE.Group {
  const bike = new THREE.Group();
  bike.name = "plane";
  bike.rotation.order = "YXZ";
  const parts: Parts = [];
  /** A block right across it, bevelled both sides; a plate on both its sides. */
  const block = (pts: P[], half: Wide, colour: number, bevel = 0.025) => {
    const g = solid(pts, () => 0, half, bevel);
    painted(parts, mirrored(g), colour);
    painted(parts, g, colour);
  };
  const plate = (pts: P[], from: Wide, to: Wide, colour: number, bevel = 0.008) => {
    const g = solid(pts, from, to, bevel);
    painted(parts, mirrored(g), colour);
    painted(parts, g, colour);
  };
  /** A panel on a side `half` wide there: black round its edge, bolts at its corners. */
  const panel = (pts: P[], half: Wide, colour: number, bolts = true) => {
    plate(pts, half, (z, y) => half(z, y) + 0.006, FRAME, 0.002);
    const face = inset(pts, 0.014);
    plate(face, half, (z, y) => half(z, y) + 0.016, colour, 0.006);
    if (bolts)
      for (const [z, y] of inset(pts, 0.045))
        for (const s of [-1, 1]) painted(parts, new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 6).rotateZ(Math.PI / 2).translate(s * (half(z, y) + 0.018), y, z), FRAME);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  // the body: narrow where the rider's knees are, broader low down; its panels, and the dark spine of its frame
  const body: Wide = (z, y) => 0.19 + 0.05 * z - 0.09 * y;
  block([[-0.66, 0.44], [-0.12, 0.4], [0.3, 0.4], [0.5, 0.34], [0.84, 0.16], [0.84, -0.1], [0.47, -0.44], [0.1, -0.44], [-0.16, -0.16], [-0.62, 0.26]], body, FRAME, 0.03);
  panel([[-0.17, 0.35], [0.26, 0.255], [0.45, -0.08], [0.31, -0.33], [-0.17, 0.15]], body, PANEL);
  panel([[0.29, 0.245], [0.47, 0.215], [0.6, 0.1], [0.48, -0.06]], body, PANEL);
  panel([[-0.6, 0.41], [-0.2, 0.375], [-0.2, 0.16], [-0.32, 0.19]], body, PANEL, false);
  panel([[0.5, -0.09], [0.62, 0.07], [0.78, 0.1], [0.78, -0.06], [0.47, -0.36], [0.35, -0.36]], body, STEEL, false);
  for (const [z, y] of [[0.6, -0.05], [0.53, -0.17]]) for (const s of [-1, 1]) painted(parts, new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12).rotateZ(Math.PI / 2).translate(s * (body(z, y) + 0.012), y, z), FRAME);
  // the beam from the neck down to the jets
  plate([[-0.86, 0.5], [-0.6, 0.47], [-0.02, -0.2], [-0.1, -0.33], [-0.3, -0.2], [-0.8, 0.31]], () => 0.12, (z, y) => 0.215 - 0.02 * z - 0.03 * y, FRAME, 0.02);
  // its own mark on the middle panel: a dragon's wing, three strokes
  for (const [k, len] of [[0, 0.2], [1, 0.15], [2, 0.1]] as const)
    plate([[0.0 + k * 0.05, 0.2 - k * 0.075], [0.02 + k * 0.05 + len, 0.215 - k * 0.075], [0.05 + k * 0.05 + len * 0.7, 0.175 - k * 0.075], [0.06 + k * 0.03, 0.15 - k * 0.075]], body, (z, y) => body(z, y) + 0.019, FRAME, 0.001);

  cowl(parts);
  painted(parts, box(0.19, 0.012, 0.15, 0, 0, 0).rotateX(-0.5).translate(0, 0.765, -0.93), NAVY); // (the little screen)
  // the tank, white; the seat and its back rest, padded; the deck behind
  block([[-0.7, 0.5], [-0.62, 0.6], [-0.36, 0.65], [-0.17, 0.5], [-0.16, 0.4], [-0.6, 0.42]], (_z, y) => 0.2 - 0.14 * y, PANEL, 0.03);
  block([[-0.17, 0.39], [-0.17, 0.435], [-0.05, 0.455], [0.16, 0.445], [0.2, 0.4]], () => 0.15, PAD, 0.02);
  block([[0.14, 0.4], [0.2, 0.62], [0.24, 0.69], [0.31, 0.7], [0.33, 0.4]], () => 0.145, PAD, 0.025);
  for (let k = 0; k < 4; k++) painted(parts, box(0.25, 0.008, 0.012, 0, 0.462 - k * 0.001, -0.06 + k * 0.055), 0x2c2e31);
  for (let k = 0; k < 4; k++) painted(parts, box(0.24, 0.012, 0.008, 0, 0.5 + k * 0.045, 0.156 + k * 0.0125), 0x2c2e31);
  const deck: Wide = (z) => 0.165 + 0.09 * (z - 0.3);
  block([[0.31, 0.38], [0.31, 0.72], [0.46, 0.73], [0.9, 0.655], [1.33, 0.63], [1.3, 0.42], [0.84, 0.16], [0.5, 0.3]], deck, FRAME, 0.02);
  panel([[0.33, 0.66], [0.4, 0.7], [0.62, 0.665], [0.6, 0.42], [0.42, 0.42]], deck, PANEL);
  panel([[0.64, 0.6], [0.92, 0.55], [0.86, 0.47], [0.62, 0.5]], deck, ORANGE, false);
  for (const s of [-1, 1]) painted(parts, box(0.13, 0.02, 0.38, 0, 0, 0).rotateX(0.168).translate(s * 0.075, 0.702, 0.63), PANEL);
  // the big fan set in its tail, behind bars
  const fan = (g: THREE.BufferGeometry) => g.rotateX(0.06).translate(0, 0.65, 1.02);
  painted(parts, fan(new THREE.CylinderGeometry(0.155, 0.17, 0.05, 24)), STEEL);
  painted(parts, fan(new THREE.CylinderGeometry(0.135, 0.135, 0.056, 24)), PAD);
  for (let k = -3; k <= 3; k++) painted(parts, fan(box(0.012, 0.012, 2 * Math.sqrt(0.135 ** 2 - (k * 0.036) ** 2), k * 0.036, 0.034, 0)), STEEL);
  for (let k = 0; k < 3; k++) painted(parts, box(0.13, 0.05, 0.045, 0, 0.655, 1.21 + k * 0.06), PAD);

  // the tail's two big side panels, standing off it: orange edges round navy, its name on them
  const wing: P[] = [[1.52, 0.6], [1.2, 0.7], [0.45, 0.34], [0.62, 0.11], [1.27, 0.28]];
  const side: Wide = (z) => 0.27 + 0.075 * (z - 0.45);
  plate(wing, (z) => side(z, 0) - 0.09, side, PANEL, 0.02);
  plate(inset(wing, 0.02), side, (z, y) => side(z, y) + 0.008, ORANGE, 0.004);
  plate(inset(wing, 0.05), side, (z, y) => side(z, y) + 0.016, NAVY, 0.004);
  const tilt = 0.4;
  for (const s of [-1, 1])
    painted(parts, lettering("ANNWN", 0.13, (a, b) => {
      const along = -s * a, z = 1.0 + along * Math.cos(tilt) - b * Math.sin(tilt), y = 0.425 + along * Math.sin(tilt) + b * Math.cos(tilt);
      return V(s * (side(z, y) + 0.02), y, z);
    }), 0xe9ebe6);
  block([[0.66, 0.14], [1.12, 0.26], [0.9, 0.04], [0.82, -0.04]], () => 0.245, ORANGE, 0.015);
  for (const s of [-1, 1]) painted(parts, box(0.055, 0.24, 0.02, 0, 0, 0).rotateX(0.66).translate(s * 0.297, 0.448, 1.402), 0xd8261c); // (its tail lights)

  // the minigun's pod, under the nose, with a badge on each side; the box of belt over it
  const along = (r0: number, r1: number, len: number, y: number, z: number, n = 8) => new THREE.CylinderGeometry(r0, r1, len, n).rotateX(-Math.PI / 2).rotateZ(Math.PI / n).translate(0, y, z);
  painted(parts, along(0.12, 0.155, 0.12, -0.18, -0.72), POD);
  painted(parts, along(0.155, 0.155, 0.32, -0.18, -0.5), POD);
  painted(parts, along(0.155, 0.1, 0.1, -0.18, -0.29), POD);
  painted(parts, box(0.13, 0.17, 0.3, 0, 0.06, -0.52), FRAME);
  painted(parts, box(0.2, 0.1, 0.22, 0, 0.14, -0.62), POD);
  painted(parts, box(0.05, 0.035, 0.62, 0, -0.06, -1.02), FRAME); // (the rail over its barrels)
  painted(parts, along(0.092, 0.092, 0.05, -0.18, -1.3, 14), FRAME);
  for (const s of [-1, 1]) {
    const badge = (r: number, out: number, hex: number, n = 6) => painted(parts, new THREE.CylinderGeometry(r, r, 0.01, n).rotateZ(Math.PI / 2).translate(s * out, -0.18, -0.5), hex);
    badge(0.095, 0.146, 0xe9ebe6);
    badge(0.078, 0.149, POD);
    painted(parts, box(0.008, 0.02, 0.085, 0, 0, 0).rotateX(0.75).translate(s * 0.156, -0.175, -0.475), 0xe9ebe6);
    painted(parts, box(0.008, 0.02, 0.085, 0, 0, 0).rotateX(-0.75).translate(s * 0.156, -0.175, -0.527), 0xe9ebe6);
    // its jets: four under the middle, on a bracket; two at the back
    for (const z of [-0.16, 0.09]) {
      painted(parts, new THREE.CylinderGeometry(0.075, 0.095, 0.26, 14).translate(s * 0.2, -0.39, z), PAD);
      for (const y of [-0.3, -0.38, -0.46]) painted(parts, new THREE.CylinderGeometry(0.097, 0.097, 0.018, 14).translate(s * 0.2, y, z), STEEL);
      painted(parts, new THREE.CylinderGeometry(0.075, 0.06, 0.02, 14).translate(s * 0.2, -0.522, z), 0x3a3d42);
    }
    painted(parts, box(0.05, 0.05, 0.42, s * 0.2, -0.24, -0.035), STEEL);
    painted(parts, new THREE.CylinderGeometry(0.055, 0.055, 0.03, 6).rotateZ(Math.PI / 2).translate(s * 0.235, -0.17, 0.02), PANEL);
    painted(parts, new THREE.CylinderGeometry(0.07, 0.085, 0.2, 14).rotateX(-0.75).translate(s * 0.16, -0.05, 0.86), PAD);
    // the handlebars and their levers; the pegs
    tube(parts, V(s * 0.08, 0.6, -0.72), V(s * 0.2, 0.655, -0.67), 0.016, STEEL);
    tube(parts, V(s * 0.2, 0.655, -0.67), V(s * 0.38, 0.65, -0.61), 0.014, STEEL);
    tube(parts, V(s * 0.25, 0.654, -0.653), V(s * 0.385, 0.65, -0.608), 0.02, PAD);
    tube(parts, V(s * 0.24, 0.645, -0.71), V(s * 0.36, 0.64, -0.67), 0.007, STEEL);
    painted(parts, rounded(0.05, 0.05, 0.07).translate(s * 0.22, 0.665, -0.67), PAD);
    tube(parts, V(s * 0.18, PEGS.y - 0.03, PEGS.z), V(s * 0.34, PEGS.y - 0.03, PEGS.z), 0.017, STEEL);
    // a skid each side at the back, on a broad white strut
    const strut = solid([[0.46, -0.36], [0.2, -0.36], [0.24, -0.62], [0.5, -0.62]], (_z, y) => 0.12 - 0.95 * (y + 0.36), (_z, y) => 0.21 - 0.95 * (y + 0.36), 0.012);
    painted(parts, s > 0 ? strut : mirrored(strut), PANEL);
    const foot = solid([[0.66, -0.6], [0.3, -0.6], [0.14, -0.72], [0.14, -0.75], [0.7, -0.75]], () => 0.3, () => 0.5, 0.015);
    painted(parts, s > 0 ? foot : mirrored(foot), PANEL);
    painted(parts, box(0.2, 0.02, 0.56, s * 0.4, -0.74, 0.42), FRAME);
  }
  // and a small one in front, down from the gun
  tube(parts, V(0, -0.3, -0.56), V(0, -0.7, -0.78), 0.022, STEEL);
  painted(parts, box(0.17, 0.03, 0.2, 0, -0.735, -0.8), FRAME);

  const add = (to: THREE.Object3D, geometries: Parts, m: THREE.Material, name: string) => {
    for (const g of geometries) g.deleteAttribute("uv");
    const mesh = new THREE.Mesh(mergeGeometries(geometries)!, m);
    mesh.name = name;
    mesh.castShadow = true;
    to.add(mesh);
    return mesh;
  };
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
  add(bike, parts, paint, "fuselage");
  // the barrels, on their own so they spin
  const barrels: Parts = [];
  for (let k = 0; k < 6; k++) painted(barrels, new THREE.CylinderGeometry(0.017, 0.017, 0.7, 7).rotateX(Math.PI / 2).translate(Math.cos((k * Math.PI) / 3) * 0.052, Math.sin((k * Math.PI) / 3) * 0.052, -0.35), STEEL);
  for (const z of [-0.12, -0.36]) painted(barrels, new THREE.CylinderGeometry(0.078, 0.078, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0, z), FRAME);
  const gun = add(bike, barrels, paint, "minigun");
  gun.position.set(0, -0.18, -0.74);

  // what it hangs on: pink-white flame from each jet, seen while it's off the ground
  const lift = new THREE.Group();
  lift.name = "lift";
  lift.visible = false;
  const outer = new THREE.MeshStandardMaterial({ color: 0xff8ad8, emissive: 0xff5cc8, emissiveIntensity: 1.5, transparent: true, opacity: 0.4, depthWrite: false });
  const inner = new THREE.MeshStandardMaterial({ color: 0xfff2ff, emissive: 0xffe0ff, emissiveIntensity: 2, transparent: true, opacity: 0.85, depthWrite: false });
  const cone = (r: number, len: number) => new THREE.ConeGeometry(r, len, 14, 1, true).rotateX(Math.PI).translate(0, -len / 2, 0);
  const shapes = [cone(0.075, 0.46), cone(0.04, 0.3)];
  for (const [at, back] of [...JETS.map((j) => [j, 0] as const), ...TAIL_JETS.map((j) => [j, -0.75] as const)]) {
    const jet = new THREE.Group();
    jet.position.set(...at);
    jet.rotation.x = back;
    jet.add(new THREE.Mesh(shapes[0], outer), new THREE.Mesh(shapes[1], inner));
    lift.add(jet);
  }
  bike.add(lift, buildNitroFlames(TAIL_JETS.map(([x, y, z]) => [x, y + 0.04, z + 0.06]), 0.8));
  return bike;
}

/** Its jets burning while it's off the ground, the harder it works the longer; its barrels turning while it fires. */
export function poseHoverbike(mesh: THREE.Object3D, a: Pick<Aircraft, "kind" | "grounded" | "throttle" | "wrecked" | "spin">, dt: number, t: number): void {
  if (a.kind !== "helibike") return;
  const kept = mesh.userData as { lift?: THREE.Object3D; minigun?: THREE.Object3D };
  kept.lift ??= mesh.getObjectByName("lift")!;
  kept.minigun ??= mesh.getObjectByName("minigun")!;
  kept.lift.visible = !a.grounded && a.throttle > 0.05;
  if (kept.lift.visible) kept.lift.children.forEach((j, k) => j.scale.set(1, (0.55 + 0.9 * a.throttle) * (0.85 + 0.15 * Math.sin(t * 53 + k * 2.3) + 0.1 * Math.sin(t * 91 + k)), 1));
  if (a.spin) {
    kept.minigun.rotation.z = (kept.minigun.rotation.z + 26 * a.spin * dt) % (Math.PI * 2);
    a.spin = Math.max(0, a.spin - dt * 1.4);
  }
}

const TURNED = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), AT = new THREE.Vector3();
/** Its rider astride it: hands on the bars, feet on the pegs, going over with it as it leans. */
export function rideHoverbike(figure: Pick<ReturnType<typeof buildHumanFigure>, "group" | "ride">, a: Aircraft): void {
  figure.ride(HOVERBIKE_RIDER);
  TURNED.setFromEuler(E.set(a.pitch, a.heading, -a.roll, "YXZ"));
  figure.group.quaternion.copy(TURNED);
  figure.group.position.copy(AT.set(SEAT.x, SEAT.y, SEAT.z).applyQuaternion(TURNED)).add(AT.set(a.x, a.y, a.z));
}
