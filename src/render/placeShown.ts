import type * as THREE from "three";

/**
 * Where everything shown under `root` is in the world, worked out afresh: three.js's updateMatrixWorld(true), but for
 * what's hidden and all that hangs from it, which isn't drawn (whoever wants to know where that is asks it: three.js's
 * getWorldPosition and updateWorldMatrix work it out). A car has 266 parts, and 226 of them are the police's gear, its
 * dents and its flames, hidden.
 */
export function placeShown(root: THREE.Object3D): void {
  if (root.matrixAutoUpdate) root.updateMatrix();
  if (root.matrixWorldAutoUpdate) {
    if (root.parent) root.matrixWorld.multiplyMatrices(root.parent.matrixWorld, root.matrix);
    else root.matrixWorld.copy(root.matrix);
  }
  root.matrixWorldNeedsUpdate = false;
  const { children } = root;
  for (let i = 0; i < children.length; i++) if (children[i].visible) placeShown(children[i]);
}
