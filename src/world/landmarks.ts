/** The landmarks the engine can draw (a region's `landmarks` name them), by model. */
import * as THREE from "three";
import { buildCathedral } from "./cathedral";
import { buildClockTower } from "./clockTower";
import { buildMaidOfHarlech } from "./maidOfHarlech";
import type { Block } from "./mason";
import { setShape } from "./roofs";
import { buildBowl, buildFourStands, buildMarket } from "./grounds";

export const LANDMARK_MODELS: Record<string, () => THREE.Object3D> = {
  clockTower: buildClockTower,
  maidOfHarlech: buildMaidOfHarlech,
  cathedral: buildCathedral,
  bowl: buildBowl,
  fourStands: buildFourStands,
  market: buildMarket,
};

/** A landmark's own solids: its blocks as they're drawn (its steps are walked up, its walls are walls), standing on
 * ground at `base`. Those low enough to meet; the map's building it's drawn in place of may be smaller than it. A model can
 * say what's solid of it instead (its `userData.blocks`, in its own metres: mason.ts), each with the shape of its top. */
export function landmarkBlocks(at: { model: string; x: number; z: number; heading?: number }, base: number): { points: number[]; bottom: number; top: number }[] {
  const model = LANDMARK_MODELS[at.model]?.();
  if (!model) return [];
  model.position.set(at.x, base, at.z);
  model.rotation.y = at.heading ?? 0;
  model.updateMatrixWorld(true);
  const out: { points: number[]; bottom: number; top: number }[] = [], v = new THREE.Vector3();
  const own = model.userData.blocks as Block[] | undefined;
  if (own) {
    const c = Math.cos(at.heading ?? 0), s = Math.sin(at.heading ?? 0);
    for (const b of own) {
      const points = b.points.map((p, i) => (i % 2 ? at.z - b.points[i - 1] * s + p * c : at.x + p * c + b.points[i + 1] * s));
      if (b.height) setShape(points, (x, z) => base + b.height!((x - at.x) * c - (z - at.z) * s, (x - at.x) * s + (z - at.z) * c));
      out.push({ points, bottom: base + b.bottom, top: base + b.top });
    }
    model.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    return out;
  }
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
