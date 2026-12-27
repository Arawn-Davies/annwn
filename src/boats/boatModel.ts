import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rounded } from "../items/parts";
import { BOATS, type BoatKind } from "./boat";

/**
 * The boats, made procedurally as the train is: a hull lofted from cross-sections (a keel, the bilge's turn,
 * the topsides up to the gunwale; fine at the bow, a transom at the stern), gunwales along its top, and what
 * each kind carries: seats and oars in rowlocks, an outboard, a deck and cabin with an inboard, a mast with its
 * boom, sail, rigging and pennant, a jet ski's seat and handlebars. Its own frame: x across, y up from the
 * waterline, z along, the bow at -z (forward, as a mesh turned to its heading).
 */
const HULL_COLOURS: Record<BoatKind, number> = { rowing: 0x6b4a2e, dinghy: 0xe8e4da, motor: 0xf2f2ee, yacht: 0x1d3557, jetski: 0xd7263d };

/** Hull depth below the waterline and freeboard above it, metres. */
const DRAFT: Record<BoatKind, number> = { rowing: 0.2, dinghy: 0.25, motor: 0.5, yacht: 1.2, jetski: 0.2 };
const FREEBOARD: Record<BoatKind, number> = { rowing: 0.4, dinghy: 0.45, motor: 0.8, yacht: 0.9, jetski: 0.5 };

function section(kind: BoatKind, u: number) {
  const { width } = BOATS[kind];
  const draft = DRAFT[kind], free = FREEBOARD[kind];
  const fine = Math.sin(Math.min(1, u * 1.6) * (Math.PI / 2)); // (fine at the bow, full aft)
  const transom = kind === "rowing" || kind === "dinghy" || kind === "motor" || kind === "jetski" ? 0.85 : 0.6;
  const half = (width / 2) * fine * (u > 0.75 ? 1 - (1 - transom) * ((u - 0.75) / 0.25) : 1);
  return { half, bilge: half * 0.75, keel: draft * (0.4 + 0.6 * fine), sheer: free * (1 + 0.25 * (1 - u) ** 2) };
}

/** Half the hull's width inside, a share `u` of the way from bow to stern, at height `y`. */
export function beamAt(kind: BoatKind, u: number, y: number): number {
  const { half, bilge, keel, sheer } = section(kind, u);
  return bilge + (half - bilge) * Math.min(1, (y + keel * 0.6) / (sheer + keel * 0.6));
}

/** `g`, made 2 m wide, drawn in to `share` of the hull's width all the way along it: a deck's fittings, narrowing with the bow. */
function withinHull(kind: BoatKind, g: THREE.BufferGeometry, share: number): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) * share * beamAt(kind, Math.max(0, 0.5 + p.getZ(k) / BOATS[kind].length), FREEBOARD[kind]));
  g.computeVertexNormals();
  return g;
}

/** An outboard motor on the transom at (x, `free` up, z): its cowl, its leg down into the water, its propeller. */
const outboard = (x: number, free: number, z: number, size: number): THREE.BufferGeometry =>
  mergeGeometries([
    rounded(0.28, 0.42, 0.46, 0.55).translate(0, 0.26, 0.04), box(0.2, 0.12, 0.3, 0, 0, 0.02), box(0.07, 0.8, 0.17, 0, -0.42, 0.05), box(0.2, 0.02, 0.3, 0, -0.62, 0.08),
    rounded(0.1, 0.1, 0.36, 0.8, 10).translate(0, -0.78, 0.06), ...[0, 1, 2].map((k) => box(0.07, 0.13, 0.015, 0, 0.08, 0).rotateZ((k * Math.PI * 2) / 3).translate(0, -0.78, 0.25)),
  ])!.scale(size, size, size).translate(x, free, z);

// Follow both sides of the hull exactly, including the tapered bow and transom.
function sole(kind: BoatKind): THREE.BufferGeometry {
  const y = kind === "rowing" || kind === "dinghy" ? 0.13 : FREEBOARD[kind] * 0.98;
  const pos: number[] = [], indices: number[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const { half, bilge, keel, sheer } = section(kind, u);
    const w = bilge + (half - bilge) * (y + keel * 0.6) / (sheer + keel * 0.6);
    const z = (u - 0.5) * BOATS[kind].length;
    pos.push(-w, y, z, w, y, z);
    const k = i * 2;
    if (i) indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function hullGeometry(kind: BoatKind): THREE.BufferGeometry {
  const { length } = BOATS[kind];
  const N = 16; // sections along it
  const ring = (u: number): THREE.Vector3[] => {
    const s = section(kind, u), z = -length / 2 + u * length;
    return [
      new THREE.Vector3(-s.half, s.sheer, z),
      new THREE.Vector3(-s.bilge, -s.keel * 0.6, z),
      new THREE.Vector3(0, -s.keel, z),
      new THREE.Vector3(s.bilge, -s.keel * 0.6, z),
      new THREE.Vector3(s.half, s.sheer, z),
    ];
  };
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  let prev = ring(0);
  for (let i = 1; i <= N; i++) {
    const next = ring(i / N);
    for (let k = 0; k < 4; k++) {
      // (outward faces: wound so their normals point out of the hull)
      tri(prev[k], prev[k + 1], next[k + 1]);
      tri(prev[k], next[k + 1], next[k]);
    }
    prev = next;
  }
  // the transom: the stern's end, closed
  for (let k = 1; k < 4; k++) tri(prev[0], prev[k + 1], prev[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The hull's top edge, port and starboard, as thin strips (the gunwales). */
function gunwaleGeometry(kind: BoatKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const path = Array.from({ length: 17 }, (_, i) => {
      const u = i / 16, { half, sheer } = section(kind, u);
      return new THREE.Vector3(side * half, sheer, (u - 0.5) * BOATS[kind].length);
    });
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 20, 0.029, 5));
  }
  return mergeGeometries(parts)!;
}

const mesh = (name: string, g: THREE.BufferGeometry, colour: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, ...o }));
  m.name = name;
  return m;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const rod = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 6);

export function buildBoat(kind: BoatKind): THREE.Group {
  const { length, width } = BOATS[kind];
  const free = FREEBOARD[kind];
  const g = new THREE.Group();
  g.name = `boat-${kind}`;
  if (kind === "jetski") {
    g.add(mesh("hull", hullGeometry(kind), HULL_COLOURS.jetski, { roughness: 0.35, side: THREE.DoubleSide }));
    // closed over: a jet ski's a sealed hull, its deck just under the sheer
    g.add(mesh("deck", sole(kind), 0xf2f2ee, { roughness: 0.35 }));
    // a stepped seat on its plinth, a cowling swept up to the bars, mirrors, a footwell each side and a step behind
    g.add(mesh("seat", mergeGeometries([rounded(0.42, 0.24, 0.72, 0.5).translate(0, free + 0.24, 0.18), rounded(0.4, 0.26, 0.6, 0.5).translate(0, free + 0.31, 0.74)])!, 0x18191b, { roughness: 0.85 }));
    g.add(mesh("plinth", rounded(0.5, 0.42, 1.5, 0.45).translate(0, free + 0.02, 0.42), 0xf2f2ee, { roughness: 0.35 }));
    const cowl = withinHull(kind, rounded(2, 0.4, 1.3, 0.75, 18).translate(0, free + 0.1, -0.78), 0.62), p = cowl.getAttribute("position");
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + Math.max(0, p.getZ(k) + 1.0) * 0.3); // (rising to the bars)
    cowl.computeVertexNormals();
    g.add(mesh("cowling", cowl, HULL_COLOURS.jetski, { roughness: 0.3 }));
    g.add(mesh("stripes", mergeGeometries([-1, 1].map((s) => box(0.02, 0.07, 1.9, s * (width / 2 - 0.045), free * 0.72, 0.35)))!, 0xf2f2ee, { roughness: 0.35 }));
    g.add(mesh("handlebars", mergeGeometries([
      box(0.16, 0.34, 0.16, 0, free + 0.4, -0.32), rod(0.02, 0.72).rotateZ(Math.PI / 2).translate(0, free + 0.58, -0.3),
      ...[-1, 1].flatMap((s) => [rod(0.032, 0.15).rotateZ(Math.PI / 2).translate(s * 0.31, free + 0.58, -0.3), rounded(0.15, 0.09, 0.06).translate(s * 0.3, free + 0.44, -0.46)]),
      box(0.62, 0.03, 0.4, 0, free * 0.55, 1.62),
    ].map((q) => (q.index ? q.toNonIndexed() : q)))!, 0x232528));
    return g;
  }
  g.add(mesh("hull", hullGeometry(kind), HULL_COLOURS[kind], { side: THREE.DoubleSide }));
  g.add(mesh("gunwale", gunwaleGeometry(kind), kind === "rowing" ? 0x4a3220 : 0x8a6a48));
  if (kind === "rowing" || kind === "dinghy") {
    g.add(mesh("floor", sole(kind), kind === "rowing" ? 0x94633b : 0x989d94));
    // thwarts across it
    const thwarts = [-0.2, 0.25].map((u) => box(Math.min(...[-0.15, 0.15].map((d) => beamAt(kind, 0.5 + u + d / length, free * 0.55 - 0.025))) * 2 - 0.03, 0.05, 0.3, 0, free * 0.55, u * length)); // (to the planks, where the hull's narrowest under it)
    g.add(mesh("seats", mergeGeometries(thwarts)!, 0x8a6a48));
  }
  if (kind === "rowing") {
    // oars in their rowlocks, each side, blades in the water
    for (const side of [-1, 1]) {
      const oar = new THREE.Group();
      oar.name = "oar";
      const shaft = rod(0.025, 2.6).rotateZ(Math.PI / 2).translate(side * 1.3, 0, 0);
      const blade = box(0.5, 0.02, 0.14, side * 2.45, 0, 0);
      oar.add(mesh("oarShaft", mergeGeometries([shaft, blade])!, 0xc8a26b));
      oar.position.set(side * (width / 2), free, -0.05 * length);
      oar.rotation.z = -side * 0.25; // (dipping to the water, the blades outboard and down)
      g.add(oar);
    }
  }
  if (kind === "dinghy") {
    g.add(mesh("outboard", outboard(0, free, length / 2 + 0.16, 1), 0x24272a));
    g.add(mesh("tiller", rod(0.018, 0.55).rotateX(Math.PI / 2 - 0.2).translate(0, free + 0.2, length / 2 - 0.2), 0x2b2b2b));
  }
  if (kind === "motor" || kind === "yacht") {
    g.add(mesh("deck", sole(kind), 0xd9cfb8));
  }
  if (kind === "motor") {
    // a low cuddy forward, a wheelhouse open at the back with raked windows all round, a rail round the bow
    const w = width * 0.68, white: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], steel: THREE.BufferGeometry[] = [];
    white.push(withinHull(kind, rounded(2, 0.62, 2.1, 0.5, 18).translate(0, free + 0.1, -1.55), 0.72), box(w, 0.5, 1.7, 0, free + 0.25, -0.35), rounded(w + 0.16, 0.1, 2.05, 0.3).translate(0, free + 1.32, -0.3));
    for (const s of [-1, 1]) {
      for (const z of [-0.42, 0.44]) white.push(box(0.07, 0.8, 0.07, s * (w / 2 - 0.04), free + 0.88, z));
      glass.push(box(0.02, 0.6, 0.78, s * (w / 2 - 0.03), free + 0.86, 0.01), box(0.02, 0.6, 0.5, s * (w / 2 - 0.03), free + 0.86, -0.76), box(0.02, 0.14, 0.42, s * (beamAt(kind, 0.5 - 0.85 / length, free) * 0.72 + 0.004), free + 0.24, -0.9));
      const rail = [0.06, 0.2, 0.34, 0.46].map((u) => new THREE.Vector3(s * beamAt(kind, u, free) * 0.93, free * (1 + 0.25 * (1 - u) ** 2) + 0.42, (u - 0.5) * length));
      steel.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), 12, 0.018, 5));
      for (const q of rail) steel.push(rod(0.013, 0.42).translate(q.x, q.y - 0.21, q.z));
      steel.push(box(0.06, 0.05, 0.24, s * width * 0.36, free + 0.05, length * 0.42));
    }
    const screen = box(w - 0.1, 0.72, 0.03, 0, 0, 0).rotateX(0.42).translate(0, free + 0.86, -1.13);
    const bare = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((q) => (q.index ? q.toNonIndexed() : q)))!;
    g.add(mesh("cabin", bare(white), 0xf2f2ee, { roughness: 0.4 }), mesh("sideWindows", bare(glass), 0x24323e, { roughness: 0.1, metalness: 0.4 }));
    g.add(mesh("windscreen", screen, 0x24323e, { roughness: 0.1, metalness: 0.4 }));
    g.add(mesh("rails", bare(steel), 0xc0c4c8, { metalness: 0.7, roughness: 0.3 }));
    g.add(mesh("seats", bare([rounded(0.5, 0.5, 0.5).translate(0.4, free + 0.25, 0.95), rounded(width * 0.62, 0.36, 0.55, 0.4).translate(0, free + 0.18, length * 0.32)]), 0x27405c, { roughness: 0.8 }));
    g.add(mesh("stripe", bare([-1, 1].map((s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0.12, 0.3, 0.5, 0.75, 0.99].map((u) => new THREE.Vector3(s * (beamAt(kind, u, free * 0.7) + 0.005), free * 0.7, (u - 0.5) * length))), 16, 0.035, 4))), 0x1d3f73));
    g.add(mesh("inboard", bare([outboard(-0.36, free, length / 2 + 0.2, 1.3), outboard(0.36, free, length / 2 + 0.2, 1.3)]), 0x24272a)); // (a pair of outboards)
  }
  if (kind === "yacht") {
    g.add(mesh("cabin", box(width * 0.6, 0.6, length * 0.3, 0, free + 0.3, 0), 0xf2f2ee));
    const mastH = 10.5;
    g.add(mesh("mast", rod(0.07, mastH).translate(0, free + mastH / 2, -length * 0.12), 0xc0c4c8, { metalness: 0.6 }));
    // the rig: the boom and sail swing together, about the mast, to the wind
    const rig = new THREE.Group();
    rig.name = "rig";
    rig.position.set(0, 0, -length * 0.12);
    rig.add(mesh("boom", rod(0.05, length * 0.45).rotateX(Math.PI / 2).translate(0, free + 1.1, length * 0.225), 0xc0c4c8, { metalness: 0.6 }));
    const sail = new THREE.BufferGeometry();
    sail.setAttribute("position", new THREE.Float32BufferAttribute([0, free + mastH - 0.3, 0, 0, free + 1.15, 0, 0, free + 1.15, length * 0.44], 3));
    sail.computeVertexNormals();
    rig.add(mesh("sail", sail, 0xf4f1e8, { side: THREE.DoubleSide, roughness: 0.8 }));
    g.add(rig);
    const stays = mergeGeometries([
      rod(0.01, Math.hypot(mastH, length * 0.38)).rotateX(Math.atan2(length * 0.38, mastH)).translate(0, free + mastH / 2, -length * 0.31),
      rod(0.01, Math.hypot(mastH, length * 0.6)).rotateX(-Math.atan2(length * 0.6, mastH)).translate(0, free + mastH / 2, length * 0.18),
    ])!;
    g.add(mesh("rigging", stays, 0x9aa0a6, { metalness: 0.7 }));
    const pennant = mesh("pennant", box(0.02, 0.15, 0.6, 0, free + mastH + 0.05, 0.3), 0xc8102e);
    const flag = new THREE.Group();
    flag.name = "pennantMount";
    flag.position.set(0, 0, -length * 0.12);
    flag.add(pennant);
    g.add(flag);
  }
  return g;
}

/** Turn a yacht's sail and pennant to the wind (`from`, a heading pointing into it), as the boat lies. */
export function trimToWind(g: THREE.Object3D, boatHeading: number, windFrom: number): void {
  const rig = g.getObjectByName("rig"), pennant = g.getObjectByName("pennantMount");
  // the wind's direction across the boat: the boom out to the side the wind blows to, at most 80°
  let rel = windFrom - boatHeading;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (rig) rig.rotation.y = Math.sign(rel || 1) * Math.min(Math.PI * 0.45, Math.PI - Math.abs(rel)) * -1;
  if (pennant) pennant.rotation.y = rel; // (streams downwind: its tail aft, turned by the wind across it)
}
