import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";

/**
 * The shade in a room's corners, under its tables and round whoever's in it: worked out from how far off everything is,
 * at half the picture's size, and laid over the finished picture (so after the tones). The native games' own
 * (ports/core/src/postfx.cpp shadeRoom), its rules kept the same.
 */
const VERTEX = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const NEAR = `varying vec2 vUv;
uniform highp sampler2D uDepth;
uniform mat4 uInverse;  // from the screen to metres from the camera
uniform vec2 uSize;     // the picture this is drawn to
uniform vec2 uKind;     // how depth's kept: 0 as usual, 1 reversed, 2 by its logarithm (and then log2(far + 1))
vec3 at(vec2 uv) {
  vec2 full = vec2(textureSize(uDepth, 0));
  uv = (floor(uv * full) + 0.5) / full;  // (where that depth was drawn, or flat walls come out ridged)
  float d = textureLod(uDepth, uv, 0.0).r;
  if (uKind.x > 1.5) {
    vec4 way = uInverse * vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    return way.xyz / -way.z * (exp2(d * uKind.y) - 1.0);
  }
  vec4 p = uInverse * vec4(uv * 2.0 - 1.0, uKind.x > 0.5 ? max(d, 1e-7) : d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  vec3 p = at(vUv);
  float off = length(p);
  if (off > 40.0) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
  vec2 one = 1.0 / uSize;
  // (which way it faces, from whichever of its neighbours is on the same thing)
  vec3 a = at(vUv + vec2(one.x, 0.0)) - p, b = p - at(vUv - vec2(one.x, 0.0));
  vec3 c = at(vUv + vec2(0.0, one.y)) - p, d = p - at(vUv - vec2(0.0, one.y));
  vec3 n = normalize(cross(dot(a, a) < dot(b, b) ? a : b, dot(c, c) < dot(d, d) ? c : d));
  if (dot(n, p) > 0.0) n = -n;
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  // two reaches: what a thing stands on, close to; and the room's corners
  float shade = 0.0;
  for (int k = 0; k < 14; k++) {
    float wide = k < 7 ? 0.16 : 0.75, t = (float(k < 7 ? k : k - 7) + 0.6) / 7.0;
    float angle = turn + float(k) * 2.3999632, r = min(wide * t * uSize.y * 0.8 / off, uSize.y * 0.28);
    vec3 v = at(vUv + vec2(cos(angle), sin(angle)) * r * one) - p;
    float d2 = dot(v, v);
    float over = max(0.0, dot(v, n) - 0.016 - 0.006 * off) / (d2 + 0.0025) * (1.0 - smoothstep(wide * 0.6, wide * 1.6, sqrt(d2)));
    shade += over * (k < 7 ? 0.055 : 0.19);
  }
  gl_FragColor = vec4(clamp(1.0 - shade * 0.62, 0.0, 1.0), min(off / 40.0, 1.0), 0.0, 1.0);
}`;

// smoothed over the 4 by 4 its samples are turned round in, only across what's as far off
const SMOOTH = `varying vec2 vUv;
uniform sampler2D uNear;
uniform vec2 uStep;
void main() {
  vec2 here = texture2D(uNear, vUv).rg, sum = vec2(0.0);
  for (int j = -2; j < 2; j++)
    for (int i = -2; i < 2; i++) {
      vec2 s = texture2D(uNear, vUv + (vec2(float(i), float(j)) + 0.5) * uStep).rg;
      float w = max(0.02, 1.0 - abs(s.g - here.g) * 160.0);
      sum += vec2(s.r * w, w);
    }
  // (the picture's already as the screen has it: darker by the same, there)
  gl_FragColor = vec4(vec3(pow(sum.x / sum.y, 0.62)), 1.0);
}`;

const LAID = `varying vec2 vUv;
uniform sampler2D uScene, uShade;
void main() { gl_FragColor = vec4(texture2D(uScene, vUv).rgb * texture2D(uShade, vUv).r, 1.0); }`;

export class RoomCorners extends Pass {
  private near: THREE.WebGLRenderTarget;
  private soft: THREE.WebGLRenderTarget;
  private shade: THREE.ShaderMaterial;
  private smooth: THREE.ShaderMaterial;
  private lay: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();
  constructor(private camera: THREE.PerspectiveCamera) {
    super();
    this.enabled = false;
    this.near = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.soft = this.near.clone();
    const plain = { vertexShader: VERTEX, depthTest: false, depthWrite: false, toneMapped: false };
    this.shade = new THREE.ShaderMaterial({ ...plain, fragmentShader: NEAR, uniforms: { uDepth: { value: null }, uInverse: { value: new THREE.Matrix4() }, uSize: { value: new THREE.Vector2() }, uKind: { value: new THREE.Vector2() } } });
    this.smooth = new THREE.ShaderMaterial({ ...plain, fragmentShader: SMOOTH, uniforms: { uNear: { value: this.near.texture }, uStep: { value: new THREE.Vector2() } } });
    this.lay = new THREE.ShaderMaterial({ ...plain, fragmentShader: LAID, uniforms: { uScene: { value: null }, uShade: { value: this.soft.texture } } });
  }
  override setSize(w: number, h: number) {
    const x = Math.max(1, Math.floor(w / 2)), y = Math.max(1, Math.floor(h / 2));
    this.near.setSize(x, y);
    this.soft.setSize(x, y);
    this.shade.uniforms.uSize.value.set(x, y);
    this.smooth.uniforms.uStep.value.set(1 / x, 1 / y);
  }
  /** `read` has the picture, its tones done; `write`, what that was made from, and how far off it all was. */
  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const u = this.shade.uniforms, { reversedDepthBuffer, logarithmicDepthBuffer } = renderer.capabilities;
    u.uDepth.value = write.depthTexture;
    u.uInverse.value.copy(this.camera.projectionMatrixInverse);
    u.uKind.value.set(reversedDepthBuffer ? 1 : logarithmicDepthBuffer ? 2 : 0, Math.log2(this.camera.far + 1));
    this.quad.material = this.shade;
    renderer.setRenderTarget(this.near);
    this.quad.render(renderer);
    this.quad.material = this.smooth;
    renderer.setRenderTarget(this.soft);
    this.quad.render(renderer);
    this.lay.uniforms.uScene.value = read.texture;
    this.quad.material = this.lay;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }
  override dispose() {
    for (const each of [this.near, this.soft, this.shade, this.smooth, this.lay]) each.dispose();
    this.quad.dispose();
  }
}
