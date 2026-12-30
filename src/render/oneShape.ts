import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** `m`'s shape where it stands in what it's part of (its matrixWorld brought up to date first), every point in its colour. */
export function inColour(m: THREE.Mesh, coloured = true): THREE.BufferGeometry {
  const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  if (!coloured) return g;
  const c = (m.material as THREE.MeshStandardMaterial).color, n = g.getAttribute("position").count, rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  return g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
}

/** Everything seen in `root` as one shape, about its own origin, each part in its colour: one draw for what never moves
 * against itself (a plain colour each: a part with a picture on it would lose it). */
export function oneShape(root: THREE.Object3D): THREE.BufferGeometry {
  const at = root.matrixWorld.clone();
  root.updateMatrixWorld(true);
  const back = root.matrixWorld.clone().invert(), parts: THREE.BufferGeometry[] = [];
  root.traverseVisible((o) => {
    if ((o as THREE.Mesh).isMesh) parts.push(inColour(o as THREE.Mesh));
  });
  root.matrixWorld.copy(at);
  const all = mergeGeometries(parts)!.applyMatrix4(back);
  for (const g of parts) g.dispose();
  return all;
}
