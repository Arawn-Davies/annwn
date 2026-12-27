// Making vehicle meshes in code from coloured parts, merged into one geometry a colour: the bicycle, the motorbike.
import * as THREE from "three";

export type Parts = THREE.BufferGeometry[];

/** `g` coloured `hex` (by vertex), into `parts`. */
export function painted(parts: Parts, g: THREE.BufferGeometry, hex: number): void {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  parts.push(g.index ? g.toNonIndexed() : g);
}

/** A rounded block `w` x `h` x `d`, its middle at the origin: a superellipsoid, squarer the smaller `e` is. */
export function rounded(w: number, h: number, d: number, e = 0.45, segments = 14): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, segments, Math.ceil((segments * 2) / 3)), p = g.getAttribute("position");
  const f = (v: number, half: number) => Math.sign(v) * Math.abs(v) ** e * half;
  for (let k = 0; k < p.count; k++) p.setXYZ(k, f(p.getX(k), w / 2), f(p.getY(k), h / 2), f(p.getZ(k), d / 2));
  g.computeVertexNormals();
  return g;
}

/** A tube from `a` to `b`, `r` thick, coloured `hex`. */
export function tube(parts: Parts, a: THREE.Vector3, b: THREE.Vector3, r: number, hex: number): void {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 6, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  painted(parts, g, hex);
}
