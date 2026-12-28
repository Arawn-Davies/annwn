import { expect, test } from "vitest";
import { GLASS_GLSL } from "./glass";

test("a broken window still has the room behind it: nothing of it is left undrawn, to look through the house", () => {
  expect(GLASS_GLSL).not.toContain("discard");
  expect(GLASS_GLSL).toContain("paneGone = true");
  expect(GLASS_GLSL).toContain("from-(a.xyz-eye)"); // (measured from the camera: 130 km out a place on the map's only good to 8 mm)
});

test("a pane lying flat, a rooflight's, has a way along it too: with none, the room behind it came out black", () => {
  // (the shader's own line, worked out here)
  const line = GLASS_GLSL.match(/vec3 T = (.+);/)![1];
  type V = { x: number; y: number; z: number };
  const vec3 = (x: number, y: number, z: number): V => ({ x, y, z });
  const normalize = (v: V) => { const l = Math.hypot(v.x, v.y, v.z); return vec3(v.x / l, v.y / l, v.z / l); };
  const along = new Function("N", "vec3", "normalize", "abs", `return ${line}`) as (N: V, ...f: unknown[]) => V;
  for (const N of [vec3(0, 1, 0), vec3(0, -1, 0), normalize(vec3(0.001, 1, 0.001)), vec3(1, 0, 0), vec3(0, 0, -1), normalize(vec3(1, 2, 3))]) {
    const t = along(N, vec3, normalize, Math.abs);
    expect(Math.hypot(t.x, t.y, t.z), JSON.stringify(N)).toBeCloseTo(1, 5);
  }
  expect(along(vec3(0, 0, 1), vec3, normalize, Math.abs)).toMatchObject({ x: 1, y: 0 }); // (and a wall's is as it was)
});
