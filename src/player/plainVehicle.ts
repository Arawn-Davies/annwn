import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type HitShape, hitShape } from "../combat/hitShape";
import { CAR_KINDS, type CarKind } from "./carKinds";
import { type Run, nameOf } from "./battered";
import { buildCarMesh, setCarKind, setCarPaint } from "./carMesh";

/** What a vehicle someone else drives is drawn from: all of it in one, its glass, and its blue lights, a side at a time. */
type Plain = { body: THREE.BufferGeometry; glass?: THREE.BufferGeometry; blues: THREE.BufferGeometry[]; painted: [first: number, last: number][] };
const made = new Map<CarKind, Plain>();
const repainted = new Map<string, THREE.BufferGeometry>();
let mould: THREE.Group | undefined; // (the one car every kind's taken from)
let paint: THREE.Material | undefined, pane: THREE.Material | undefined, blue: THREE.Material | undefined;

function plain(kind: CarKind): Plain {
  const root = (mould ??= buildCarMesh());
  setCarKind(root, kind);
  setCarPaint(root, CAR_KINDS[kind].paint ?? 0xffffff);
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [], blues: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  const take = (m: THREE.Mesh): THREE.BufferGeometry => {
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    if (!g.getIndex()) g.setIndex([...Array(g.getAttribute("position").count).keys()]);
    const material = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const n = g.getAttribute("position").count, own = material.vertexColors ? g.getAttribute("color") : undefined, rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      c.copy(material.color);
      if (own) (c.r *= own.getX(i)), (c.g *= own.getY(i)), (c.b *= own.getZ(i));
      c.toArray(rgb, i * 3);
    }
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    return g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  };
  // (its own: the mould has the last kind's on it too, hidden)
  root.getObjectByName(`vehicle:${kind}`)?.traverse((o) => {
    if (o.name === "blueLeftLit" || o.name === "blueRightLit") blues.push(take(o as THREE.Mesh));
  });
  const runs: Run[] = [], painted: [number, number][] = [], colour = (root.getObjectByName("body") as THREE.Mesh).material;
  let from = 0, first = 0;
  const panes: THREE.BufferGeometry[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name.endsWith("Lit")) return;
    if ((m.material as THREE.Material).transparent) return void (nameOf(m, root) === "glass" && panes.push(take(m)));
    const g = take(m), to = from + g.getIndex()!.count, last = first + g.getAttribute("position").count;
    parts.push(g);
    runs.push({ name: nameOf(m, root), from, to, first, last });
    if (m.material === colour) painted.push([first, last]);
    (from = to), (first = last);
  });
  const body = mergeGeometries(parts)!;
  // (how big it is, once for all of them: one in its own paint, or knocked about, has it from this)
  body.computeBoundingSphere();
  body.computeBoundingBox();
  body.setIndex(new THREE.BufferAttribute(new Uint32Array(body.getIndex()!.array), 1)); // (as the native games take it: no changing it over as one's sent)
  body.userData.runs = runs; // (what each bit of it is: battered.ts)
  const glass = panes.length ? mergeGeometries(panes)! : undefined;
  glass?.computeBoundingSphere();
  glass?.computeBoundingBox();
  if (glass) glass.userData.runs = [{ name: "glass", from: 0, to: glass.getIndex()!.count, first: 0, last: glass.getAttribute("position").count }] satisfies Run[];
  return { body, glass, blues, painted };
}
/** Its shape in paint `colour`, for the kinds that come in any: each made once. */
function inPaint(kind: CarKind, p: Plain, colour: number): THREE.BufferGeometry {
  const key = `${kind}:${colour}`;
  let g = repainted.get(key);
  if (!g) {
    g = p.body.clone();
    g.userData = { runs: p.body.userData.runs };
    const c = new THREE.Color(colour), rgb = g.getAttribute("color");
    for (const [first, last] of p.painted) for (let k = first; k < last; k++) rgb.setXYZ(k, c.r, c.g, c.b);
    repainted.set(key, g);
  }
  return g;
}

const shapes = new Map<CarKind, HitShape>();
/** What a bullet meets of a `kind`, its windows too; made the first time one's shot at. */
export function vehicleShape(kind: CarKind): HitShape {
  let shape = shapes.get(kind);
  if (!shape) {
    const root = (mould ??= buildCarMesh()), parts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; pane: boolean }[] = [];
    setCarKind(root, kind);
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.name.endsWith("Lit")) parts.push({ geometry: m.geometry, matrix: m.matrixWorld, pane: nameOf(m, root) === "glass" });
    });
    shapes.set(kind, (shape = hitShape(parts)));
  }
  return shape;
}

/** A `kind` for someone else to drive: its shape made once and shared, two or three draws each. `colour`: its paint, if it comes in
 * any. `flash(seconds)`: its blue lights (undefined: off). */
export function plainVehicle(kind: CarKind, colour?: number): { mesh: THREE.Group; flash(seconds: number | undefined): void } {
  let p = made.get(kind);
  if (!p) made.set(kind, (p = plain(kind)));
  paint ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  blue ??= new THREE.MeshBasicMaterial({ color: 0x5aa2ff });
  const mesh = new THREE.Group(), body = new THREE.Mesh(colour === undefined || CAR_KINDS[kind].paint !== undefined || CAR_KINDS[kind].own ? p.body : inPaint(kind, p, colour), paint);
  body.castShadow = true;
  mesh.add(body);
  if (p.glass) {
    pane ??= new THREE.MeshStandardMaterial({ color: 0x182028, roughness: 0.12, metalness: 0.3, transparent: true, opacity: 0.62 });
    const glass = new THREE.Mesh(p.glass, pane);
    glass.renderOrder = 1;
    mesh.add(glass);
  }
  const lamps = p.blues.map((g) => {
    const m = new THREE.Mesh(g, blue);
    m.visible = false;
    mesh.add(m);
    return m;
  });
  return {
    mesh,
    flash(seconds) {
      const beat = seconds === undefined ? -1 : (seconds * 2.2) % 1;
      lamps.forEach((m, side) => (m.visible = beat >= 0 && Math.floor(beat * 2) === side && (beat * 2) % 1 < 0.75));
    },
  };
}
