import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type Parts, painted, tube } from "../items/parts";
import { closeDetail } from "../render/closeDetail";
import type { CarKind } from "./carKinds";

// The vehicles with a body of their own, life-size, their origin on the ground under the middle, their nose along -Z:
// a main battle tank, a fire engine, an ambulance, an airfield's tug, and what armed police and the army come in. Each is a few merged meshes coloured by vertex
// (the bodywork, the glass, the lamps) and its wheels, named "wheel", which carMesh.ts turns.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const drum = (r: number, len: number, x: number, y: number, z: number, axis: "x" | "y" | "z" = "x", sides = 16, r2 = r) => {
  const g = new THREE.CylinderGeometry(r2, r, len, sides);
  if (axis === "x") g.rotateZ(-Math.PI / 2);
  if (axis === "z") g.rotateX(-Math.PI / 2);
  return g.translate(x, y, z);
};

/** A side view (z, y points round it) carried across `width`, its middle at `x`: a hull, a cab. */
function prism(side: [number, number][], width: number, x = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(side.map(([z, y]) => new THREE.Vector2(z, y))), { depth: width, bevelEnabled: false });
  return bare(g.rotateY(-Math.PI / 2).translate(width / 2 + x, 0, 0));
}

/** Only what's drawn: positions and flat normals. */
function bare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry().setAttribute("position", flat.getAttribute("position"));
  out.computeVertexNormals();
  return out;
}

/** A solid between two level outlines of as many points (x, z), each going round the same way: a turret, a rounded body. */
function between(low: [number, number][], y0: number, high: [number, number][], y1: number): THREE.BufferGeometry {
  const n = low.length, pos: number[] = [];
  const a = low.map(([x, z]) => V(x, y0, z)), b = high.map(([x, z]) => V(x, y1, z));
  const mid = [...a, ...b].reduce((s, p) => s.add(p), V(0, 0, 0)).divideScalar(2 * n);
  const tri = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
    const out = q.clone().sub(p).cross(r.clone().sub(p)).dot(p.clone().sub(mid)) >= 0;
    for (const v of out ? [p, q, r] : [p, r, q]) pos.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(a[i], a[j], b[j]);
    tri(a[i], b[j], b[i]);
    if (i > 0 && i < n - 1) {
      tri(a[0], a[i], a[i + 1]);
      tri(b[0], b[i], b[i + 1]);
    }
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A rectangle in plan with its corners cut or rounded, `r` in: for `between`. */
function plan(w: number, l: number, r: number, z = 0, steps = 3): [number, number][] {
  const out: [number, number][] = [];
  for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
    for (let k = 0; k <= steps; k++) {
      const a = (from + k / steps) * (Math.PI / 2);
      out.push([sx * (w / 2 - r) + Math.cos(a) * r, z + sz * (l / 2 - r) + Math.sin(a) * r]);
    }
  return out;
}

const merged = (parts: Parts): THREE.BufferGeometry => {
  for (const g of parts) for (const name of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(name)) g.deleteAttribute(name);
  return mergeGeometries(parts)!;
};
const named = <T extends THREE.Object3D>(o: T, name: string): T => ((o.name = name), o);

/** Bodywork, glass and lamps gathered as they're made, then a mesh of each. */
class Kit {
  body: Parts = [];
  matt: Parts = [];
  glass: Parts = [];
  heads: Parts = [];
  tails: Parts = [];
  add(hex: number, ...gs: THREE.BufferGeometry[]) {
    for (const g of gs) painted(this.body, g, hex);
  }
  rubber(hex: number, ...gs: THREE.BufferGeometry[]) {
    for (const g of gs) painted(this.matt, g, hex);
  }
  /** Both sides: made at +x, and its mirror. */
  pair(hex: number, make: (s: number) => THREE.BufferGeometry) {
    this.add(hex, make(1), make(-1));
  }
  pane(...gs: THREE.BufferGeometry[]) {
    for (const g of gs) painted(this.glass, g, 0x1b2731);
  }
  into(root: THREE.Group, gloss: number) {
    const mesh = (parts: Parts, m: THREE.Material, name: string) => {
      if (parts.length) root.add(named(new THREE.Mesh(merged(parts), m), name));
    };
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: gloss, metalness: 0.15 });
    closeDetail(paint, "paint");
    const matt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    closeDetail(matt, "rubber");
    mesh(this.body, paint, "bodywork");
    mesh(this.matt, matt, "running");
    mesh(this.glass, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.4 }), "glass");
    mesh(this.heads, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x605a40, roughness: 0.15 }), "headlamps");
    // (unlit: the native games draw a material's glow after dark in a window's warm colour, whatever its own)
    mesh(this.tails, new THREE.MeshBasicMaterial({ vertexColors: true }), "taillamps");
  }
}

/** Wheels at (x, z) each side, `r` in radius: a tyre, a rim and its nuts, one mesh each to turn. */
function wheels(root: THREE.Group, r: number, width: number, at: { x: number; z: number; steers?: boolean }[], rim: number, tyre = 0x141517): void {
  const parts: Parts = [];
  painted(parts, new THREE.LatheGeometry([[r * 0.58, -0.5], [r * 0.9, -0.5], [r, -0.36], [r, 0.36], [r * 0.9, 0.5], [r * 0.58, 0.5]].map(([a, b]) => new THREE.Vector2(a, b * width)), 18).rotateZ(-Math.PI / 2), tyre);
  painted(parts, drum(r * 0.6, width * 0.78, 0, 0, 0, "x", 16), rim);
  painted(parts, drum(r * 0.42, width * 0.86, 0, 0, 0, "x", 14), 0x2a2c2e);
  painted(parts, drum(r * 0.2, width * 1.04, 0, 0, 0, "x", 10), rim);
  for (let k = 0; k < 6; k++) painted(parts, drum(0.024, width * 0.9, 0, Math.cos((k * Math.PI) / 3) * r * 0.32, Math.sin((k * Math.PI) / 3) * r * 0.32, "x", 5), rim);
  const g = merged(parts), m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  for (const { x, z, steers } of at)
    for (const s of [-1, 1]) {
      const w = named(new THREE.Mesh(g, m), "wheel");
      w.position.set(s * x, r, z);
      w.userData.radius = r;
      w.userData.steers = !!steers;
      root.add(w);
    }
}

/** The dark of a wheel's well under its arch, on the side at x: a half disc a hair proud of it (the wheel stands out past it). */
const well = (x: number, r: number, y: number, z: number) => bare(new THREE.CircleGeometry(r, 18, 0, Math.PI)).rotateY((Math.sign(x) * Math.PI) / 2).translate(x, y, z);

/** Letters five high, for a vehicle's name on its side. */
const FONT: Record<string, string[]> = {
  A: ["010", "101", "111", "101", "101"], B: ["110", "101", "110", "101", "110"], C: ["011", "100", "100", "100", "011"], E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"], I: ["1", "1", "1", "1", "1"], L: ["100", "100", "100", "100", "111"], M: ["10001", "11011", "10101", "10001", "10001"],
  N: ["1001", "1101", "1011", "1001", "1001"], O: ["010", "101", "101", "101", "010"], P: ["110", "101", "110", "100", "100"], R: ["110", "101", "110", "101", "101"], U: ["101", "101", "101", "101", "111"],
  Y: ["101", "101", "010", "010", "010"],
  S: ["011", "100", "010", "001", "110"], T: ["111", "010", "010", "010", "010"], W: ["10001", "10001", "10101", "11011", "10001"],
};
/**
 * A word in letters `h` high, its middle at (0, 0), facing +z: each run of a letter's squares a flat strip, put where
 * `lay` says (a side, a bonnet), to be read from in front of it.
 */
export function lettering(word: string, h: number, lay: (x: number, y: number) => THREE.Vector3): THREE.BufferGeometry {
  const px = h / 5, wide = [...word].reduce((n, c) => n + FONT[c][0].length + 1, -1) * px, pos: number[] = [];
  let x = -wide / 2;
  for (const c of word) {
    FONT[c].forEach((row, j) => {
      for (const run of row.matchAll(/1+/g)) {
        const x0 = x + run.index * px, x1 = x0 + run[0].length * px, y1 = h / 2 - j * px, y0 = y1 - px;
        const [a, b, d, e] = [lay(x0, y0), lay(x1, y0), lay(x1, y1), lay(x0, y1)];
        for (const p of [a, b, d, a, d, e]) pos.push(p.x, p.y, p.z);
      }
    });
    x += (FONT[c][0].length + 1) * px;
  }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** Laid on the side at x (its sign: which side), its middle at (y, z). */
export const onSide = (x: number, y: number, z: number) => (a: number, b: number) => V(x, y + b, z - Math.sign(x) * a);
/** Laid on the front (`way` -1) or the back (1) at z. */
export const onEnd = (z: number, y: number, way: number) => (a: number, b: number) => V(a * way, y + b, z);

/** Two rows of squares along a side at x, from z0 to z1: Battenburg markings. */
function squares(kit: Kit, x: number, z0: number, z1: number, y: number, size: number, one: number, two: number) {
  const n = Math.round((z1 - z0) / size), d = (z1 - z0) / n;
  for (let i = 0; i < n; i++)
    for (let row = 0; row < 2; row++) for (const s of [-1, 1]) kit.add((i + row) % 2 ? one : two, box(0.012, size, d, s * x, y + (row + 0.5) * size, z0 + (i + 0.5) * d));
}

/** Red and yellow chevrons across a back end at z, up to a point in the middle. */
function chevrons(kit: Kit, z: number, w: number, y0: number, y1: number) {
  const step = 0.36, rise = w / 2;
  for (const s of [-1, 1])
    for (let k = 0, y = y0 - rise; y < y1; y += step, k++) {
      // (each stripe cut to the panel: a leaning band from the outer edge up to the middle)
      const shape: [number, number][] = [];
      const top = (x: number) => y + step + (1 - x / (w / 2)) * rise, low = (x: number) => y + (1 - x / (w / 2)) * rise;
      const N = 6, clamp = (v: number) => Math.min(y1, Math.max(y0, v));
      for (let i = 0; i <= N; i++) shape.push([(i / N) * (w / 2), clamp(low((i / N) * (w / 2)))]);
      for (let i = N; i >= 0; i--) shape.push([(i / N) * (w / 2), clamp(top((i / N) * (w / 2)))]);
      const pos: number[] = [];
      for (let i = 0; i < N; i++) {
        const [a, b, c, d] = [shape[i], shape[i + 1], shape[2 * N - i], shape[2 * N + 1 - i]].map(([x, h]) => V(s * x, h, z));
        for (const p of s > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) pos.push(p.x, p.y, p.z);
      }
      const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
      kit.add(k % 2 ? 0xe8df1e : 0xc4161c, g);
    }
}

/**
 * Blue lights: a bar at each of `at` (its middle, and its half-width), a lamp at each end named blueLeft and blueRight,
 * and a bright copy of each just outside it, blueLeftLit and blueRightLit, shown in turn to flash (carMesh.ts flashBlues).
 */
export function blueLights(root: THREE.Group, at: { x?: number; y: number; z: number; half: number; middle?: number }[]): void {
  const left: Parts = [], right: Parts = [], base: Parts = [];
  for (const { x = 0, y, z, half, middle } of at) {
    const w = half * 0.62;
    for (const [s, into] of [[-1, left], [1, right]] as const) painted(into, bare(between(plan(w, 0.26, 0.06, 0, 2), 0, plan(w * 0.94, 0.2, 0.05, 0, 2), 0.12)).translate(x + s * (half - w / 2), y + 0.03, z), 0xffffff);
    painted(base, box(half * 2, 0.04, 0.28, x, y + 0.02, z), 0x17191c);
    if (middle !== undefined) painted(base, box(half * 0.72, 0.11, 0.22, x, y + 0.09, z), middle);
  }
  for (const [parts, name] of [[left, "blueLeft"], [right, "blueRight"]] as const) {
    const lamp = merged(parts), lit = lamp.clone(), p = lit.getAttribute("position"), n = lit.getAttribute("normal");
    for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) + n.getX(k) * 0.008, p.getY(k) + n.getY(k) * 0.008, p.getZ(k) + n.getZ(k) * 0.008);
    root.add(named(new THREE.Mesh(lamp, new THREE.MeshStandardMaterial({ color: 0x1238c8, roughness: 0.15 })), name));
    const flash = named(new THREE.Mesh(lit, new THREE.MeshBasicMaterial({ color: 0x5aa2ff })), `${name}Lit`);
    flash.visible = false;
    root.add(flash);
  }
  root.add(named(new THREE.Mesh(merged(base), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })), "lightBar"));
}

// ---- the tank

const GREEN = 0x4b5337, BLACK = 0x23261f, STEEL = 0x3a3c38, SHADOW = 0x1a1c19;

/** A geometry's triangles split until none has a side over `size`, for a pattern coloured by triangle. */
function diced(g: THREE.BufferGeometry, size: number): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g, p = src.getAttribute("position"), n = src.getAttribute("normal"), pos: number[] = [], nor: number[] = [];
  type Corner = { p: THREE.Vector3; n: THREE.Vector3 };
  const todo: Corner[][] = [];
  for (let i = 0; i < p.count; i += 3) todo.push([0, 1, 2].map((k) => ({ p: new THREE.Vector3().fromBufferAttribute(p, i + k), n: new THREE.Vector3().fromBufferAttribute(n, i + k) })));
  while (todo.length) {
    const t = todo.pop()!, sides = [0, 1, 2].map((k) => t[k].p.distanceTo(t[(k + 1) % 3].p)), k = sides.indexOf(Math.max(...sides));
    if (sides[k] <= size) {
      for (const v of t) pos.push(...v.p.toArray()), nor.push(...v.n.toArray());
      continue;
    }
    const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], m = { p: a.p.clone().lerp(b.p, 0.5), n: a.n.clone().lerp(b.n, 0.5).normalize() };
    todo.push([a, m, c], [m, b, c]);
  }
  const out = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
}

/** Black over green in broad leaning bands, as the British Army paints them. */
export function camouflaged(parts: Parts, g: THREE.BufferGeometry, size = 0.45): void {
  const d = diced(g, size), p = d.getAttribute("position"), rgb = new Float32Array(p.count * 3);
  const green = new THREE.Color(GREEN), black = new THREE.Color(BLACK);
  for (let i = 0; i < p.count; i += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => (p.getComponent(i, k) + p.getComponent(i + 1, k) + p.getComponent(i + 2, k)) / 3);
    const v = Math.sin(z * 1.55 + x * 0.9 + y * 1.3) + 0.6 * Math.sin(z * 0.75 - x * 1.7 + 1.3) + 0.35 * Math.sin(x * 3.1 + y * 2.3 + z * 2.7);
    const c = v > 0.62 ? black : green;
    for (let k = 0; k < 3; k++) rgb.set([c.r, c.g, c.b], (i + k) * 3);
  }
  d.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  parts.push(d);
}

/** The track's run round its wheels: the outline round circles (z, y, r), as points about `step` apart. */
function trackRun(circles: [number, number, number][], step: number): [number, number][] {
  const pts: [number, number][] = [];
  for (const [z, y, r] of circles) for (let k = 0; k < 48; k++) pts.push([z + Math.cos((k * Math.PI) / 24) * r, y + Math.sin((k * Math.PI) / 24) * r]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (from: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of from) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  const out: [number, number][] = [];
  let left = 0;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; left < len; left += step) out.push([a[0] + ((b[0] - a[0]) * left) / len, a[1] + ((b[1] - a[1]) * left) / len]);
    left -= len;
  });
  return out;
}

/** A main battle tank of the Challenger 2's build and size: 7.8 m of hull, 3.5 m wide, 2.5 m to the turret's roof. */
function buildTank(): THREE.Group {
  const root = new THREE.Group();
  const hull: Parts = [], turret: Parts = [], gun: Parts = [], tracks: Parts = [];
  const olive = (parts: Parts, ...gs: THREE.BufferGeometry[]) => gs.forEach((g) => painted(parts, g, GREEN));
  const dark = (parts: Parts, ...gs: THREE.BufferGeometry[]) => gs.forEach((g) => painted(parts, g, SHADOW));
  const steel = (parts: Parts, ...gs: THREE.BufferGeometry[]) => gs.forEach((g) => painted(parts, g, STEEL));

  // the hull: a tub between the tracks, its nose sloped back above and below, and the sponsons out over them
  camouflaged(hull, prism([[-3.35, 0.42], [-3.9, 0.95], [-2.2, 1.44], [3.75, 1.44], [3.85, 1.15], [3.5, 0.5]], 2.15));
  for (const s of [-1, 1]) camouflaged(hull, prism([[-3.5, 1.08], [-2.35, 1.41], [3.8, 1.41], [3.8, 1.12]], 0.66, s * 1.4));
  for (const s of [-1, 1]) {
    // the skirts: plates with a gap between each, the first cut back, a rubber flap under them
    for (let k = 0; k < 7; k++) {
      const z = -2.86 + k * 0.94, low = k === 0 ? 0.86 : 0.66;
      camouflaged(hull, prism([[z - 0.455, low], [z - 0.455, 1.36], [z + 0.455, 1.36], [z + 0.455, 0.66]], 0.05, s * 1.73), 0.6);
      dark(hull, box(0.025, 0.12, 0.89, s * 1.725, k === 0 ? 0.74 : 0.61, z));
      for (const b of [-0.3, 0.3]) steel(hull, drum(0.03, 0.03, s * 1.765, 1.24, z + b, "x", 6));
    }
    // a mudguard over each end of the track; headlamps in their guards; a towing eye at each corner
    olive(hull, box(0.66, 0.04, 0.5, s * 1.4, 1.12, -3.7), box(0.66, 0.04, 0.3, s * 1.4, 1.2, 3.92));
    dark(hull, box(0.6, 0.42, 0.03, s * 1.4, 0.94, 4.05));
    steel(hull, new THREE.TorusGeometry(0.085, 0.03, 6, 12).rotateY(Math.PI / 2).translate(s * 0.8, 0.82, -3.86), new THREE.TorusGeometry(0.085, 0.03, 6, 12).rotateY(Math.PI / 2).translate(s * 0.8, 0.8, 3.8));
    olive(hull, box(0.42, 0.05, 0.05, s * 1.15, 1.52, -3.02), box(0.04, 0.24, 0.05, s * 0.95, 1.4, -3.02), box(0.04, 0.24, 0.05, s * 1.35, 1.4, -3.02));
    // the tow cable along the deck, an eye at each end; tools; the fuel drums on the back
    const cable = new THREE.CatmullRomCurve3([V(s * 1.02, 1.47, -1.9), V(s * 1.42, 1.44, -1.4), V(s * 1.5, 1.44, 0.6), V(s * 1.45, 1.44, 2.6), V(s * 1.1, 1.47, 3.4)]);
    steel(hull, new THREE.TubeGeometry(cable, 20, 0.022, 5));
    olive(hull, drum(0.3, 0.95, s * 0.62, 1.12, 4.12, "x", 18));
    for (const x of [0.3, 0.62, 0.94]) dark(hull, drum(0.31, 0.035, s * x, 1.12, 4.12, "x", 18));
  }
  // the driver's hatch and its periscopes; the engine's deck, louvred; its exhausts
  olive(hull, drum(0.36, 0.07, 0, 1.44, -2.02, "y", 18));
  for (const x of [-0.24, 0, 0.24]) dark(hull, box(0.18, 0.09, 0.08, x, 1.49, -2.35 + Math.abs(x) * 0.25));
  olive(hull, box(2.05, 0.05, 1.5, 0, 1.46, 2.95));
  for (let k = 0; k < 11; k++) for (const x of [-0.52, 0.52]) dark(hull, box(0.86, 0.02, 0.05, x, 1.492, 2.32 + k * 0.125));
  for (const x of [-0.7, 0.7]) dark(hull, box(0.34, 0.16, 0.05, x, 0.78, 3.72));

  // the tracks: a belt round the idler, the six road wheels and the sprocket, a pad to every link
  const run = trackRun([[-3.22, 0.72, 0.4], [-2.55, 0.5, 0.47], [2.55, 0.5, 0.47], [3.25, 0.74, 0.4]], 0.18);
  for (const s of [-1, 1])
    run.forEach(([z, y], i) => {
      const [zn, yn] = run[(i + 1) % run.length], [zp, yp] = run[(i + run.length - 1) % run.length];
      const turn = Math.atan2(-(yn - yp), zn - zp);
      painted(tracks, new THREE.BoxGeometry(0.62, 0.035, 0.185).rotateX(turn).translate(s * 1.38, y, z), 0x2b2c2a);
      const out = V(0, Math.cos(turn), Math.sin(turn)); // (out from the run: its pads, and in: its horns)
      for (const x of [-0.16, 0.16]) painted(tracks, new THREE.BoxGeometry(0.25, 0.035, 0.12).rotateX(turn).translate(s * 1.38 + x, y - out.y * 0.03, z - out.z * 0.03), 0x191a19);
    });
  const spots = [-2.55, -1.53, -0.51, 0.51, 1.53, 2.55];
  wheels(root, 0.42, 0.44, spots.map((z) => ({ x: 1.38, z })), GREEN, 0x1c1d1b);
  wheels(root, 0.36, 0.4, [{ x: 1.38, z: -3.22 }, { x: 1.38, z: 3.25 }], 0x41463a, STEEL);
  root.children.forEach((w) => (w.position.y = Math.abs(w.position.z) > 3 ? 0.73 : 0.5));

  // the turret: faceted, its front a wedge, on its ring; a bustle behind with its bins, a rack and a rolled net
  steel(turret, drum(1.18, 0.08, 0, 1.47, 0.25, "y", 28));
  const low: [number, number][] = [[-0.62, -1.75], [0.62, -1.75], [1.48, -0.72], [1.52, 1.35], [1.22, 2.35], [-1.22, 2.35], [-1.52, 1.35], [-1.48, -0.72]];
  const high: [number, number][] = [[-0.55, -1.22], [0.55, -1.22], [1.16, -0.5], [1.2, 1.3], [1.02, 2.2], [-1.02, 2.2], [-1.2, 1.3], [-1.16, -0.5]];
  camouflaged(turret, between(low.map(([x, z]) => [x * 0.94, z * 0.97]), 1.5, low, 1.74));
  camouflaged(turret, between(low, 1.74, high, 2.36));
  for (const s of [-1, 1]) {
    camouflaged(turret, between([[s * 1.4, 0.35], [s * 1.72, 0.45], [s * 1.7, 1.55], [s * 1.36, 1.6]], 1.72, [[s * 1.22, 0.4], [s * 1.6, 0.5], [s * 1.58, 1.5], [s * 1.18, 1.55]], 2.18), 0.42);
    for (const z of [0.82, 1.18]) steel(turret, box(0.02, 0.1, 0.05, s * 1.665, 1.98, z));
    // five smoke dischargers a side, splayed
    for (let k = 0; k < 5; k++) olive(turret, drum(0.045, 0.24, 0, 0, 0, "z", 8).rotateX(0.5).rotateY(-s * (0.3 + k * 0.18)).translate(s * (0.98 + k * 0.085), 2.0 + (k % 2) * 0.1, -0.98 + k * 0.1));
  }
  steel(turret, box(2.2, 0.04, 0.04, 0, 1.78, 2.86), box(2.2, 0.04, 0.04, 0, 2.12, 2.86));
  for (let k = 0; k < 7; k++) steel(turret, box(0.03, 0.38, 0.03, -1.1 + k * 0.366, 1.95, 2.86));
  for (const s of [-1, 1]) steel(turret, box(0.03, 0.04, 0.55, s * 1.1, 1.78, 2.6), box(0.03, 0.04, 0.6, s * 1.1, 2.12, 2.58));
  painted(turret, drum(0.17, 1.9, 0, 1.97, 2.62, "x", 12), 0x6b6647);
  painted(turret, box(0.62, 0.3, 0.32, 0.5, 2.27, 2.58), 0x575c40);
  for (const x of [-0.75, -0.4]) painted(turret, box(0.28, 0.4, 0.16, x, 2.3, 2.62), 0x4d5436);
  // the commander's cupola with its ring of periscopes, and sight; the loader's hatch and his machine gun
  olive(turret, drum(0.44, 0.16, 0.55, 2.43, 0.5, "y", 20), drum(0.31, 0.05, 0.55, 2.53, 0.52, "y", 18));
  for (let k = 0; k < 8; k++) dark(turret, new THREE.BoxGeometry(0.17, 0.09, 0.06).translate(0, 0, 0.42).rotateY((k * Math.PI) / 4).translate(0.55, 2.47, 0.5));
  olive(turret, box(0.34, 0.36, 0.34, 0.5, 2.54, -0.28), drum(0.36, 0.06, -0.52, 2.39, 0.55, "y", 18));
  painted(turret, box(0.26, 0.2, 0.02, 0.5, 2.58, -0.46), 0x31506a);
  steel(turret, drum(0.03, 0.3, -0.52, 2.5, 0.15, "y", 8), box(0.1, 0.13, 0.42, -0.52, 2.66, 0.15), drum(0.017, 0.62, -0.52, 2.69, -0.36, "z", 6), box(0.16, 0.13, 0.18, -0.4, 2.65, 0.12));
  // the gun: its mantlet and the sight over it; a sleeved barrel, the fume extractor part way, its reference at the muzzle
  camouflaged(gun, between([[-0.52, -2.18], [0.52, -2.18], [0.6, -1.45], [-0.6, -1.45]], 1.62, [[-0.4, -2.05], [0.4, -2.05], [0.5, -1.3], [-0.5, -1.3]], 2.14), 0.42);
  olive(gun, box(0.46, 0.3, 0.62, 0, 2.28, -1.62));
  dark(gun, box(0.36, 0.2, 0.02, 0, 2.29, -1.94), drum(0.03, 0.12, -0.34, 1.95, -2.18, "z", 8));
  const barrel = new THREE.LatheGeometry(([[0, 1.9], [0.19, 1.9], [0.19, 2.35], [0.145, 2.42], [0.14, 4.05], [0.2, 4.13], [0.2, 4.95], [0.135, 5.03], [0.12, 6.95], [0.135, 6.97], [0.135, 7.12], [0.075, 7.12], [0.07, 6.9], [0, 6.9]] as const).map(([r, z]) => new THREE.Vector2(r, z)), 18).rotateX(-Math.PI / 2).translate(0, 1.88, 0);
  olive(gun, barrel);
  for (const z of [2.95, 3.5, 5.6, 6.2]) dark(gun, drum(z < 4 ? 0.15 : 0.137, 0.045, 0, 1.88, -z, "z", 18));
  steel(gun, box(0.07, 0.07, 0.16, 0, 2.04, -7.03));

  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
  const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.2 });
  root.add(named(new THREE.Mesh(merged(hull), paint), "hull"), named(new THREE.Mesh(merged(tracks), iron), "tracks"));
  // the turret on its ring, and the gun on its trunnions in it (combat/mounted.ts turns and lifts them)
  const ring = V(0, 1.47, 0.25), trunnion = V(0, 1.89, -1.2);
  const turretMount = named(new THREE.Group(), "turretMount"), gunMount = named(new THREE.Group(), "gunMount");
  turretMount.position.copy(ring);
  gunMount.position.copy(trunnion).sub(ring);
  gunMount.userData.barrel = 6;
  gunMount.add(named(new THREE.Mesh(merged(gun).translate(-trunnion.x, -trunnion.y, -trunnion.z), paint), "gun"));
  turretMount.add(named(new THREE.Mesh(merged(turret).translate(-ring.x, -ring.y, -ring.z), paint), "turret"), gunMount);
  root.add(turretMount);
  const aerial: Parts = [];
  for (const s of [-1, 1]) tube(aerial, V(s * 0.95, 2.3, 1.95), V(s * 1.0, 4.1, 2.25), 0.012, SHADOW);
  turretMount.add(named(new THREE.Mesh(merged(aerial).translate(-ring.x, -ring.y, -ring.z), iron), "aerial"));
  const lamps = new Kit();
  for (const s of [-1, 1]) {
    painted(lamps.heads, drum(0.085, 0.06, s * 1.07, 1.4, -3.05, "z", 12), 0xe8ecef);
    painted(lamps.heads, drum(0.06, 0.06, s * 1.24, 1.39, -3.05, "z", 10), 0xe8ecef);
    painted(lamps.tails, box(0.14, 0.09, 0.04, s * 1.4, 1.27, 3.84), 0x8a0a0a);
  }
  lamps.into(root, 0.5);
  return root;
}

// ---- the fire engine and the ambulance

/** The panes of a cab whose front leans from (z0, y0) up to (z1, y1): the windscreen, two panels with a pillar's edge. */
const screen = (z0: number, y0: number, z1: number, y1: number, w: number) => {
  const lean = Math.atan2(z1 - z0, y1 - y0), len = Math.hypot(z1 - z0, y1 - y0);
  return new THREE.BoxGeometry(w, len, 0.03).rotateX(lean).translate(0, (y0 + y1) / 2, (z0 + z1) / 2 - 0.008);
};

/** A pumping appliance: a crew cab, roller shutters over its lockers, a ladder and its gantry on the roof. */
function buildFireEngine(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  const RED = 0xc21318, YELLOW = 0xe8df1e, SILVER = 0xb9bfc4, DARK = 0x1b1d20;
  // the cab: flat-fronted, leaning a little, its roof's edge rounded; the pumping body behind it, a step higher
  k.add(RED, prism([[-3.9, 0.55], [-3.95, 1.45], [-3.78, 2.72], [-3.62, 2.92], [-3.4, 2.98], [-1.35, 2.98], [-1.35, 0.55]], 2.42));
  k.add(RED, bare(between(plan(2.48, 5.1, 0.08, 1.3), 0.72, plan(2.48, 5.1, 0.08, 1.3), 2.98)));
  k.add(DARK, box(2.3, 0.35, 7.2, 0, 0.62, 0.1), box(2.36, 0.06, 5, 0, 3.0, 1.3));
  k.add(SILVER, box(2.5, 0.05, 5.12, 0, 0.72, 1.3), box(2.5, 0.05, 5.12, 0, 2.86, 1.3));
  for (const s of [-1, 1]) {
    // roller shutters, slatted, each with its bar; the pump's bay under the wheel arch's line
    for (const [z, d, y0] of [[-0.55, 1.1, 0.86], [0.72, 1.2, 1.42], [2.1, 1.2, 1.42], [3.22, 0.86, 0.86]] as const) {
      const h = 2.76 - y0;
      k.add(SILVER, box(0.03, h, d, s * 1.245, y0 + h / 2, z));
      for (let y = y0 + 0.1; y < 2.72; y += 0.115) k.add(0x7f868c, box(0.012, 0.014, d - 0.04, s * 1.262, y, z));
      k.add(DARK, box(0.03, 0.05, d - 0.16, s * 1.27, y0 + 0.14, z));
    }
    // the cab's doors: their windows, handles, shut lines and steps
    k.pane(box(0.025, 0.78, 0.86, s * 1.212, 2.2, -3.13), box(0.025, 0.78, 0.86, s * 1.212, 2.2, -2.05));
    for (const z of [-3.62, -2.6, -2.55, -1.5]) k.add(0x7d0c10, box(0.012, 2.05, 0.018, s * 1.212, 1.7, z));
    for (const z of [-2.76, -1.68]) k.add(DARK, box(0.04, 0.05, 0.17, s * 1.225, 1.62, z));
    k.add(SILVER, box(0.16, 0.05, 0.8, s * 1.18, 0.5, -2.05), box(0.16, 0.05, 0.62, s * 1.18, 0.5, -3.7));
    // mirrors on their arms
    k.add(DARK, box(0.26, 0.04, 0.04, s * 1.33, 2.55, -3.78), box(0.09, 0.46, 0.2, s * 1.45, 2.32, -3.8));
    // arches over the wheels
    for (const z of [-2.55, 1.65]) k.rubber(0x131416, bare(new THREE.TorusGeometry(0.6, 0.05, 5, 14, Math.PI).rotateY(Math.PI / 2)).translate(s * 1.23, 0.55, z), well(s * (z < 0 ? 1.216 : 1.246), 0.6, 0.55, z));
    k.add(0xffffff, lettering("FIRE", 0.2, onSide(s * 1.222, 1.72, -2.05 - 0.02)));
  }
  for (let i = 0; i < 18; i++) for (const s of [-1, 1]) if (i % 2) k.add(YELLOW, box(0.014, 0.24, 0.41, s * 1.225, 1.28, -3.68 + i * 0.41));
  // the front: a windscreen, a grille with its bars, the bumper and its fog lamps, the name over it
  k.pane(screen(-3.93, 1.62, -3.8, 2.6, 2.16));
  k.add(0x7d0c10, box(0.03, 1.0, 0.05, 0, 2.12, -3.885));
  k.add(DARK, box(1.7, 0.42, 0.03, 0, 1.12, -3.945));
  for (let y = 0.96; y < 1.32; y += 0.085) k.add(SILVER, box(1.6, 0.018, 0.02, 0, y, -3.966));
  k.add(0xe9ecee, box(2.46, 0.3, 0.2, 0, 0.62, -3.95));
  k.add(0xffffff, lettering("FIRE", 0.17, onEnd(-3.968, 1.46, -1)));
  k.add(DARK, tubeOf(V(-0.5, 1.63, -3.96), V(0.35, 1.75, -3.94), 0.012), tubeOf(V(0.1, 1.63, -3.96), V(0.95, 1.75, -3.94), 0.012));
  // the back: chevrons, a shutter over the pump
  k.add(SILVER, box(1.5, 1.2, 0.03, 0, 2.05, 3.86));
  for (let y = 1.52; y < 2.62; y += 0.11) k.add(0x7f868c, box(1.46, 0.014, 0.01, 0, y, 3.88));
  chevrons(k, 3.862, 2.4, 0.78, 1.42);
  k.add(DARK, box(2.4, 0.16, 0.24, 0, 0.6, 3.88));
  // on the roof: a ladder on its gantry, a hard suction hose each side, a locker
  for (const x of [-0.62, -0.2]) k.add(SILVER, box(0.05, 0.1, 5.6, x, 3.26, 1.05));
  for (let z = -1.6; z < 3.8; z += 0.3) k.add(SILVER, drum(0.018, 0.42, -0.41, 3.26, z, "x", 6));
  for (const z of [-0.9, 3.3]) k.add(DARK, box(1.0, 0.05, 0.06, -0.41, 3.19, z), box(0.05, 0.18, 0.06, -0.86, 3.1, z), box(0.05, 0.18, 0.06, 0.05, 3.1, z));
  for (const x of [0.45, 0.65]) k.rubber(0x1b1b1c, drum(0.075, 4.2, x, 3.11, 1.4, "z", 10));
  k.add(SILVER, box(0.34, 0.24, 1.7, 0.98, 3.14, 1.9));
  for (const s of [-1, 1]) {
    painted(k.heads, box(0.36, 0.2, 0.04, s * 0.96, 0.92, -3.965), 0xe8ecef);
    painted(k.heads, drum(0.07, 0.03, s * 0.92, 0.62, -4.06, "z", 12), 0xf4e9b0);
    painted(k.tails, box(0.14, 0.34, 0.04, s * 1.12, 1.62, 3.87), 0x8a0a0a);
  }
  k.into(root, 0.32);
  wheels(root, 0.52, 0.34, [{ x: 1.08, z: -2.55, steers: true }, { x: 1.1, z: 1.65 }], SILVER);
  blueLights(root, [{ y: 2.98, z: -3.2, half: 0.95, middle: 0xe9ecee }, { x: -0.9, y: 2.98, z: 3.65, half: 0.24 }, { x: 0.9, y: 2.98, z: 3.65, half: 0.24 }]);
  return root;
}
const tubeOf = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
  const parts: Parts = [];
  tube(parts, a, b, r, 0);
  parts[0].deleteAttribute("color");
  return parts[0];
};

/** A front-line ambulance on a van's chassis: a sloped bonnet, a box body, yellow with green squares. */
function buildAmbulance(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  const YELLOW = 0xe9e02a, GREEN_ = 0x0b7a3c, DARK = 0x1b1d20;
  k.add(YELLOW, prism([[-2.95, 0.42], [-3, 0.82], [-2.9, 1.02], [-2.2, 1.3], [-1.42, 2.22], [-1.2, 2.3], [-0.7, 2.32], [-0.7, 0.42]], 1.98));
  k.add(YELLOW, bare(between(plan(2.12, 3.8, 0.1, 1.05), 0.46, plan(2.12, 3.8, 0.1, 1.05), 2.5)), bare(between(plan(2.12, 3.8, 0.1, 1.05), 2.5, plan(1.9, 3.5, 0.1, 1.05), 2.66)));
  k.add(YELLOW, prism([[-1.45, 2.3], [-0.95, 2.6], [-0.7, 2.6], [-0.7, 2.3]], 1.8));
  k.add(DARK, box(1.9, 0.22, 5.6, 0, 0.42, 0), box(2.02, 0.26, 0.16, 0, 0.52, -2.96), box(2.1, 0.14, 0.3, 0, 0.48, 3.02));
  k.add(DARK, box(1.0, 0.16, 0.03, 0, 0.88, -2.985));
  k.pane(screen(-2.24, 1.31, -1.46, 2.22, 1.72));
  for (const s of [-1, 1]) {
    k.pane(bare(prism([[-2.0, 1.33], [-1.36, 2.12], [-0.98, 2.12], [-0.98, 1.33]], 0.02, s * 0.992)), box(0.02, 0.45, 0.8, s * 1.064, 2.02, 0.2));
    k.add(0xb8b01a, box(0.012, 1.7, 0.016, s * 0.995, 1.3, -0.9), box(0.012, 1.85, 0.016, s * 1.064, 1.5, -0.35), box(0.012, 1.85, 0.016, s * 1.064, 1.5, 0.75));
    k.add(DARK, box(0.03, 0.04, 0.16, s * 1.0, 1.22, -1.08), box(0.03, 0.04, 0.16, s * 1.072, 1.32, 0.62), box(0.2, 0.05, 0.05, s * 1.08, 1.42, -1.95), box(0.09, 0.28, 0.17, s * 1.19, 1.48, -1.95));
    for (const z of [-1.95, 1.65]) k.rubber(0x131416, bare(new THREE.TorusGeometry(0.44, 0.04, 5, 14, Math.PI).rotateY(Math.PI / 2)).translate(s * (z < 0 ? 0.985 : 1.055), 0.4, z), well(s * (z < 0 ? 0.997 : 1.066), 0.44, 0.4, z));
    k.add(GREEN_, lettering("AMBULANCE", 0.2, onSide(s * 1.067, 1.62, 1.9 - 0.02)));
  }
  squares(k, 1.063, -0.75, 1.13, 0.72, 0.31, GREEN_, 0xf4ee55);
  squares(k, 1.063, 2.15, 2.85, 0.72, 0.31, GREEN_, 0xf4ee55);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) k.add(i % 2 ? GREEN_ : 0xf4ee55, box(0.012, 0.3, 0.17, s * 0.993, 0.98, -1.4 + i * 0.17));
  // its name across the bonnet, and on the back over the doors, chevrons below
  const slope = (1.3 - 1.02) / 0.7;
  k.add(GREEN_, lettering("AMBULANCE", 0.19, (a, b) => V(-a, 1.17 + b * slope * 0.93 + 0.006, -2.53 + b * 0.93)));
  k.add(GREEN_, lettering("AMBULANCE", 0.16, onEnd(2.957, 2.34, 1)));
  k.pane(box(0.72, 0.5, 0.02, -0.42, 1.85, 2.95), box(0.72, 0.5, 0.02, 0.42, 1.85, 2.95));
  k.add(0xb8b01a, box(0.016, 1.6, 0.012, 0, 1.4, 2.955));
  chevrons(k, 2.956, 1.9, 0.6, 1.5);
  for (const s of [-1, 1]) {
    painted(k.heads, box(0.34, 0.2, 0.06, s * 0.78, 0.92, -2.95), 0xe8ecef);
    painted(k.tails, box(0.1, 0.5, 0.03, s * 0.99, 1.1, 2.95), 0x8a0a0a);
  }
  k.into(root, 0.35);
  wheels(root, 0.37, 0.24, [{ x: 0.9, z: -1.95, steers: true }, { x: 0.97, z: 1.65 }], 0xb9bfc4);
  blueLights(root, [{ y: 2.58, z: -0.85, half: 0.8, middle: 0xf2f2ec }, { x: -0.72, y: 2.64, z: 2.6, half: 0.2 }, { x: 0.72, y: 2.64, z: 2.6, half: 0.2 }]);
  return root;
}

/** An airfield's tug: a low heavy body, chamfered, striped at its ends, an open-sided cab at its back with a beacon on it. */
export function buildTug(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  const YELLOW = 0xe0b020, DARK = 0x232528;
  k.add(YELLOW, bare(between(plan(2.16, 4.0, 0.16), 0.42, plan(2.16, 4.0, 0.16), 0.9)), bare(between(plan(2.16, 4.0, 0.16), 0.9, plan(1.96, 3.8, 0.16), 1.02)));
  k.add(DARK, bare(between(plan(2.3, 4.16, 0.2), 0.3, plan(2.3, 4.16, 0.2), 0.52)));
  for (const way of [-1, 1]) for (let i = -4; i <= 4; i++) k.add(i % 2 ? DARK : YELLOW, box(0.2, 0.2, 0.012, i * 0.2, 0.68, way * 2.004));
  // louvres over the engine; the cab: posts, a roof, a seat, the wheel, a windscreen
  for (let i = 0; i < 7; i++) k.add(DARK, box(1.2, 0.02, 0.06, 0, 1.03, -1.5 + i * 0.15));
  k.add(YELLOW, box(1.62, 0.34, 1.5, 0, 1.12, 1.02), box(1.7, 0.07, 1.6, 0, 1.98, 1.02));
  for (const x of [-0.77, 0.77]) for (const z of [0.31, 1.73]) k.add(YELLOW, box(0.07, 0.74, 0.07, x, 1.62, z));
  k.add(DARK, box(0.46, 0.1, 0.44, 0.35, 1.34, 1.2), box(0.46, 0.42, 0.09, 0.35, 1.56, 1.44), box(1.4, 0.14, 0.2, 0, 1.36, 0.42));
  k.add(DARK, new THREE.TorusGeometry(0.17, 0.018, 6, 16).rotateX(-0.9).translate(0.35, 1.5, 0.62));
  k.pane(box(1.46, 0.5, 0.025, 0, 1.68, 0.3), box(1.46, 0.5, 0.025, 0, 1.68, 1.75));
  k.add(DARK, box(0.3, 0.14, 0.24, 0, 0.5, -2.15), drum(0.045, 0.2, 0, 0.6, -2.18, "y", 10));
  for (const s of [-1, 1]) {
    painted(k.heads, drum(0.09, 0.04, s * 0.82, 0.86, -2.0, "z", 12), 0xe8ecef);
    painted(k.tails, box(0.16, 0.08, 0.03, s * 0.82, 0.86, 2.0), 0x8a0a0a);
  }
  k.into(root, 0.5);
  wheels(root, 0.44, 0.32, [{ x: 0.98, z: -1.3, steers: true }, { x: 0.98, z: 1.3 }], 0xd9d9d2);
  root.add(named(new THREE.Mesh(drum(0.09, 0.15, 0, 2.09, 1.02, "y", 12), new THREE.MeshBasicMaterial({ color: 0xff9a2a })), "beacon"));
  return root;
}

// ---- armed police and the army

/** An armoured truck: a sloped bonnet, a slab-sided body with slit windows and gun ports, a hatch on its roof; black, marked as the police's. */
function buildSwatVan(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  const NAVY = 0x14181f, DARK = 0x0c0e11, TRIM = 0x23282f, WHITE = 0xe9edf0;
  // (the lower hull, the bonnet, the cab and body: its sides leaning in from the waist up)
  k.add(NAVY, prism([[-2.95, 0.62], [-3.0, 1.02], [-2.88, 1.32], [-1.72, 1.5], [-1.72, 0.62]], 1.86));
  k.add(NAVY, bare(between(plan(2.3, 4.7, 0.06, 0.62), 0.6, plan(2.34, 4.74, 0.06, 0.62), 1.42)), bare(between(plan(2.34, 4.74, 0.06, 0.62), 1.42, plan(1.94, 4.2, 0.06, 0.72), 2.5)));
  k.add(TRIM, bare(between(plan(1.94, 4.2, 0.06, 0.72), 2.5, plan(1.86, 4.1, 0.06, 0.72), 2.56)), box(2.36, 0.07, 4.76, 0, 1.42, 0.62));
  k.add(DARK, box(1.9, 0.3, 5.6, 0, 0.5, 0), box(2.2, 0.3, 0.24, 0, 0.72, -3.02), box(1.5, 0.12, 0.3, 0, 1.0, -3.06), box(0.12, 0.62, 0.12, -0.62, 0.98, -3.1), box(0.12, 0.62, 0.12, 0.62, 0.98, -3.1), box(2.2, 0.16, 0.26, 0, 0.62, 3.04));
  for (let i = 0; i < 6; i++) k.add(DARK, box(1.1, 0.03, 0.02, 0, 1.0 + i * 0.06, -2.985 + i * 0.012));
  // the windscreen in two, thick-framed; the slits down its sides, a port under each, the doors and their steps
  for (const s of [-1, 1]) {
    k.add(DARK, screen(-1.72, 1.52, -1.44, 2.3, 0.84).translate(s * 0.45, 0, -0.012));
    k.pane(screen(-1.72, 1.6, -1.46, 2.22, 0.7).translate(s * 0.45, 0, -0.035));
    const lean = (y: number) => 1.17 - ((y - 1.42) / 1.08) * 0.2; // (how far out the side is at a height)
    for (const [z, l] of [[-0.95, 0.72], [0.25, 0.5], [1.15, 0.5], [2.05, 0.5]] as const) {
      const pane = (h: number, len: number, out: number) => new THREE.BoxGeometry(0.02, h, len).rotateZ(s * 0.183).translate(s * (lean(1.92) + out), 1.92, z);
      k.add(DARK, pane(0.46, l + 0.12, 0.004));
      k.pane(pane(0.34, l, 0.012));
      if (z > 0) k.add(TRIM, drum(0.06, 0.03, s * (lean(1.56) + 0.008), 1.56, z, "x", 10));
    }
    k.add(DARK, box(0.014, 1.5, 0.02, s * 1.166, 1.0, -0.42), box(0.014, 0.8, 0.02, s * 1.166, 1.0, -1.5), box(0.3, 0.05, 3.1, s * 1.2, 0.56, -0.1), box(0.03, 0.05, 0.18, s * 1.185, 1.26, -0.62));
    k.add(DARK, box(0.24, 0.05, 0.05, s * 1.16, 1.72, -1.62), box(0.1, 0.36, 0.2, s * 1.3, 1.72, -1.62));
    for (const z of [-1.85, 1.75]) k.rubber(0x0d0e10, bare(new THREE.TorusGeometry(0.6, 0.07, 5, 14, Math.PI).rotateY(Math.PI / 2)).translate(s * (z < 0 ? 0.98 : 1.17), 0.52, z), well(s * (z < 0 ? 0.936 : 1.172), 0.6, 0.52, z));
    k.add(NAVY, box(0.3, 0.06, 1.25, s * 1.02, 1.17, -1.85), box(0.26, 0.42, 0.06, s * 1.02, 0.97, -2.46));
    k.add(WHITE, lettering("POLICE", 0.24, onSide(s * 1.182, 1.18, 0.1)), lettering("SWAT", 0.24, onSide(s * 1.182, 1.18, 2.35)));
  }
  k.add(WHITE, lettering("POLICE", 0.17, onEnd(3.0, 1.6, 1)), lettering("SWAT", 0.2, onEnd(3.0, 1.28, 1)));
  k.add(DARK, box(0.016, 1.7, 0.02, 0, 1.5, 3.0), box(0.06, 0.2, 0.06, 0.12, 1.1, 3.02));
  // the hatch and its ring, a grab rail each side, a spotlight
  k.add(TRIM, drum(0.46, 0.1, 0, 2.6, 0.95, "y", 18), drum(0.36, 0.06, 0, 2.67, 0.95, "y", 18));
  for (const s of [-1, 1]) k.add(DARK, box(0.04, 0.04, 2.6, s * 0.84, 2.68, 1.2), box(0.04, 0.12, 0.04, s * 0.84, 2.62, 0), box(0.04, 0.12, 0.04, s * 0.84, 2.62, 2.4));
  for (const s of [-1, 1]) {
    k.add(DARK, box(0.34, 0.26, 0.04, s * 0.72, 1.12, -2.985));
    painted(k.heads, drum(0.1, 0.05, s * 0.72, 1.12, -3.01, "z", 14), 0xe8ecef);
    painted(k.tails, box(0.12, 0.3, 0.03, s * 1.04, 0.98, 3.0), 0x8a0a0a);
  }
  k.into(root, 0.42);
  wheels(root, 0.52, 0.34, [{ x: 0.98, z: -1.85, steers: true }, { x: 0.98, z: 1.75 }], 0x2b3037);
  blueLights(root, [{ y: 2.56, z: -1.12, half: 0.78, middle: 0x23282f }]);
  return root;
}

/** An army four by four: flat-panelled and open at its sides, a canvas tilt over the back, a spare on its bonnet. */
function buildJeep(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  const DARK = 0x191b18, CANVAS = 0x4a4d36;
  // the tub, the bonnet and flat wings, the grille between them
  camouflaged(k.body, bare(prism([[-0.95, 0.52], [-0.95, 1.12], [2.18, 1.12], [2.18, 0.52]], 1.6)));
  camouflaged(k.body, bare(prism([[-2.12, 0.62], [-2.12, 1.1], [-0.93, 1.16], [-0.93, 0.62]], 1.08)));
  for (const s of [-1, 1]) camouflaged(k.body, bare(prism([[-2.2, 0.78], [-2.2, 0.94], [-0.93, 0.98], [-0.93, 0.62], [-1.0, 0.62], [-1.06, 0.8]], 0.3, s * 0.68)));
  k.add(DARK, box(1.5, 0.16, 4.1, 0, 0.44, 0), box(1.74, 0.15, 0.14, 0, 0.58, -2.27), box(1.66, 0.13, 0.12, 0, 0.56, 2.24), box(0.86, 0.36, 0.03, 0, 0.86, -2.125));
  for (let i = 0; i < 7; i++) k.add(GREEN, box(0.035, 0.34, 0.03, -0.36 + i * 0.12, 0.86, -2.14));
  k.rubber(0x17181a, drum(0.36, 0.2, 0, 1.24, -1.52, "y", 18));
  k.add(GREEN, drum(0.16, 0.22, 0, 1.24, -1.52, "y", 12));
  // the windscreen and its frame; the tilt on its hoops, its back rolled up over the tailboard
  k.add(DARK, box(1.56, 0.06, 0.06, 0, 1.17, -0.9), box(1.56, 0.06, 0.06, 0, 1.74, -0.78), box(0.05, 0.56, 0.06, 0, 1.46, -0.84));
  for (const s of [-1, 1]) k.add(DARK, box(0.06, 0.6, 0.06, s * 0.76, 1.46, -0.84));
  k.pane(screen(-0.9, 1.2, -0.79, 1.71, 1.46));
  k.rubber(CANVAS, bare(between(plan(1.6, 1.55, 0.05, 1.4), 1.14, plan(1.52, 1.5, 0.08, 1.4), 1.84)), bare(between(plan(1.52, 2.85, 0.08, 0.72), 1.8, plan(1.3, 2.75, 0.14, 0.72), 1.93)));
  k.add(DARK, box(1.2, 0.52, 0.012, 0, 1.48, 2.185));
  for (const s of [-1, 1]) {
    k.add(DARK, box(0.012, 0.36, 0.7, s * 0.802, 1.62, 1.35), box(0.05, 0.05, 0.05, s * 0.78, 1.78, -0.76));
    k.add(DARK, box(0.014, 0.5, 0.016, s * 0.803, 0.86, 0.62), box(0.05, 0.2, 0.13, s * 0.98, 1.36, -0.95), box(0.2, 0.03, 0.03, s * 0.88, 1.28, -0.93));
    k.add(DARK, box(0.44, 0.1, 0.42, s * 0.38, 0.98, 0.12), box(0.44, 0.46, 0.09, s * 0.38, 1.24, 0.36));
    for (const z of [-1.42, 1.38]) k.rubber(0x121311, well(s * (z < 0 ? 0.836 : 0.804), 0.45, 0.4, z));
    k.add(0xd9d6c4, lettering("ARMY", 0.13, onSide(s * 0.806, 0.95, -0.22)));
    painted(k.heads, drum(0.09, 0.04, s * 0.68, 0.86, -2.21, "z", 14), 0xe8ecef);
    painted(k.tails, box(0.09, 0.14, 0.03, s * 0.72, 0.9, 2.19), 0x8a0a0a);
  }
  k.add(DARK, new THREE.TorusGeometry(0.19, 0.018, 6, 16).rotateX(-0.6).translate(0.38, 1.24, -0.42));
  k.add(0x3d4229, box(0.17, 0.44, 0.32, -0.68, 0.9, 2.3), box(0.17, 0.44, 0.32, -0.47, 0.9, 2.3)); // (jerrycans)
  k.into(root, 0.85);
  wheels(root, 0.4, 0.22, [{ x: 0.76, z: -1.42, steers: true }, { x: 0.76, z: 1.38 }], GREEN);
  return root;
}

/** An armoured personnel carrier on eight wheels: a boat-shaped hull, a ramp at its back, a machine gun on its roof. */
function buildCarrier(): THREE.Group {
  const root = new THREE.Group(), k = new Kit();
  // the belly, the hull out to its widest over the wheels, the sides leaning in to the roof; the nose a long slope
  camouflaged(k.body, bare(prism([[-3.3, 0.55], [-3.9, 1.12], [-3.72, 1.28], [3.72, 1.28], [3.8, 0.8], [3.5, 0.52]], 1.98)));
  const low: [number, number][] = [[-1.45, -3.62], [1.45, -3.62], [1.45, 3.74], [-1.45, 3.74]], high: [number, number][] = [[-1.12, -2.0], [1.12, -2.0], [1.12, 3.6], [-1.12, 3.6]];
  camouflaged(k.body, bare(between(low, 1.24, high, 2.3)));
  camouflaged(k.body, bare(between([[-1.45, -3.62], [1.45, -3.62], [1.45, 3.74], [-1.45, 3.74]], 1.06, low, 1.24)));
  k.add(SHADOW, box(1.9, 0.3, 6.6, 0, 0.6, 0));
  // the driver's hatch and periscopes, the commander's, the engine's louvres, the trim vane on the nose
  k.add(BLACK, drum(0.34, 0.08, 0.55, 2.33, -1.55, "y", 16), drum(0.42, 0.1, -0.45, 2.34, 0.7, "y", 16), box(1.0, 0.04, 1.1, -0.45, 2.31, -1.1));
  for (let i = 0; i < 7; i++) k.add(SHADOW, box(0.94, 0.03, 0.06, -0.45, 2.34, -1.52 + i * 0.14));
  for (let i = -1; i <= 1; i++) k.pane(box(0.16, 0.09, 0.05, 0.55 + i * 0.22, 2.38, -1.95 + Math.abs(i) * 0.05));
  k.add(GREEN, box(1.7, 0.05, 0.62, 0, 0, 0).rotateX(0.58).translate(0, 1.72, -2.86));
  for (const s of [-1, 1]) {
    // stowage along its sides, a step, smoke dischargers, a towing eye; the wheels' wells
    k.add(GREEN, box(0.3, 0.36, 1.3, s * 1.32, 1.72, 1.9), box(0.26, 0.3, 0.9, s * 1.33, 1.66, 0.45));
    k.add(SHADOW, box(0.31, 0.02, 1.32, s * 1.325, 1.78, 1.9), box(0.05, 0.05, 6.6, s * 1.45, 1.15, 0));
    for (let i = 0; i < 4; i++) k.add(BLACK, drum(0.045, 0.2, 0, 0, 0, "z", 8).rotateX(-0.5).translate(s * (0.8 + i * 0.1), 2.38, -1.9));
    k.add(STEEL, new THREE.TorusGeometry(0.09, 0.025, 6, 12).translate(s * 0.7, 0.98, -3.8));
    for (const z of [-2.55, -1.05, 1.0, 2.5]) k.rubber(0x10120f, well(s * 1.456, 0.62, 0.78, z));
    painted(k.heads, drum(0.09, 0.05, s * 0.98, 1.4, -3.52, "z", 12), 0xe8ecef);
    k.add(BLACK, box(0.3, 0.05, 0.06, s * 0.98, 1.54, -3.5));
    painted(k.tails, box(0.14, 0.09, 0.03, s * 1.2, 1.36, 3.75), 0x8a0a0a);
    k.add(0xd9d6c4, lettering("ARMY", 0.2, (a, b) => V(s * (1.34 - b * 0.31), 1.62 + b * 0.95, -0.9 - s * a)));
  }
  k.add(SHADOW, box(1.64, 0.02, 0.02, 0, 2.1, 3.68), box(0.02, 0.9, 0.02, -0.82, 1.65, 3.72), box(0.02, 0.9, 0.02, 0.82, 1.65, 3.72)); // (the ramp's edge)
  k.add(BLACK, box(0.5, 0.4, 0.2, 0, 1.6, 3.76));
  // the gun on its ring, a shield before it, its ammunition beside it
  k.add(GREEN, drum(0.3, 0.16, -0.45, 2.46, 0.7, "y", 14), box(0.7, 0.4, 0.04, -0.45, 2.78, 0.36), box(0.2, 0.18, 0.3, -0.18, 2.7, 0.72));
  k.add(BLACK, box(0.14, 0.16, 0.62, -0.45, 2.74, 0.66), drum(0.028, 1.1, -0.45, 2.77, -0.18, "z", 8), drum(0.045, 0.14, -0.45, 2.77, -0.7, "z", 8));
  k.into(root, 0.88);
  wheels(root, 0.56, 0.36, [{ x: 1.24, z: -2.55, steers: true }, { x: 1.24, z: -1.05, steers: true }, { x: 1.24, z: 1.0 }, { x: 1.24, z: 2.5 }], GREEN);
  return root;
}

/** The model of each vehicle here. */
export const OWN_BODIES: Partial<Record<CarKind, () => THREE.Group>> = { tank: buildTank, fireengine: buildFireEngine, ambulance: buildAmbulance, tug: buildTug, swat: buildSwatVan, jeep: buildJeep, apc: buildCarrier };
