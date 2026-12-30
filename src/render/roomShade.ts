import { ROOM_LAMPS, ROOM_NUMBERS, ROOM_WINDOWS } from "../world/roomLight";

/**
 * How a room's lit, and what its floors, walls and furniture are made of, for both versions' shaders. `uRoom` is
 * world/roomLight.ts roomNumbers(). A room has none of the outdoors' light on it but what comes in by its windows: the
 * sky's, from each, and the sun's own where it falls straight through one; the rest is its lamps, and what comes back
 * off its walls.
 */
export const ROOM_KINDS = { boards: 20, tiles: 21, carpet: 22, plaster: 23, wood: 24, brick: 25, cloth: 26, metal: 27, ceiling: 28, goods: 29 } as const;

export const ROOM_GLSL = `
uniform vec4 uRoom[${ROOM_NUMBERS / 4}];
bool inRoom(vec3 p) {
  if (uRoom[0].w <= 0.0) return false;
  vec2 d = p.xz - uRoom[1].xy;
  return abs(dot(d, uRoom[1].zw)) < uRoom[2].x && abs(dot(d, vec2(-uRoom[1].w, uRoom[1].z))) < uRoom[2].y
      && p.y > uRoom[2].z - 0.5 && p.y < uRoom[2].w;
}
float roomHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// a line's edge, as wide as a pixel at least, and gone before it's finer than one
float roomLine(float d, float half1, float aa) { return (1.0 - smoothstep(half1, half1 + aa, d)) * clamp(half1 * 3.0 / aa, 0.0, 1.0); }
// what a surface of kind 20 and up is made of: its colour times this, and its roughness
void roomSurface(float kind, vec3 p, inout vec3 n, inout vec3 base, inout float rough) {
  vec2 d = p.xz - uRoom[1].xy;
  vec2 flat1 = vec2(dot(d, uRoom[1].zw), dot(d, vec2(-uRoom[1].w, uRoom[1].z)));
  float up = p.y - uRoom[2].z;
  bool level = abs(n.y) > 0.7;
  vec2 wall = normalize(vec2(-n.z, n.x) + vec2(1e-5, 0.0));
  vec2 q = level ? flat1 : vec2(dot(d, wall), up);
  float px = max(length(fwidth(q)), 0.0004);
  if (kind < 20.5) {
    // boards, end to end in rows, each its own length of tree
    float row = floor(q.y / 0.135), along = q.x + 1.7 * roomHash(vec2(row, 3.0)), plank = floor(along / 2.3);
    float each1 = roomHash(vec2(row, plank));
    vec2 in1 = vec2(abs(fract(along / 2.3) - 0.5) * 2.3, abs(fract(q.y / 0.135) - 0.5) * 0.135);
    float gap = max(roomLine(1.15 - in1.x, 0.0012, px), roomLine(0.0675 - in1.y, 0.0012, px));
    float fine = 1.0 - smoothstep(0.004, 0.02, px);
    float grain = stoneGrain(vec2(along * 2.1 + each1 * 40.0, q.y * 62.0 + each1 * 17.0)) * fine + 0.6 * stoneGrain(vec2(along * 0.9 + each1 * 9.0, q.y * 13.0));
    base *= (0.80 + 0.38 * each1) * (1.0 + 0.34 * grain) * (1.0 - 0.72 * gap);
    base = mix(base, base * vec3(1.08, 0.97, 0.85), each1 * 0.7);
    rough = clamp(0.40 + 0.12 * grain + 0.4 * gap, 0.2, 1.0);
  } else if (kind < 21.5) {
    vec2 cell = floor(q / 0.45), in1 = abs(fract(q / 0.45) - 0.5) * 0.45;
    float grout = max(roomLine(0.225 - in1.x, 0.002, px), roomLine(0.225 - in1.y, 0.002, px));
    base *= (0.95 + 0.09 * roomHash(cell)) * (1.0 + 0.07 * stoneGrain(q * 9.0)) * (1.0 - 0.38 * grout);
    rough = mix(0.26, 0.9, grout);
  } else if (kind < 22.5) {
    float fine = 1.0 - smoothstep(0.003, 0.016, px);
    base *= 1.0 + 0.30 * stoneGrain(q * 190.0) * fine + 0.10 * stoneGrain(q * 2.3);
    rough = 1.0;
  } else if (kind < 23.5) {
    base *= 1.0 + 0.045 * stoneGrain(q * 1.3) + 0.03 * stoneGrain(q * 60.0) * (1.0 - smoothstep(0.004, 0.02, px));
    rough = 0.92;
    float over = fract(max(up, 0.0) / uRoom[0].w) * uRoom[0].w;
    if (!level && over < 0.13) {
      // the skirting board: painted, with the shadow under its top edge and along the floor
      base = vec3(0.74, 0.72, 0.68) * (1.0 - 0.45 * roomLine(abs(over - 0.122), 0.003, px)) * (1.0 - 0.5 * roomLine(over, 0.006, px));
      rough = 0.42;
    } else if (!level) base *= 1.0 - 0.22 * (1.0 - smoothstep(0.13, 0.142, over));
  } else if (kind < 24.5) {
    // polished wood: the grain along what's longest here, near enough
    float fine = 1.0 - smoothstep(0.003, 0.016, px);
    vec2 g = level ? q : q.yx;
    float ring = stoneGrain(vec2(g.x * 1.4, g.y * 21.0)), grain = stoneGrain(vec2(g.x * 3.7, g.y * 130.0)) * fine;
    base *= 1.0 + 0.30 * ring + 0.24 * grain;
    rough = clamp(0.34 + 0.10 * grain, 0.2, 1.0);
  } else if (kind < 25.5) {
    float course = floor(q.y / 0.075);
    vec2 b = vec2(q.x + 0.1125 * mod(course, 2.0), q.y), cell = vec2(floor(b.x / 0.225), course);
    vec2 in1 = abs(fract(b / vec2(0.225, 0.075)) - 0.5) * vec2(0.225, 0.075);
    float mortar = max(roomLine(0.1125 - in1.x, 0.005, px), roomLine(0.0375 - in1.y, 0.005, px));
    float each1 = roomHash(cell);
    base = mix(base * (0.72 + 0.5 * each1) * (1.0 + 0.3 * stoneGrain(b * 70.0) * (1.0 - smoothstep(0.004, 0.02, px))), vec3(0.42, 0.40, 0.36), mortar);
    rough = 0.94;
  } else if (kind < 26.5) {
    base *= 1.0 + 0.10 * textileThread(q.x * 260.0) * textileThread(q.y * 260.0) + 0.12 * stoneGrain(q * 7.0);
    rough = 0.96;
  } else if (kind < 27.5) {
    base *= 1.0 + 0.03 * stoneGrain(q * 5.0);
    rough = 0.42;
  } else if (kind > 28.5) {
    rough = 0.48; // (what's on the shelves: their print's their colour already, world/goods.ts)
  } else {
    // a suspended ceiling: its panels, and the rails between them
    vec2 in1 = abs(fract(q / 0.6) - 0.5) * 0.6;
    float rail = max(roomLine(0.3 - in1.x, 0.011, px), roomLine(0.3 - in1.y, 0.011, px));
    float pits = stoneGrain(q * 120.0) * (1.0 - smoothstep(0.003, 0.012, px));
    base *= mix(0.95 + 0.10 * min(pits, 0.0) + 0.03 * roomHash(floor(q / 0.6)), 1.08, rail);
    rough = 0.9;
  }
}
float roomGloss(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v);
  float a = max(rough * rough, 0.03), a2 = a * a, nh = max(dot(n, h), 0.0), d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d) * 0.25 * max(dot(n, l), 0.0);
}
// The light on a point of a room: 'sky' the sky's colour, 'light' the sun's strength and the day's, 'glow' how much it shines itself.
vec3 roomLit(vec3 base, vec3 n, vec3 p, vec3 eye, float rough, float metal, vec3 sunWay, vec3 sky, vec2 light, float glow) {
  vec3 v = normalize(eye - p), mean = uRoom[3].rgb;
  vec3 on = vec3(0.0), gloss = vec3(0.0);
  for (int i = 0; i < ${ROOM_LAMPS}; i++) {
    if (float(i) >= uRoom[0].x) break;
    vec4 at = uRoom[4 + i * 2], c = uRoom[5 + i * 2];
    vec3 l = at.xyz - p;
    if (l.y > uRoom[0].w || l.y < -0.5) continue; // (another floor's)
    float d2 = dot(l, l), k = clamp(1.0 - d2 * d2 / pow(at.w, 4.0), 0.0, 1.0);
    k *= k;
    l /= sqrt(d2 + 1e-4);
    // a shade throws it down, a strip a little to the sides, a spot in a cone
    float way = c.w > 1.5 ? smoothstep(0.55, 0.92, l.y) * 1.6 : c.w > 0.5 ? 0.35 + 0.65 * smoothstep(-0.1, 0.9, l.y) : 0.18 + 0.82 * smoothstep(0.0, 0.55, l.y);
    float facing = dot(n, l), strength = k * way / (0.55 + 0.42 * d2);
    on += c.rgb * strength * max((facing + 0.18) / 1.18, 0.0);
    gloss += c.rgb * strength * roomGloss(n, v, l, max(rough, 0.18));
    // the halo it leaves on the ceiling over it
    if (n.y < -0.5) on += c.rgb * k * 0.13 / (0.12 + d2);
  }
  float far = smoothstep(uRoom[0].z * 0.65, uRoom[0].z, length((p - eye).xz));
  on = mix(on * 2.1, mean * 6.0 * (0.62 + 0.38 * n.y), far);
  gloss *= 1.0 - far;
  // the day, by the windows
  vec3 dayColour = sky * light.y;
  vec3 sunColour = mix(vec3(1.0, 0.56, 0.32), vec3(1.0, 0.96, 0.88), smoothstep(0.05, 0.43, sunWay.y)) * light.x;
  for (int i = 0; i < ${ROOM_WINDOWS}; i++) {
    if (float(i) >= uRoom[0].y) break;
    vec4 w = uRoom[${4 + ROOM_LAMPS * 2} + i * 2], s = uRoom[${5 + ROOM_LAMPS * 2} + i * 2];
    vec3 l = w.xyz - p, in1 = vec3(s.x, 0.0, s.y);
    float away = -dot(l, in1); // (how far into the room from its glass)
    if (away <= 0.0) continue;
    float d2 = dot(l, l), size = 4.0 * w.w * s.z, d = sqrt(d2 + 1e-4);
    vec3 way = l / d;
    float e = size * (away / d) * max((dot(n, way) + 0.12) / 1.12, 0.0) / (3.14159 * d2 + size);
    on += dayColour * e * 2.1 * s.w;
    gloss += dayColour * size / (3.14159 * d2 + size) * roomGloss(n, v, way, max(rough, 0.32)) * 2.0 * s.w;
    // the sun straight through it: back along its way, does it go out by this one?
    float out1 = -dot(sunWay, in1);
    if (out1 > 0.02 && light.x > 0.01) {
      float t = away / out1;
      vec3 hit = p + sunWay * t - w.xyz;
      float soft = 0.012 + 0.012 * t, across = abs(dot(hit.xz, vec2(-s.y, s.x))), high = abs(hit.y);
      float bar = 1.0 - (1.0 - smoothstep(0.02, 0.02 + soft, across)) * step(0.45, w.w);
      float through = (1.0 - smoothstep(w.w - soft, w.w + soft, across)) * (1.0 - smoothstep(s.z - soft, s.z + soft, high)) * bar;
      on += sunColour * through * max(dot(n, sunWay), 0.0) * 1.15 * s.w;
      gloss += sunColour * through * roomGloss(n, v, sunWay, max(rough, 0.2)) * 0.4 * s.w;
    }
  }
  // what comes back off the floor, the walls and the ceiling
  vec3 back = (mean * 3.6 + dayColour * uRoom[3].w * 2.4) * mix(vec3(0.72, 0.62, 0.51), vec3(0.93, 0.91, 0.87), 0.5 + 0.5 * n.y) + vec3(0.02);
  float grazing = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 5.0), slick = 1.0 - rough * rough;
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 lit = base * (1.0 - 0.7 * metal) * (on + back) + gloss * (f0 + (1.0 - f0) * grazing) * 3.4 + (on * 0.25 + back) * (f0 * metal + grazing * slick * slick * 0.32);
  lit = mix(lit, base * 1.9, glow);
  // (an eye used to a room: its brightest let down gently, not cut off)
  return lit * (1.0 + 0.16 * lit) / (1.0 + 0.42 * lit);
}
`;
