import { devastation } from "../world/devastation";

/**
 * The maps where a bomb's been (world/devastation.ts): the land burnt black and the houses rubble, the roads still
 * there to be made out on it, the water still water, and a glowing line round the edge. The web game burns the map's
 * own pixels; the native ports do the same sum in their map's shader (WASTED_MAP_GLSL).
 */
type Box = { x0: number; z0: number; x1: number; z1: number };

const TINT = [0.65, 0.61, 0.56], DARKER = 1.5; // what's left of a colour's lightness
const WATER = 16; // how much bluer than the rest of it water is
/** The line round the edge. */
export const WASTED_EDGE = "#e0561c";

export const WASTED_MAP_GLSL = `
/** A colour of the map's, where a bomb's been. */
vec3 wastedMap(vec3 c) {
  float water = smoothstep(0.04, 0.09, c.b - max(c.r, c.g));
  return mix(vec3(${TINT.join(", ")}) * pow(dot(c, vec3(0.3, 0.59, 0.11)), ${DARKER}), c, water);
}
`;

const BURNT = Array.from({ length: 256 }, (_, l) => TINT.map((t) => Math.round(255 * t * (l / 255) ** DARKER)));

/** What of a box of the map a bomb's been over: "" none of it, "all", or where the edges are: it changes as one crosses. */
export function wasteOver(v: Box): string {
  const over: string[] = [];
  for (const d of devastation()) {
    const near = Math.hypot(Math.max(v.x0 - d.x, 0, d.x - v.x1), Math.max(v.z0 - d.z, 0, d.z - v.z1));
    if (d.reach <= near) continue;
    const left = d.left === undefined ? "" : ` ${Math.ceil(d.left * 12)}`; // (being put back: drawn again a few times as it is)
    if (d.reach >= Math.hypot(Math.max(d.x - v.x0, v.x1 - d.x), Math.max(d.z - v.z0, v.z1 - d.z))) return `all${left}`;
    over.push(`${d.x},${d.z},${d.reach}${left}`);
  }
  return over.join(" ");
}

/** Burn what's been laid waste of a picture of the box `v`, `w` by `h` pixels (RGBA). */
export function burnMap(px: Uint8ClampedArray, w: number, h: number, v: Box): void {
  const kx = w / (v.x1 - v.x0), kz = (v.z1 - v.z0) / h;
  for (let row = 0; row < h; row++) {
    const z = v.z0 + (row + 0.5) * kz;
    // along the row, each circle's part of it, in order: what two have been over is burnt once
    const parts = devastation().flatMap((d) => {
      const across = d.reach * d.reach - (z - d.z) ** 2;
      if (across <= 0) return [];
      const half = Math.sqrt(across);
      return [[Math.max(0, Math.round((d.x - half - v.x0) * kx)), Math.min(w, Math.round((d.x + half - v.x0) * kx)), d.left ?? 1]];
    }).sort((a, b) => a[0] - b[0]);
    let done = 0;
    for (const [from, to, by] of parts) {
      for (let col = Math.max(from, done); col < to; col++) {
        const k = (row * w + col) * 4, r = px[k], g = px[k + 1], b = px[k + 2];
        if (b - Math.max(r, g) > WATER) continue;
        const left = BURNT[Math.round(r * 0.3 + g * 0.59 + b * 0.11)];
        px[k] = r + (left[0] - r) * by;
        px[k + 1] = g + (left[1] - g) * by;
        px[k + 2] = b + (left[2] - b) * by;
      }
      done = Math.max(done, to);
    }
  }
}
