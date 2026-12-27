/**
 * What there's no scan of, worked out in the shader instead: the railway's stone, sleepers and rails, a fence's timber, a
 * hedge's leaves. Numbered on from the scans (skins.ts), so a vertex says which it is the same way, for the web game and
 * the native ports alike.
 */
export const MATTER = { ballast: 60, sleeper: 61, woodUp: 62, woodAlong: 63, hedge: 64, rail: 65, rust: 66 } as const;
export type Matter = keyof typeof MATTER;

/** `p` where it is on its mesh and `N` the way it faces, both metres in the world's axes. (Before SKIN_GLSL, after
 * CLOSE_DETAIL_GLSL and FOLIAGE_GLSL; SKIN_LEAVES the leaves' picture, where there is one.) */
export const MATTER_GLSL = `
float matterHash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
// broken stone: from here to the middle of the nearest, its number, and how far it is from the next one's edge
vec4 stones(vec2 uv) {
  vec2 q = floor(uv), f = fract(uv), to = vec2(0.0);
  float a = 9.0, b = 9.0, id = 0.0;
  for (int j = -1; j <= 1; ++j)
    for (int i = -1; i <= 1; ++i) {
      vec2 o = vec2(float(i), float(j));
      float h = matterHash(q + o);
      vec2 d = o + 0.12 + 0.76 * vec2(h, fract(h * 71.7)) - f;
      float m = dot(d, d);
      if (m < a) { b = a; a = m; to = d; id = fract(h * 157.3); }
      else if (m < b) b = m;
    }
  return vec4(to, id, sqrt(b) - sqrt(a));
}
// timber, weathered grey, its grain along u: metres
vec3 timberGrain(vec2 uv, float dist, out float ridge) {
  float close = 1.0 - smoothstep(4.0, 26.0, dist);
  float broad = stoneGrain(vec2(uv.x * 1.1, uv.y * 9.0));
  float fine = stoneGrain(vec2(uv.x * 3.5, uv.y * 64.0)) + 0.6 * stoneGrain(vec2(uv.x * 9.0, uv.y * 150.0));
  float split = smoothstep(0.36, 0.46, stoneGrain(vec2(uv.x * 1.6 + 3.0, uv.y * 27.0)));
  ridge = close * (fine * 0.5 - split);
  return mix(vec3(1.0), vec3(1.13, 1.1, 1.08), 0.5 + broad) * (1.0 + 0.5 * broad + close * (0.55 * fine - 0.55 * split));
}
void layMatter(int k, vec3 p, vec3 N, float dist, inout vec3 base, inout vec3 n, inout float rough) {
  n = N;
  p = mod(p, 512.0); // (small numbers, far from the map's middle too)
  if (k == 60) {
    float close = 1.0 - smoothstep(14.0, 60.0, dist);
    float drift = stoneGrain(p.xz * 0.7) + 0.6 * stoneGrain(p.xz * 2.9);
    float speckle = stoneGrain(p.xz * 9.0) * (1.0 - smoothstep(40.0, 160.0, dist));
    base *= 0.94 + 0.34 * drift + 0.42 * speckle * (1.0 - close);
    if (close > 0.0) {
      vec4 s = stones(p.xz * 23.0);
      float gap = smoothstep(0.02, 0.3, s.w);
      vec3 stone = vec3(0.62 + 0.8 * s.z);
      stone *= mix(vec3(1.0), s.z > 0.6 ? vec3(1.12, 0.96, 0.8) : vec3(0.9, 0.97, 1.06), 0.75);
      base *= mix(vec3(1.0), stone * mix(0.3, 1.12, gap), close);
      n = normalize(N - vec3(s.x, 0.0, s.y) * (1.15 * close * gap));
    }
    rough = 0.94;
  } else if (k == 61 || k == 62 || k == 63) {
    bool across = abs(N.y) > 0.5;
    vec2 flat2 = vec2(abs(N.x) > abs(N.z) ? p.z : p.x, p.y);
    vec2 uv = k == 61 ? vec2(p.x, across ? p.z : p.y + 0.13) : k == 62 ? flat2.yx : vec2(flat2.x, across ? p.z - p.x : p.y);
    float ridge;
    base *= timberGrain(uv, dist, ridge);
    n = normalize(N + (across ? vec3(0.0, 0.0, ridge) : vec3(0.0, ridge, 0.0)) * 0.5);
    rough = 0.9;
  } else if (k == 64) {
#ifdef SKIN_LEAVES
    base *= 1.2 * leafMass(SKIN_LEAVES, 1.0, p, N, dist);
#else
    base *= 0.9 + 0.8 * stoneGrain((abs(N.y) > 0.5 ? p.xz : vec2(p.x + p.z, p.y)) * 7.0);
#endif
    rough = 0.9;
  } else {
    float streak = stoneGrain(vec2(p.x + p.z, p.y * 6.0) * 2.3) + 0.6 * stoneGrain(vec2(p.x - p.z, p.y) * 23.0) * (1.0 - smoothstep(6.0, 30.0, dist));
    base *= k == 65 ? 1.0 + 0.16 * streak : 1.0 + 0.75 * streak;
    rough = k == 65 ? 0.32 : 0.85;
  }
}
`;
