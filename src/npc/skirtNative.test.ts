// @ts-expect-error (the game has no node types; its tests run in node)
import { execFileSync, spawnSync } from "node:child_process";
// @ts-expect-error (as above)
import { mkdtempSync } from "node:fs";
// @ts-expect-error (as above)
import { tmpdir } from "node:os";
// @ts-expect-error (as above)
import { join } from "node:path";
import * as T from "three";
import { afterEach, expect, test } from "vitest";
import { type Appearance, defaults } from "./appearance";
import { dressFigures } from "./avatar";
import { buildHumanFigure } from "./human";

const compiler = ["c++", "clang++", "g++"].find((c) => spawnSync(c, ["--version"]).status === 0);
type Hook = { drapeSkirt?: (cut: Float32Array, pose: Float32Array) => boolean };
afterEach(() => { delete (globalThis as Hook).drapeSkirt; });

test.skipIf(!compiler)("the native games shape a skirt as the web game does, walking, turning and sitting", () => {
  const program = join(mkdtempSync(join(tmpdir(), "skirt-")), "shapes");
  execFileSync(compiler!, ["-std=c++17", "-O2", "-o", program, "ports/core/test/skirt_shapes.cpp", "ports/core/src/skirt.cpp"]);
  for (const legs of ["Mini skirt", "Pencil skirt", "Pleated skirt", "Midi skirt", "Wrap skirt", "Sarong skirt", "Circle skirt"] as Appearance["legs"][]) {
    // (the web game's own, with the cut and the poses it was asked for noted on the way)
    let cut = new Float32Array(), pose = new Float32Array();
    (globalThis as Hook).drapeSkirt = (c, p) => { cut = c.slice(); pose = p.slice(); return false; };
    const { group } = buildHumanFigure(4242, true, true);
    dressFigures({ ...defaults, sex: "Female", top: "Ribbed crop", legs }, group);
    const skirt = group.getObjectByName("skirt") as T.Mesh, joint = (n: string) => group.getObjectByName(n)!.parent!;
    const [left, right, torso] = ["leftLeg", "rightLeg", "torso"].map(joint);
    const poses: Float32Array[] = [], shapes: Float32Array[] = [];
    for (const [l, r, out, lean, swing] of [[0.02, -0.01, 0, 0, 0], [0.5, -0.45, 0.03, 0.05, 0.3], [-0.7, 0.6, 0.05, -0.1, -0.5], [1.45, 1.4, 0.1, 0.1, 0], [-0.2, 0.9, 0, 0.3, 1]]) {
      left.rotation.set(l, 0, -out, left.rotation.order); right.rotation.set(r, 0, out, right.rotation.order); torso.rotation.set(lean, lean / 2, 0, torso.rotation.order);
      group.userData.hemSwing = swing;
      expect(skirt.userData.drape()).toBe(true);
      poses.push(pose);
      for (const name of ["position", "normal"]) shapes.push((skirt.geometry.getAttribute(name).array as Float32Array).slice());
    }
    const room = shapes[0].length, input = Float32Array.from([cut.length, room, poses.length, ...cut, ...poses.flatMap((p) => [...p])]);
    const run = spawnSync(program, { input: new Uint8Array(input.buffer), maxBuffer: 1 << 28 });
    expect(run.status, legs).toBe(0);
    const native = new Float32Array(run.stdout.buffer.slice(run.stdout.byteOffset, run.stdout.byteOffset + run.stdout.byteLength));
    expect(native.length).toBe(room * shapes.length);
    shapes.forEach((shape, k) => {
      let far = 0, off = 0;
      for (let i = 0; i < room; i += 3) {
        const at = k * room + i, d = Math.hypot(shape[i] - native[at], shape[i + 1] - native[at + 1], shape[i + 2] - native[at + 2]);
        far = Math.max(far, d);
        if (d > 0.0005) off++;
      }
      // (its thighs are read from a table: 3 mm at the very worst, and all but a few within half a one; a degree in how they face)
      const what = `${legs}, ${k % 2 ? "faces" : "points"} ${k >> 1}`;
      expect(far, what).toBeLessThan(k % 2 ? 0.02 : 0.003);
      if (k % 2 === 0) expect(off / (room / 3), what).toBeLessThan(0.02);
    });
  }
}, 60000);
