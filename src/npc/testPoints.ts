import * as T from "three";
import { BONES, FINGER_BONES, dressed } from "./body";

/** For the tests: a dressed figure's own points as it stands now, in metres off its own origin (before it's scaled or placed). */
export type Point = { x: number; y: number; z: number; rgb: [number, number, number]; bone: string; on: "arm" | "leg" | "trunk"; sheet: string };
const HALVES = ["rightArm", "rightForearm", "rightThigh", "rightShin", "leftArm", "leftForearm", "leftThigh", "leftShin", "rightForearm", "leftForearm", "torso"];
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Little"];
const finger = (k: number) => `${k < 15 ? "right" : "left"}${FINGERS[Math.floor((k % 15) / 3)]}${(k % 3) + 1}`;
const boneName = (k: number) => (k >= FINGER_BONES ? finger(k - FINGER_BONES) : BONES[k] ?? HALVES[k - BONES.length]);

export function bodyPoints(group: T.Object3D, sheets = ["bodySkin", "bodyCloth", "bodyWoven"]): Point[] {
  (group.userData.drape as () => void)();
  const out: Point[] = [];
  for (const sheet of sheets) {
    const mesh = group.getObjectByName(sheet) as T.SkinnedMesh | undefined;
    if (!mesh) continue;
    const { position, color, skinIndex, skinWeight } = mesh.geometry.attributes, p = dressed(position.array, skinIndex.array, skinWeight.array, mesh.userData.bent.matrices);
    for (let i = 0; i < position.count; i++) {
      let most = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, most)) most = k;
      const bone = boneName(skinIndex.getComponent(i, most));
      out.push({ x: p[3 * i], y: p[3 * i + 1], z: p[3 * i + 2], rgb: [color.getX(i), color.getY(i), color.getZ(i)], bone, on: /Arm|Forearm|Hand|Thumb|Index|Middle|Ring|Little/.test(bone) ? "arm" : /Thigh|Shin|Foot/.test(bone) ? "leg" : "trunk", sheet });
    }
  }
  return out;
}
/** Whether a point's in a colour (sRGB hex), its weave aside. */
export const inColour = (hex: number) => {
  const c = new T.Color(hex);
  return ({ rgb: [r, g, b] }: Point) => { const l = (r + g + b) / (c.r + c.g + c.b || 1); return l > 0.9 && l < 1.1 && Math.abs(r - c.r * l) + Math.abs(g - c.g * l) + Math.abs(b - c.b * l) < 0.01; };
};
export const most = (points: Point[], of: (p: Point) => number) => points.reduce((m, p) => Math.max(m, of(p)), -Infinity);
