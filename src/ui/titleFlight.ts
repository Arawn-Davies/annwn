/**
 * What's behind the title: the camera flying slowly round the place the game starts (or your saved one), so that what's
 * loaded for that is what's seen, on a fine evening whatever the time and weather there. Blurred by each game in its own way.
 */
export type TitleView = { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number };
/** Once round, in seconds. */
export const TITLE_LAP = 200;
/** The time of day behind the title, in minutes: the sun low over the sea. */
export const TITLE_TIME = 16.4 * 60;

const STOPS = 48;
/** How far over the highest ground about it flies: over any house, tree or tower. */
const CLEAR = 52;

/** The camera `t` seconds in, round `middle`; `ground`: how high the land is (NaN off the map). */
export function titleFlight(middle: { x: number; z: number }, ground: (x: number, z: number) => number): (t: number) => TitleView {
  const land = (x: number, z: number) => {
    const g = ground(x, z);
    return Number.isFinite(g) ? Math.max(0, g) : 0;
  };
  // a rounded loop, not quite a circle
  const at = (u: number) => {
    const r = 430 + 70 * Math.sin(2 * u + 0.6);
    return { x: middle.x + r * Math.cos(u), z: middle.z + r * Math.sin(u) };
  };
  // the highest ground about each stop, then evened out: no higher than it need be, and no bumps
  let heights = Array.from({ length: STOPS }, (_, k) => {
    let top = 0;
    for (let j = -2; j <= 2; j++) {
      const p = at(((k + j / 2) / STOPS) * 2 * Math.PI);
      for (const [dx, dz] of [[0, 0], [45, 0], [-45, 0], [0, 45], [0, -45]]) top = Math.max(top, land(p.x + dx, p.z + dz));
    }
    return top;
  });
  const about = (list: number[], k: number, reach: number) => Array.from({ length: 2 * reach + 1 }, (_, j) => list[(k + j - reach + STOPS) % STOPS]);
  heights = heights.map((_, k) => Math.max(...about(heights, k, 3)));
  for (let pass = 0; pass < 2; pass++) heights = heights.map((_, k) => about(heights, k, 2).reduce((a, b) => a + b) / 5);
  const height = (u: number) => {
    const s = ((u / (2 * Math.PI)) * STOPS + STOPS) % STOPS, k = Math.floor(s), f = s - k, w = f * f * (3 - 2 * f);
    return CLEAR + heights[k % STOPS] * (1 - w) + heights[(k + 1) % STOPS] * w;
  };
  const floor = land(middle.x, middle.z);
  return (t) => {
    const u = ((t % TITLE_LAP) / TITLE_LAP) * 2 * Math.PI, p = at(u), y = height(u);
    // on along the way, and in towards the middle
    const on = at(u + 0.75), lookX = on.x * 0.45 + middle.x * 0.55, lookZ = on.z * 0.45 + middle.z * 0.55;
    const far = Math.hypot(lookX - p.x, lookZ - p.z);
    const down = Math.max(0.07, Math.min(0.3, (y - floor - 15) / far / 1.6));
    return { x: p.x, y, z: p.z, lookX, lookY: y - far * Math.tan(down), lookZ };
  };
}
