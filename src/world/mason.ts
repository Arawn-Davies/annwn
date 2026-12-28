/**
 * Building a landmark in stone: walls with openings cut in them (pointed, square or round, set back in the wall's
 * thickness, with their mullions and mouldings), roofs, blocks and mouldings, all into a few meshes however many pieces
 * there are. In metres, x and z along the ground and y up from it.
 */
import * as THREE from "three";
import { skinScans } from "./dress";
import { type SkinName, addSkins, skinIndex } from "./skins";

export type P3 = readonly [number, number, number];
export type P2 = readonly [number, number];
/** What something's made of: which mesh it goes in, its colour, and for stone its scan (skins.ts). */
export type Paint = { sheet: "stone" | "plain" | "glass"; tint: number; skin?: SkinName };
/** An opening in a wall: how far along it its middle is, its width, its sill, where its arch springs from and how far it
 * rises (0: square-headed). `lights`: how many it's divided into. `door`: boarded, not glazed; `louvres`: a belfry's. */
export type Opening = { at: number; width: number; sill: number; spring: number; rise?: number; lights?: number; door?: boolean; louvres?: boolean; plain?: boolean };
/** A solid part of a landmark (landmarks.ts landmarkBlocks). */
export type Block = { points: number[]; bottom: number; top: number; height?: (x: number, z: number) => number };

const GLASS: Paint = { sheet: "glass", tint: 0x27303a };
const LEAD: Paint = { sheet: "plain", tint: 0x4b4d50 };
const OAK: Paint = { sheet: "plain", tint: 0x4a3626 };
const LOUVRE: Paint = { sheet: "plain", tint: 0x3a3631 };
const ARC = 6; // the pieces each side of an arch is drawn in

export class Mason {
  private sheets = new Map<string, { position: number[]; normal: number[]; colour: number[]; skin: number[] }>();
  readonly blocks: Block[] = [];
  /** `trim`: what mouldings, mullions and hoods are cut from. */
  constructor(private trim: Paint) {}

  /** A flat piece with these corners in order (a convex one), its face toward `out`. */
  face(points: readonly P3[], paint: Paint, out: P3): void {
    for (let k = 1; k + 1 < points.length; k++) this.triangle(points[0], points[k], points[k + 1], paint, out);
  }
  private triangle(a: P3, b: P3, c: P3, paint: Paint, out: P3): void {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const size = Math.hypot(nx, ny, nz);
    if (size < 1e-7) return;
    const away = nx * out[0] + ny * out[1] + nz * out[2] < 0;
    (nx /= away ? -size : size), (ny /= away ? -size : size), (nz /= away ? -size : size);
    let s = this.sheets.get(paint.sheet);
    if (!s) this.sheets.set(paint.sheet, (s = { position: [], normal: [], colour: [], skin: [] }));
    const tint = colourOf(paint.tint), skin = paint.skin ? skinIndex(paint.skin) : 0;
    for (const p of away ? [a, c, b] : [a, b, c]) {
      s.position.push(...p);
      s.normal.push(nx, ny, nz);
      s.colour.push(tint.r, tint.g, tint.b);
      s.skin.push(skin, p[1]);
    }
  }

  /** A block between two corners; its underside only where it's off the ground. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint): void {
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], paint, [-1, 0, 0]);
    this.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], paint, [1, 0, 0]);
    this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], paint, [0, 0, -1]);
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], paint, [0, 0, 1]);
    this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], paint, [0, 1, 0]);
    if (y0 > 0) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], paint, [0, -1, 0]);
  }

  /**
   * A wall from `a` to `b` as you face it from outside (`a` on your left), from `foot` up to `top`: one height, or the
   * line of its top as [how far along, how high] from left to right (a gable's three points). `plinth` thick mouldings
   * aren't its own: see course().
   */
  wall(a: P2, b: P2, foot: number, top: number | P2[], paint: Paint, openings: Opening[] = [], depth = 0.4): void {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]), rx = (b[0] - a[0]) / long, rz = (b[1] - a[1]) / long;
    const out: P3 = [-rz, 0, rx];
    /** The place `s` along the wall, `y` up, `d` out from its face. */
    const on = (s: number, y: number, d = 0): P3 => [a[0] + rx * s + out[0] * d, y, a[1] + rz * s + out[2] * d];
    const line = typeof top === "number" ? [[0, top], [long, top]] as P2[] : top;
    const outline = [[0, foot], [long, foot], ...[...line].reverse()].map(([s, y]) => new THREE.Vector2(s, y));
    const holes = openings.map((o) => openingLine(o));
    const cut = holes.map((h) => h.map(([s, y]) => new THREE.Vector2(s, y)));
    const all = [...outline, ...cut.flat()];
    for (const t of THREE.ShapeUtils.triangulateShape(outline, cut)) this.triangle(on(all[t[0]].x, all[t[0]].y), on(all[t[1]].x, all[t[1]].y), on(all[t[2]].x, all[t[2]].y), paint, out);
    openings.forEach((o, k) => this.opening(o, holes[k], on, out, depth));
  }
  private opening(o: Opening, line: P2[], on: (s: number, y: number, d?: number) => P3, out: P3, depth: number): void {
    const mid: P2 = [o.at, (o.sill + o.spring + (o.rise ?? 0)) / 2], n = line.length;
    // the sides of the hole, back to the glass
    for (let i = 0; i < n; i++) {
      const p = line[i], q = line[(i + 1) % n], c = on(mid[0], mid[1], -depth / 2), m = on((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, -depth / 2);
      this.face([on(...p), on(...q), on(q[0], q[1], -depth), on(p[0], p[1], -depth)], this.trim, [c[0] - m[0], c[1] - m[1], c[2] - m[2]]);
    }
    const back = o.door ? OAK : o.louvres ? LOUVRE : GLASS;
    for (let i = 1; i + 1 < n; i++) this.triangle(on(line[0][0], line[0][1], -depth), on(line[i][0], line[i][1], -depth), on(line[i + 1][0], line[i + 1][1], -depth), back, out);
    const bar = Math.min(0.14, o.width * 0.09), lights = o.lights ?? 1, each = o.width / lights, face = -depth * 0.45;
    // its mullions up to where the arch springs, and each light's own little arch
    for (let k = 1; k < lights; k++) this.strip([[o.at - o.width / 2 + each * k, o.sill], [o.at - o.width / 2 + each * k, o.rise ? headOf(o, o.at - o.width / 2 + each * k) : o.spring]], bar, face, -depth, on, out);
    if (o.rise && lights > 1) {
      for (let k = 0; k < lights; k++) this.strip(archLine({ at: o.at - o.width / 2 + each * (k + 0.5), width: each, spring: o.spring - each * 0.35, rise: each * 0.85, sill: 0 }), bar, face, -depth, on, out);
      // and a ring in its head
      const r = Math.min(o.width * 0.17, o.rise * 0.24), y = o.spring + o.rise * 0.46;
      this.strip(Array.from({ length: 13 }, (_, i): P2 => [o.at + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)]), bar, face, -depth, on, out);
    }
    if (o.louvres) for (let y = o.sill + 0.35; y < o.spring + (o.rise ?? 0) * 0.7; y += 0.5) {
      const half = Math.min(o.width / 2, y > o.spring ? (o.width / 2) * (1 - (y - o.spring) / (o.rise || 1)) : Infinity) - 0.02;
      this.face([on(o.at - half, y, -0.08), on(o.at + half, y, -0.08), on(o.at + half, y + 0.3, -depth), on(o.at - half, y + 0.3, -depth)], LEAD, [out[0], 0.7, out[2]]);
    }
    if (o.plain) return;
    // the moulding round its head, and its sill
    if (o.rise) this.strip(archLine({ ...o, width: o.width + 0.34, rise: o.rise + 0.2 }), 0.17, 0.09, 0, on, out);
    else this.strip([[o.at - o.width / 2 - 0.2, o.spring + 0.14], [o.at + o.width / 2 + 0.2, o.spring + 0.14]], 0.16, 0.09, 0, on, out);
    if (o.sill > 0.3) this.strip([[o.at - o.width / 2 - 0.12, o.sill - 0.1], [o.at + o.width / 2 + 0.12, o.sill - 0.1]], 0.2, 0.12, 0, on, out);
  }
  /** A bar `width` wide along a line in a wall, its front `front` out from the wall and its back `back`. */
  private strip(line: P2[], width: number, front: number, back: number, on: (s: number, y: number, d?: number) => P3, out: P3): void {
    const w = width / 2, side = line.map((_, i): P2 => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(-(b[1] - a[1]) / l) * w, ((b[0] - a[0]) / l) * w];
    });
    for (let i = 0; i + 1 < line.length; i++) {
      const [p, q, sp, sq] = [line[i], line[i + 1], side[i], side[i + 1]];
      const l0 = [p[0] + sp[0], p[1] + sp[1]] as const, l1 = [q[0] + sq[0], q[1] + sq[1]] as const, r0 = [p[0] - sp[0], p[1] - sp[1]] as const, r1 = [q[0] - sq[0], q[1] - sq[1]] as const;
      this.face([on(...l0, front), on(...l1, front), on(...r1, front), on(...r0, front)], this.trim, out);
      const o = on(0, 0), toL = on(sp[0], sp[1]), away: P3 = [toL[0] - o[0], toL[1] - o[1], toL[2] - o[2]];
      this.face([on(...l0, front), on(...l1, front), on(...l1, back), on(...l0, back)], this.trim, away);
      this.face([on(...r0, front), on(...r1, front), on(...r1, back), on(...r0, back)], this.trim, [-away[0], -away[1], -away[2]]);
    }
  }

  /** A buttress against a wall at (x, z), out along `dir`: `width` across, `reach` out, sloped back to the wall at its top. */
  buttress(x: number, z: number, dir: P2, width: number, reach: number, foot: number, top: number, paint: Paint): void {
    const [dx, dz] = dir, sx = -dz, sz = dx, w = width / 2, low = top - reach * 1.6;
    const at = (s: number, d: number, y: number): P3 => [x + sx * s + dx * d, y, z + sz * s + dz * d];
    this.face([at(-w, reach, foot), at(w, reach, foot), at(w, reach, low), at(-w, reach, low)], paint, [dx, 0, dz]);
    for (const s of [-1, 1]) this.face([at(s * w, 0, foot), at(s * w, reach, foot), at(s * w, reach, low), at(s * w, 0, top)], paint, [sx * s, 0, sz * s]);
    this.face([at(-w, reach, low), at(w, reach, low), at(w, 0, top), at(-w, 0, top)], this.trim, [dx, 1, dz]);
    const c = [at(-w, 0, 0), at(w, 0, 0), at(w, reach, 0), at(-w, reach, 0)];
    this.blocks.push({ points: c.flatMap((p) => [p[0], p[2]]), bottom: -Infinity, top, height: (px, pz) => top - Math.max(0, Math.min(reach, (px - x) * dx + (pz - z) * dz)) * 1.6 });
  }

  /** Something solid over a rectangle of ground, as high as `height` says (or flat, at `top`). */
  solid(x0: number, z0: number, x1: number, z1: number, top: number, height?: Block["height"], bottom = -Infinity): void {
    this.blocks.push({ points: [x0, z0, x1, z0, x1, z1, x0, z1], bottom, top, ...(height ? { height } : {}) });
  }

  /** Everything built, as one group: a mesh for each kind of surface. */
  group(name: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    for (const [sheet, s] of this.sheets) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(s.colour, 3));
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: sheet === "stone" ? 1 : sheet === "glass" ? 0.25 : 0.7 });
      if (sheet === "stone") {
        geometry.setAttribute("skin", new THREE.Float32BufferAttribute(s.skin, 2));
        material.name = material.userData.worldLook = "wall"; // (its photograph and its scan: materials.ts, skins.ts)
        const size = skinScans();
        if (size) addSkins(material, size);
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `landmark:${name}:${sheet}`; // (a bomb brings down what's called that: devastation.ts wasteKind)
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    g.userData.blocks = this.blocks;
    return g;
  }
}

const colours = new Map<number, THREE.Color>();
const colourOf = (hex: number): THREE.Color => colours.get(hex) ?? (colours.set(hex, new THREE.Color(hex)), colours.get(hex)!);

/** A pointed arch from its left springing over to its right: two arcs that meet at the top (a round one's half as high as it's wide). */
function archLine(o: Opening): P2[] {
  const h = o.width / 2, r = Math.max(o.rise ?? 0, h), c = (r * r - h * h) / (2 * h), radius = h + c, end = Math.atan2(r, c);
  const right = Array.from({ length: ARC + 1 }, (_, i): P2 => [radius * Math.cos((end * i) / ARC) - c, radius * Math.sin((end * i) / ARC)]);
  const squash = (o.rise ?? 0) / r;
  return [...right.map(([x, y]): P2 => [o.at - x, o.spring + y * squash]), ...right.slice(0, -1).reverse().map(([x, y]): P2 => [o.at + x, o.spring + y * squash])];
}
/** The edge of an opening, all the way round. */
function openingLine(o: Opening): P2[] {
  const l = o.at - o.width / 2, r = o.at + o.width / 2;
  return o.rise ? [[r, o.sill], [l, o.sill], ...archLine(o)] : [[r, o.sill], [l, o.sill], [l, o.spring], [r, o.spring]];
}
/** How high the head of an arched opening is at `s` along its wall. */
function headOf(o: Opening, s: number): number {
  const line = archLine(o);
  for (let i = 0; i + 1 < line.length; i++) if (s >= line[i][0] && s <= line[i + 1][0]) return line[i][1] + ((line[i + 1][1] - line[i][1]) * (s - line[i][0])) / (line[i + 1][0] - line[i][0] || 1);
  return o.spring;
}
