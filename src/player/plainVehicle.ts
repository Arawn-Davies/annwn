import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type HitShape, hitShape } from "../combat/hitShape";
import { CAR_KINDS, type CarKind } from "./carKinds";
import { buildCarMesh, setCarKind, setCarPaint } from "./carMesh";

/** What a vehicle someone else drives is drawn from: all of it in one, and its blue lights, a side at a time. */
type Plain = { body: THREE.BufferGeometry; blues: THREE.BufferGeometry[] };
const made = new Map<CarKind, Plain>();
let mould: THREE.Group | undefined; // (the one car every kind's taken from)
let paint: THREE.Material | undefined, blue: THREE.Material | undefined;

function plain(kind: CarKind): Plain {
  const root = (mould ??= buildCarMesh());
  setCarKind(root, kind);
  setCarPaint(root, CAR_KINDS[kind].paint ?? 0xffffff);
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [], blues: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  const take = (m: THREE.Mesh): THREE.BufferGeometry => {
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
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
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.name.endsWith("Lit") && !(m.material as THREE.Material).transparent) parts.push(take(m));
  });
  return { body: mergeGeometries(parts)!, blues };
}

const shapes = new Map<CarKind, HitShape>();
/** What a bullet meets of a `kind`, its windows too; made the first time one's shot at. */
export function vehicleShape(kind: CarKind): HitShape {
  let shape = shapes.get(kind);
  if (!shape) {
    const root = (mould ??= buildCarMesh()), parts: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    setCarKind(root, kind);
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.name.endsWith("Lit")) parts.push({ geometry: m.geometry, matrix: m.matrixWorld });
    });
    shapes.set(kind, (shape = hitShape(parts)));
  }
  return shape;
}

/** A `kind` for someone else to drive: its shape made once and shared, two or three draws each. `flash(seconds)`: its blue lights (undefined: off). */
export function plainVehicle(kind: CarKind): { mesh: THREE.Group; flash(seconds: number | undefined): void } {
  let p = made.get(kind);
  if (!p) made.set(kind, (p = plain(kind)));
  paint ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  blue ??= new THREE.MeshBasicMaterial({ color: 0x5aa2ff });
  const mesh = new THREE.Group(), body = new THREE.Mesh(p.body, paint);
  body.castShadow = true;
  mesh.add(body);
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
