/**
 * The shadows a nuclear bomb leaves of people, burnt into the ground where they stood: dark, soft at the edges, in
 * ground bleached pale round them, and thrown away from where it went off. Those who died near you are where they
 * were (devastation.ts `dead`, in the saved game); everywhere else in the waste they lie along the pavements, the same
 * ones every time you come by. Only those near you are drawn: a mesh for each outline, all its copies in one draw,
 * their edges shaded corner by corner, so the native games draw them as the web game does.
 */
import * as THREE from "three";
import type { WalkGraph } from "../npc/pedestrians";
import { devastation, passes, wastedBy } from "../world/devastation";

const RANGE = 75; // metres
const MOST = 40; // of each outline
const REPICK = 12; // metres you go before they're picked again
const APART = 38; // metres of pavement to each place someone may have stood
const SHARE = 0.55; // how many of those somebody did
const LIFT = 0.045; // metres clear of the ground
const TALL = 1.8;

type Limb = [x0: number, y0: number, x1: number, y1: number, r: number];
/** People's outlines, their feet at 0 and 1.8 m to the top of their heads. */
const OUTLINES: Limb[][] = [
  // standing, arms by their sides
  [[0, 1.63, 0, 1.68, 0.11], [0, 0.95, 0, 1.38, 0.17], [-0.21, 0.85, -0.18, 1.38, 0.05], [0.21, 0.85, 0.18, 1.38, 0.05], [-0.1, 0.04, -0.08, 0.95, 0.075], [0.1, 0.04, 0.08, 0.95, 0.075]],
  // walking
  [[0.03, 1.63, 0.03, 1.68, 0.11], [0, 0.95, 0.02, 1.38, 0.14], [0.02, 1.36, 0.27, 0.95, 0.05], [0.02, 1.36, -0.25, 0.98, 0.05], [0, 0.92, 0.24, 0.04, 0.07], [0, 0.92, -0.26, 0.08, 0.07]],
  // an arm up against the light
  [[0, 1.6, 0, 1.65, 0.11], [0, 0.95, 0, 1.36, 0.16], [0.17, 1.36, 0.36, 1.55, 0.05], [0.36, 1.55, 0.15, 1.77, 0.045], [-0.17, 1.36, -0.34, 0.98, 0.05], [-0.1, 0.04, -0.07, 0.95, 0.075], [0.16, 0.04, 0.07, 0.95, 0.075]],
  // a grown-up with a child by the hand
  [[-0.14, 1.63, -0.14, 1.68, 0.11], [-0.14, 0.95, -0.14, 1.38, 0.16], [-0.34, 0.85, -0.31, 1.36, 0.05], [0.03, 1.36, 0.2, 0.82, 0.045], [-0.23, 0.04, -0.2, 0.95, 0.07], [-0.05, 0.04, -0.08, 0.95, 0.07],
    [0.36, 0.98, 0.36, 1.0, 0.095], [0.36, 0.5, 0.36, 0.78, 0.1], [0.2, 0.82, 0.3, 0.76, 0.04], [0.3, 0.03, 0.32, 0.5, 0.05], [0.42, 0.03, 0.4, 0.5, 0.05]],
];

const SOFT = 0.07; // metres from dark to pale
const PALE = 0.34; // and from pale to the burnt ground
// (linear: soot, bleached ground, and scorched ground as WASTE_GLSL has it)
const SOOT = [0.004, 0.0035, 0.003], BLEACHED = [0.17, 0.155, 0.135], GROUND = [0.055, 0.049, 0.043];

/** One, lying on the ground: across is x, from its feet at 0 to its head at z = 1, facing up. */
export function shadowShape(limbs: Limb[]): THREE.BufferGeometry {
  const W = 0.9, FOOT = -0.36, HEAD = TALL + 0.36, nx = 28, ny = 42;
  const off = (x: number, y: number) => Math.min(...limbs.map(([x0, y0, x1, y1, r]) => {
    const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) - r;
  }));
  const ease = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
  const at: number[] = [], colour: number[] = [], far: number[] = [], index: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const x = -W + (2 * W * i) / nx, y = FOOT + ((HEAD - FOOT) * j) / ny, d = off(x, y);
      const pale = ease((d + SOFT / 2) / SOFT), gone = ease((d - SOFT / 2) / PALE);
      at.push(x, 0, y / TALL);
      far.push(d);
      for (let k = 0; k < 3; k++) colour.push(SOOT[k] + (BLEACHED[k] - SOOT[k]) * pale + (GROUND[k] - BLEACHED[k]) * gone);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      // (nothing where it's only ground)
      if (Math.min(far[a], far[b], far[c], far[d]) < PALE) index.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(colour), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(at.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
  g.setIndex(index);
  return g;
}

/** 0 to 1 for a place, always the same. */
function lot(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 4), 0x85ebca6b) ^ Math.imul(Math.round(z * 4), 0xc2b2ae35) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

type Streets = { graph: Pick<WalkGraph, "x" | "z" | "neighbours">; townNodes(x: number, z: number): number[] };
/** Where people stood along the pavements near (x, z). */
export function stoodAbout(streets: Streets, x: number, z: number): { x: number; z: number }[] {
  const g = streets.graph, out: { x: number; z: number }[] = [], done = new Set<string>();
  for (const n of streets.townNodes(x, z))
    for (const m of g.neighbours(n)) {
      if (done.has(`${m},${n}`)) continue;
      done.add(`${n},${m}`);
      // (from the same end whichever it's come to by)
      const [a, b] = g.x(n) < g.x(m) || (g.x(n) === g.x(m) && g.z(n) <= g.z(m)) ? [n, m] : [m, n];
      const x0 = g.x(a), z0 = g.z(a), dx = g.x(b) - x0, dz = g.z(b) - z0, long = Math.hypot(dx, dz);
      const slots = long / APART;
      for (let k = 0; k < slots; k++) {
        const mx = x0 + dx / 2, mz = z0 + dz / 2;
        // (a short piece of pavement has its share of a place)
        if (lot(mx, mz, k * 3 + 1) > SHARE * Math.min(1, slots - k)) continue;
        const t = (k + lot(mx, mz, k * 3 + 2) * Math.min(1, slots - k)) / slots, side = (lot(mx, mz, k * 3 + 3) - 0.5) * 1.2;
        out.push({ x: x0 + dx * t - (dz / (long || 1)) * side, z: z0 + dz * t + (dx / (long || 1)) * side });
      }
    }
  return out;
}

export function bodyShadows(o: {
  add: (m: THREE.Object3D) => void;
  streets: Streets;
  /** The height of what's drawn on the ground at (x, z). */
  surface: (x: number, z: number) => number;
  /** Where there's nothing to burn one into: water. */
  bare?: (x: number, z: number) => boolean;
}) {
  let meshes: THREE.InstancedMesh[] | undefined; // (made when there's a first one to draw)
  let at = { x: Infinity, z: Infinity }, seen = "", wait = 0;
  const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  const show = (x: number, z: number) => {
    const places = stoodAbout(o.streets, x, z);
    for (const d of devastation()) for (let i = 0; i + 1 < (d.dead?.length ?? 0); i += 2) places.push({ x: d.x + d.dead![i] / 10, z: d.z + d.dead![i + 1] / 10 });
    const counts = OUTLINES.map(() => 0);
    const near = places.map((p) => ({ ...p, off: Math.hypot(p.x - x, p.z - z) })).filter((p) => p.off < RANGE).sort((a, b) => a.off - b.off);
    for (const p of near) {
      const by = wastedBy(p.x, p.z);
      if (!by || o.bare?.(p.x, p.z)) continue;
      const k = Math.floor(lot(p.x, p.z, 91) * OUTLINES.length);
      if (counts[k] >= MOST) continue;
      meshes ??= OUTLINES.map((limbs, i) => {
        const mesh = new THREE.InstancedMesh(shadowShape(limbs), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), MOST);
        mesh.name = `body shadows:${i}`;
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.userData.still = true; // (the ports are sent them again only when they're picked again: port.ts moversFrame)
        mesh.userData.cullRadius = 1e9;
        o.add(mesh);
        return mesh;
      });
      // away from the middle, and the longer the further off it was: the light came in lower
      const far = Math.hypot(p.x - by.x, p.z - by.z), ax = far > 0.5 ? (p.x - by.x) / far : 1, az = far > 0.5 ? (p.z - by.z) / far : 0;
      const long = Math.min(4.2, 1.7 + far / 2500), wide = 0.95 + lot(p.x, p.z, 92) * 0.15;
      // laid from the ground at its feet to the ground at its head, and tipped to the ground either side
      const foot = o.surface(p.x, p.z), hx = p.x + ax * long, hz = p.z + az * long, head = o.surface(hx, hz);
      const mx = p.x + (ax * long) / 2, mz = p.z + (az * long) / 2;
      const tip = o.surface(mx + az * 0.4, mz - ax * 0.4) - o.surface(mx - az * 0.4, mz + ax * 0.4);
      // (a kerb or a wall's edge in the way: it'd stand up like a board)
      if (![foot, head, tip].every(Number.isFinite) || Math.abs(head - foot) > long * 0.6 || Math.abs(tip) > 0.5) continue;
      const up = Math.max(0, o.surface(mx, mz) - (foot + head) / 2);
      if (up > 0.25) continue;
      Z.set(ax * long, head - foot, az * long);
      X.set(az, tip / 0.8, -ax).normalize();
      Y.crossVectors(Z, X).normalize();
      m.makeBasis(X.multiplyScalar(wide), Y, Z).setPosition(p.x, foot + up + LIFT, p.z);
      meshes[k].setMatrixAt(counts[k]++, m);
    }
    meshes?.forEach((mesh, i) => {
      if (!mesh.count && !counts[i]) return;
      mesh.count = counts[i];
      mesh.instanceMatrix.needsUpdate = true;
    });
  };
  return {
    /** Each frame: those round (x, z). Nothing to do with no bomb gone off. */
    update(x: number, z: number, dt: number) {
      const all = devastation();
      if (!all.length && !meshes?.some((mesh) => mesh.count)) return;
      wait -= dt;
      // (as a front comes over they're there behind it; and gone again with the waste, if it's put back)
      const now = `${all.length} ${passes(x, z)} ${wastedBy(x, z) ? 1 : 0} ${all.reduce((n, d) => n + (d.dead?.length ?? 0), 0)}`;
      if (Math.hypot(x - at.x, z - at.z) < REPICK && now === seen && wait > 0) return;
      at = { x, z };
      seen = now;
      wait = 2;
      show(x, z);
    },
  };
}
