/** The landmarks the engine can draw (a region's `landmarks` name them), by model. */
import * as THREE from "three";
import { buildClockTower } from "./clockTower";
import { buildMaidOfHarlech } from "./maidOfHarlech";

export const LANDMARK_MODELS: Record<string, () => THREE.Object3D> = {
  clockTower: buildClockTower,
  maidOfHarlech: buildMaidOfHarlech,
};

/** A landmark's own solids: its blocks as they're drawn (its steps are walked up, its walls are walls), standing on
 * ground at `base`. Those low enough to meet; the map's building it's drawn in place of may be smaller than it. */
export function landmarkBlocks(at: { model: string; x: number; z: number; heading?: number }, base: number): { points: number[]; bottom: number; top: number }[] {
  const model = LANDMARK_MODELS[at.model]?.();
  if (!model) return [];
  model.position.set(at.x, base, at.z);
  model.rotation.y = at.heading ?? 0;
  model.updateMatrixWorld(true);
  const out: { points: number[]; bottom: number; top: number }[] = [], v = new THREE.Vector3();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh<THREE.BoxGeometry>;
    if (!mesh.isMesh) return;
    const size = mesh.geometry.type === "BoxGeometry" ? mesh.geometry.parameters : undefined, y = mesh.getWorldPosition(v).y;
    const upright = size && Math.abs(v.set(0, 1, 0).transformDirection(mesh.matrixWorld).y - 1) < 1e-6;
    if (upright && y - size.height / 2 < base + REACH) {
      const points = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => {
        v.set((a * size.width) / 2, 0, (b * size.depth) / 2).applyMatrix4(mesh.matrixWorld);
        return [v.x, v.z];
      });
      out.push({ points, bottom: y - size.height / 2 <= base + 0.01 ? -Infinity : y - size.height / 2, top: y + size.height / 2 });
    }
    mesh.geometry.dispose();
  });
  return out;
}
/** How far up its blocks are solid from: higher, you'd not reach them from its steps. */
const REACH = 4;
