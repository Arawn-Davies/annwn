import * as THREE from "three";
import { expect, test } from "vitest";
import { FLAMES, SMOKE, SOFT, fireMaterial } from "./fire";

// (a rocket's trail and a shell's flash have none: reading what isn't there stops the shader, and the renderer with it)
test("a soft glow with no colours of its own to its corners doesn't ask for them", () => {
  const vertex = (m: THREE.MeshBasicMaterial) => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    m.onBeforeCompile(shader as never, undefined as never);
    return shader.vertexShader;
  };
  expect(vertex(fireMaterial(SOFT, { vertexColors: false }))).not.toMatch(/\bcolor\.r\b/);
  expect(vertex(fireMaterial(SMOKE))).toContain("vUp =");
  expect(vertex(fireMaterial(FLAMES))).toMatch(/vUp = color\.r/);
});
