import * as THREE from "three";
import { MOST, type Press, type V3, depthOf, farthest, press } from "./crumple";

/**
 * How battered a vehicle looks: its bodywork pressed in where it's been hit (crumple.ts), and what's come off it or broken
 * on it. It's done to the vehicle's own model, whichever that is (your car's many meshes, or the one-piece ones other
 * people drive, plainVehicle.ts); each mesh keeps the shape it was made in until it's first hit, and has it back when mended.
 */
export type Part =
  | "bumper:front" | "bumper:rear" | "door:left" | "door:right" | "mirror:left" | "mirror:right"
  | "glass:front" | "glass:rear" | "glass:left" | "glass:right" | "lamps:front" | "lamps:rear";
/** One thing that's happened to it: enough of them, in order, make any other of its kind look the same. */
export type Mark = { press: Press } | { off: Part } | { flat: number };

/** Which corner a wheel's at: the bit it has in `flats`. Left front, right front, left rear, right rear. */
export const WHEELS = [1, 2, 4, 8] as const;

/** Whether the bit of bodywork named `of`, its middle at (x, y, z) and facing `n`, is some of a part. In a hatchback's own
 * metres (carShape.ts): the front doors run from the windscreen's foot to the B pillar, over the sills. */
const DOOR = { from: -0.8, to: 0.41, sill: 0.345, waist: 1.0 };
const doorway = (z: number) => z > DOOR.from && z < DOOR.to;
const PARTS: Record<Part, (of: string, x: number, y: number, z: number, nx: number, nz: number) => boolean> = {
  "bumper:front": (of, _x, y, z) => of === "bumper:front" || (z < -1.6 && (of === "plates" || (of === "bodyTrim" && y > 0.3))),
  "bumper:rear": (of, _x, y, z) => of === "bumper:rear" || (z > 1.6 && (of === "plates" || (of === "bodyTrim" && y > 0.34))),
  "door:left": (of, x, y, z, nx) => x < 0 && door(of, -x, y, z, nx),
  "door:right": (of, x, y, z, nx) => x > 0 && door(of, x, y, z, nx),
  "mirror:left": (of, x) => of === "mirrors" && x < 0,
  "mirror:right": (of, x) => of === "mirrors" && x > 0,
  "glass:front": (of, _x, _y, z, nx, nz) => of === "glass" && z < 0 && nz < 0 && Math.abs(nx) < 0.6,
  "glass:rear": (of, _x, _y, z, nx, nz) => of === "glass" && z > 1 && nz > 0 && Math.abs(nx) < 0.6,
  "glass:left": (of, x, _y, _z, nx) => of === "glass" && x < 0 && Math.abs(nx) >= 0.6,
  "glass:right": (of, x, _y, _z, nx) => of === "glass" && x > 0 && Math.abs(nx) >= 0.6,
  "lamps:front": (of) => of === "headlamps",
  "lamps:rear": (of) => of === "taillamps",
};
function door(of: string, x: number, y: number, z: number, nx: number): boolean {
  if (!doorway(z)) return false;
  if (of === "glass") return Math.abs(nx) >= 0.6;
  if (of === "mirrors") return true;
  if (of === "bodyTrim") return x > 0.75 && y > 0.7;
  if (of === "cabin") return x > 0.55 && y > DOOR.sill;
  if (of === "body" || of.startsWith("vehicle:")) return x > 0.66 && y > DOOR.sill && y < DOOR.waist;
  return false;
}
const WHITE = new THREE.Color(0xffffff);
const SOCKET = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.8 });
/** What's glass or a lamp breaks up; the rest comes off whole. */
const BREAKS = (p: Part) => p.startsWith("glass") || p.startsWith("lamps");

/** The parts that a bit of bodywork by that name may be some of (PARTS says which of its triangles are). */
const DOORS: Part[] = ["door:left", "door:right"], BUMPERS: Part[] = ["bumper:front", "bumper:rear"];
const MAY: Record<string, Part[]> = {
  "bumper:front": ["bumper:front"], "bumper:rear": ["bumper:rear"], plates: BUMPERS, bodyTrim: [...BUMPERS, ...DOORS], mirrors: ["mirror:left", "mirror:right", ...DOORS],
  glass: ["glass:front", "glass:rear", "glass:left", "glass:right", ...DOORS], headlamps: ["lamps:front"], taillamps: ["lamps:rear"], cabin: DOORS, body: DOORS,
};
const BLOCK = 32; // points
/**
 * A shape gone over once, for every vehicle that shares it: which of its triangles are each part (places in its index), and
 * the box round every BLOCK of its points. Going over all of it for each part and each dent stopped the game for a third of a
 * second in a crash.
 */
type Known = { out: number[]; parts: Partial<Record<Part, number[]>>; boxes: Float32Array };
const known = new WeakMap<object, Known>();
function knowing(g: THREE.BufferGeometry, runs: Run[], out: THREE.Matrix4): Known {
  // (the same in any paint: they share what their runs are)
  const key = (g.userData.runs as object | undefined) ?? g, e = out.elements, had = known.get(key);
  if (had && had.out.every((v, i) => v === e[i])) return had;
  const p = g.getAttribute("position").array, idx = g.getIndex()?.array, parts: Known["parts"] = {};
  for (const run of runs) {
    const may = MAY[run.name] ?? (run.name.startsWith("vehicle:") ? DOORS : undefined);
    if (!may || !idx) continue;
    const doors = may === DOORS, pane = run.name === "glass";
    for (let k = run.from; k < run.to; k += 3) {
      const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
      const mx = (p[a] + p[b] + p[c]) / 3, my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, mz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
      const z = e[2] * mx + e[6] * my + e[10] * mz + e[14];
      if (doors && !doorway(z)) continue;
      const x = e[0] * mx + e[4] * my + e[8] * mz + e[12], y = e[1] * mx + e[5] * my + e[9] * mz + e[13];
      let nx = 0, nz = 0;
      if (pane) {
        // (only a window's told by the way it faces)
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const Ux = e[0] * ux + e[4] * uy + e[8] * uz, Uy = e[1] * ux + e[5] * uy + e[9] * uz, Uz = e[2] * ux + e[6] * uy + e[10] * uz;
        const Vx = e[0] * vx + e[4] * vy + e[8] * vz, Vy = e[1] * vx + e[5] * vy + e[9] * vz, Vz = e[2] * vx + e[6] * vy + e[10] * vz;
        const cx = Uy * Vz - Uz * Vy, cy = Uz * Vx - Ux * Vz, cz = Ux * Vy - Uy * Vx, l = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
        (nx = cx / l), (nz = cz / l);
      }
      for (const part of may) if (PARTS[part](run.name, x, y, z, nx, nz)) (parts[part] ??= []).push(k);
    }
  }
  const n = p.length / 3, boxes = new Float32Array(Math.ceil(n / BLOCK) * 6);
  for (let b = 0, k = 0; k < p.length; b += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const end = Math.min(p.length, k + BLOCK * 3); k < end; k += 3) {
      const x = p[k], y = p[k + 1], z = p[k + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    (boxes[b] = x0), (boxes[b + 1] = y0), (boxes[b + 2] = z0), (boxes[b + 3] = x1), (boxes[b + 4] = y1), (boxes[b + 5] = z1);
  }
  const k: Known = { out: [...e], parts, boxes };
  known.set(key, k);
  return k;
}

type Skin = {
  mesh: THREE.Mesh;
  /** Its shape gone over (as it was made), and how far any of it's been pushed from there. */
  known: Known; moved: number;
  /** The mesh's own frame to the shell's, and back. */
  out: THREE.Matrix4; back: THREE.Matrix4;
  /** What each run of its triangles is. */
  runs: Run[];
  /** The shape it was made in, once it has one of its own; and what it was made of, if that's been changed. */
  made?: THREE.BufferGeometry;
  of?: THREE.Mesh["material"];
};
/** Some of a vehicle made in one piece (plainVehicle.ts), and what it was: its triangles, as places in the index, and its points. */
export type Run = { name: string; from: number; to: number; first: number; last: number };

/** What a mesh is: its own name, or what it's part of. */
export const nameOf = (o: THREE.Object3D, shell: THREE.Object3D): string => {
  for (let p: THREE.Object3D | null = o; p && p !== shell; p = p.parent) if (p.name) return p.name;
  return "";
};
const WHEEL = /^(tyre|rim|wheel)/;

/** Told of what's come off (its shape, in the vehicle's own metres, coloured) and what's broken, and where on it. */
export type Shedding = { shed?(piece: THREE.BufferGeometry, part: Part, at: V3): void; smash?(part: Part, at: V3): void };

export type Battered = ReturnType<typeof createBattered>;

/**
 * `shell`: what holds the vehicle's bodywork, scaled for its kind. `family`: it's built on the hatchback's body, so its
 * doors, bumpers and glass are where the hatchback's are, and can come off. `slowly`: what a crash does to it is known at
 * once but shown bit by bit, as whoever has it asks (work): all in one frame, it stopped the game.
 */
export function createBattered(shell: THREE.Object3D, family: () => boolean, on: Shedding = {}, slowly = false) {
  const marks: Mark[] = [];
  const gone = new Set<Part>();
  let flats = 0, front = 0, rear = 0;
  const sides = { left: 0, right: 0 };
  const skins = new Map<THREE.Mesh, Skin>();
  const N = new THREE.Matrix3(), V = new THREE.Vector3(), W = new THREE.Vector3();

  const waiting: (() => void)[] = [];
  const caughtUp = () => {
    while (waiting.length) waiting.shift()!();
  };
  const soon = (job: () => void) => (slowly ? void waiting.push(job) : job());

  /** Its bodywork as it's shown now (not its wheels, its flames, nor whoever's in it). */
  const each = (visit: (s: Skin) => void) => {
    const stack: THREE.Object3D[] = [...shell.children];
    while (stack.length) {
      const o = stack.pop()!;
      if (!o.visible || o.name === "nitro" || o.userData.rider || WHEEL.test(o.name)) continue;
      stack.push(...o.children);
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) continue;
      let s = skins.get(mesh);
      if (!s) {
        const g = mesh.geometry, out = new THREE.Matrix4();
        for (let p: THREE.Object3D = mesh; p !== shell; p = p.parent!) (p.updateMatrix(), out.premultiply(p.matrix));
        const runs = (g.userData.runs as Run[] | undefined) ?? [{ name: nameOf(mesh, shell), from: 0, to: g.getIndex()?.count ?? 0, first: 0, last: g.getAttribute("position").count }];
        s = { mesh, out, back: out.clone().invert(), runs, known: knowing(g, runs, out), moved: 0 };
        skins.set(mesh, s);
      }
      visit(s);
    }
  };
  /** A mesh's shape made its own, to be changed (it's shared with every other of its kind). */
  const own = (s: Skin): THREE.BufferGeometry => {
    if (s.made) return s.mesh.geometry;
    s.made = s.mesh.geometry;
    const g = s.made.clone();
    if (!g.getIndex()) g.setIndex([...Array(g.getAttribute("position").count).keys()]);
    g.userData = {};
    s.mesh.geometry = g;
    // (the native games are sent it again: moversFrame)
    s.mesh.userData.drape = () => s.mesh.userData.reshaped === true && !(s.mesh.userData.reshaped = false);
    return g;
  };
  const changed = (s: Skin) => {
    const g = s.mesh.geometry;
    g.getAttribute("position").needsUpdate = g.getAttribute("normal").needsUpdate = true;
    s.mesh.userData.reshaped = true;
  };

  const dent = (p: Press) => {
    each((s) => {
      const at = V.set(p.at.x, p.at.y, p.at.z).applyMatrix4(s.back), into = W.set(p.into.x, p.into.y, p.into.z).applyMatrix3(N.setFromMatrix4(s.back)).normalize();
      const g0 = s.mesh.geometry;
      // (nowhere near it: left alone)
      if (!g0.boundingSphere) g0.computeBoundingSphere();
      const b = g0.boundingSphere!;
      if (b.center.distanceTo(at) > b.radius + p.reach + p.depth * 3) return;
      const g = own(s), rest = s.made!.getAttribute("position").array;
      const points = g.getAttribute("position").array as Float32Array, normals = g.getAttribute("normal").array as Float32Array;
      const q: Press = { at: { x: at.x, y: at.y, z: at.z }, into: { x: into.x, y: into.y, z: into.z }, depth: p.depth, reach: p.reach };
      let any = false;
      const boxes = s.known.boxes, far = farthest(p) + s.moved, far2 = far * far;
      for (const r of s.runs) {
        if (WHEEL.test(r.name)) continue;
        for (let from = r.first; from < r.last; ) {
          const block = Math.floor(from / BLOCK), to = Math.min(r.last, (block + 1) * BLOCK), b = block * 6;
          const dx = Math.max(boxes[b] - at.x, 0, at.x - boxes[b + 3]), dy = Math.max(boxes[b + 1] - at.y, 0, at.y - boxes[b + 4]), dz = Math.max(boxes[b + 2] - at.z, 0, at.z - boxes[b + 5]);
          if (dx * dx + dy * dy + dz * dz <= far2) any = press(points, normals, rest, q, from, to) || any;
          from = to;
        }
      }
      if (!any) return;
      s.moved = Math.min(MOST, s.moved + p.depth * 1.3);
      changed(s);
    });
  };

  /** What of it is `part`, taken off it: its shape, in the vehicle's own metres, or undefined if it has none (or it's gone already). */
  const cut = (part: Part): { piece: THREE.BufferGeometry; at: V3 } | undefined => {
    const at: number[] = [], nor: number[] = [], rgb: number[] = [], lamps = part.startsWith("lamps");
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const { x: sx, y: sy, z: sz } = shell.scale;
    each((s) => {
      const picked = s.known.parts[part];
      if (!picked) return;
      const g = own(s), index = g.getIndex()!, idx = index.array, pos = g.getAttribute("position").array, n = g.getAttribute("normal").array, colours = g.getAttribute("color") as THREE.BufferAttribute | undefined;
      const m = (Array.isArray(s.mesh.material) ? s.mesh.material[0] : s.mesh.material) as THREE.MeshStandardMaterial;
      const e = s.out.elements, w = N.getNormalMatrix(s.out).elements, own3 = m.vertexColors ? colours : undefined, { r, g: green, b } = m.color ?? WHITE;
      for (const k of picked) {
        if (!lamps && idx[k] === idx[k + 1]) continue; // (gone with something else)
        for (let i = 0; i < 3; i++) {
          const v = idx[k + i], a = v * 3, px = pos[a], py = pos[a + 1], pz = pos[a + 2];
          const x = (e[0] * px + e[4] * py + e[8] * pz + e[12]) * sx, y = (e[1] * px + e[5] * py + e[9] * pz + e[13]) * sy, z = (e[2] * px + e[6] * py + e[10] * pz + e[14]) * sz;
          at.push(x, y, z);
          (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (z0 = Math.min(z0, z)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y)), (z1 = Math.max(z1, z));
          if (lamps) {
            // (broken where they are: dark sockets, not bare paint)
            own3?.setXYZ(v, 0.012, 0.013, 0.015);
            continue;
          }
          const qx = n[a], qy = n[a + 1], qz = n[a + 2];
          const nx = w[0] * qx + w[3] * qy + w[6] * qz, ny = w[1] * qx + w[4] * qy + w[7] * qz, nz = w[2] * qx + w[5] * qy + w[8] * qz, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
          nor.push(nx / l, ny / l, nz / l);
          if (own3) rgb.push(r * own3.getX(v), green * own3.getY(v), b * own3.getZ(v));
          else rgb.push(r, green, b);
        }
        if (!lamps) idx[k + 1] = idx[k + 2] = idx[k];
      }
      if (lamps) {
        if (own3) own3.needsUpdate = true;
        else (s.of ??= s.mesh.material), (s.mesh.material = SOCKET);
      } else {
        index.needsUpdate = true;
        g.userData.triangles = undefined; // (what the native games were sent of it: portShape)
      }
      changed(s);
    });
    if (!at.length) return undefined;
    const piece = new THREE.BufferGeometry();
    piece.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    if (nor.length) piece.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)).setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3));
    piece.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    return { piece, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 } };
  };
  const off = (part: Part, quietly = false, later = false): boolean => {
    if (gone.has(part) || !family()) return false;
    gone.add(part);
    marks.push({ off: part });
    if (part.startsWith("door")) gone.add(part === "door:left" ? "mirror:left" : "mirror:right"); // (it's on the door)
    const take = () => {
      const c = cut(part);
      if (c && !quietly) BREAKS(part) ? on.smash?.(part, c.at) : on.shed?.(c.piece, part, c.at);
      return !!c;
    };
    if (later) return soon(take), true;
    caughtUp();
    return take();
  };
  const pressed = (p: Press, later = false) => {
    marks.push({ press: p });
    if (later) return soon(() => dent(p));
    caughtUp();
    dent(p);
  };

  const knockOff = off;
  const self = {
    /** Which tyres are flat (WHEELS). */
    get flats() {
      return flats;
    },
    has: (part: Part) => !gone.has(part),
    /** Whether the window at `at`, facing `n`, is out, or the door it was in is off. */
    open: (at: V3, n: V3): boolean => {
      for (const p of gone) if (PARTS[p]("glass", at.x, at.y, at.z, n.x, n.z)) return true;
      return false;
    },
    /** What's happened to it, in order (kept, for another to be shown the same). */
    marks: (): readonly Mark[] => marks,
    get battered() {
      return marks.length > 0;
    },
    /**
     * Hit at `at`, going `into` it (a unit vector), as hard as running into a wall at `speed` m/s, over `reach` metres; all in
     * its own frame and life-size. It's dented there, and what can't take it comes off or breaks.
     */
    hit(at: V3, into: V3, speed: number, reach: number) {
      const depth = depthOf(speed);
      if (!depth) return;
      const s = shell.scale, a = { x: at.x / s.x, y: at.y / s.y, z: at.z / s.z };
      const off = (part: Part) => knockOff(part, false, true);
      pressed({ at: a, into, depth, reach }, true);
      if (into.z > 0.6) {
        front += depth;
        if (front > 0.11) off("lamps:front");
        if (front > 0.21) off("bumper:front");
        if (front > 0.42) off("glass:front");
      } else if (into.z < -0.6) {
        rear += depth;
        if (rear > 0.11) off("lamps:rear");
        if (rear > 0.21) off("bumper:rear");
        if (rear > 0.37) off("glass:rear");
      }
      if (Math.abs(into.x) > 0.6) {
        const side = into.x > 0 ? "left" : "right";
        sides[side] += depth;
        if (sides[side] > 0.075 && a.z < 0.6) off(`mirror:${side}`);
        if (sides[side] > 0.16) off(`glass:${side}`);
        if (sides[side] > 0.3 && a.z < 1.2) off(`door:${side}`);
      }
      // a corner hit hard enough takes the tyre there with it
      if (depth > 0.3 && Math.abs(a.x) > 0.5 && Math.abs(a.z) > 0.7) this.burst((a.x > 0 ? 1 : 0) + (a.z > 0 ? 2 : 0));
    },
    /** A bullet at `at`, going `dir` (its own frame, life-size): a tyre let down, a pane or a lamp broken, or a small dent. What it met. */
    shot(at: V3, dir: V3): "tyre" | "glass" | "body" {
      const s = shell.scale, a = { x: at.x / s.x, y: at.y / s.y, z: at.z / s.z };
      const wheel = (this.wheels?.() ?? []).findIndex((w) => Math.hypot(w.y - at.y, w.z - at.z) < w.r + 0.03 && Math.abs(w.x - at.x) < 0.45);
      if (wheel >= 0) return this.burst(wheel), "tyre";
      if (family()) {
        if (a.y > 0.98 && a.y < 1.42) {
          const part: Part | undefined = Math.abs(dir.x) > Math.abs(dir.z) ? (a.x < 0 ? "glass:left" : "glass:right") : a.z < 0 ? "glass:front" : "glass:rear";
          if (off(part)) return "glass";
        }
        if (a.y > 0.6 && a.y < 0.85 && Math.abs(a.x) > 0.35 && Math.abs(a.z) > 1.6 && off(a.z < 0 ? "lamps:front" : "lamps:rear")) return "glass";
      }
      if (marks.length < 200) pressed({ at: a, into: dir, depth: 0.022, reach: 0.13 });
      return "body";
    },
    /** Where its wheels are and how big, if they can be shot out: left front, right front, left rear, right rear (set by whoever has the vehicle). */
    wheels: undefined as undefined | (() => { x: number; y: number; z: number; r: number }[]),
    /** A tyre let down: the `k`th of WHEELS. Whether it was up. */
    burst(k: number): boolean {
      if (!(k >= 0 && k < 4) || flats & WHEELS[k]) return false;
      flats |= WHEELS[k];
      marks.push({ flat: k });
      return true;
    },
    off: (part: Part) => off(part, false, true),
    /** Once all that's been shown. */
    then: soon,
    /** The next bit of it shown: whether there's more. */
    work(): boolean {
      waiting.shift()?.();
      return waiting.length > 0;
    },
    /** Its shape gone over, ready for its first knock (while there's time: as the game loads, or you get in). */
    know() {
      each(() => {});
      if (!marks.length) skins.clear();
    },
    /** As another of its kind that's had `done` happen to it. */
    wear(done: readonly Mark[]) {
      for (const m of done) {
        if ("press" in m) pressed(m.press);
        else if ("off" in m) off(m.off, true);
        else this.burst(m.flat);
      }
    },
    /** As new. */
    mend() {
      waiting.length = 0;
      if (!marks.length) return;
      for (const s of skins.values()) {
        if (!s.made) continue;
        const worn = s.mesh.geometry;
        s.mesh.geometry = s.made;
        s.made = undefined;
        if (s.of) s.mesh.material = s.of;
        s.of = undefined;
        s.mesh.userData.reshaped = true;
        worn.dispose();
      }
      skins.clear();
      marks.length = 0;
      gone.clear();
      flats = front = rear = sides.left = sides.right = 0;
    },
  };
  return self;
}
