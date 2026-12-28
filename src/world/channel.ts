/**
 * The sea round a map of several worlds: past the last of their ground the distant ground is let down to the sea bed,
 * with a coast that wanders, instead of running on as land with nothing on it. The native ports' rule too
 * (ports/core/src/channel.h). Only distant ground is changed: a world's own tiles are as they were built.
 */

/** Where the worlds' ground is, for the coast round it: how far from the nearest of it a place is, metres, and
 * EDGE more (so EDGE on it, and by its edge); Infinity from SHELF on. */
export type Land = {
  depth(x: number, z: number): number;
  /** The place on that ground nearest to (x, z); undefined with none within SHELF or so. */
  nearest(x: number, z: number): { x: number; z: number } | undefined;
};
export const EDGE = 256;

/** Tiles as runs along their rows, [tz, first tx, last tx, tz, ...]: how both games are told where the ground is. */
export function runsOf(tiles: Iterable<{ tx: number; tz: number }>): number[] {
  const rows = new Map<number, number[]>();
  for (const { tx, tz } of tiles) (rows.get(tz) ?? rows.set(tz, []).get(tz)!).push(tx);
  const out: number[] = [];
  for (const [tz, row] of [...rows].sort((a, b) => a[0] - b[0])) {
    row.sort((a, b) => a - b);
    let first = row[0], last = row[0];
    for (const tx of row) {
      if (tx > last + 1) out.push(tz, first, last), (first = tx);
      last = tx;
    }
    out.push(tz, first, last);
  }
  return out;
}

/** The land of `runs` (runsOf) of tiles `size` metres square. A world that's an island is left out of them: another's
 * distant ground runs on under it, and would rise all round it as a strip of land. */
export function landOf(runs: number[], size: number): Land {
  const reach = Math.ceil(SHELF / size) + 1;
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (let k = 0; k < runs.length; k += 3) (j0 = Math.min(j0, runs[k])), (j1 = Math.max(j1, runs[k])), (i0 = Math.min(i0, runs[k + 1])), (i1 = Math.max(i1, runs[k + 2]));
  if (!runs.length) return { depth: () => Infinity, nearest: () => undefined };
  const rows = new Map<number, number[]>(); // (each row's runs, first and last)
  for (let k = 0; k < runs.length; k += 3) (rows.get(runs[k]) ?? rows.set(runs[k], []).get(runs[k])!).push(runs[k + 1], runs[k + 2]);
  (i0 -= reach), (j0 -= reach), (i1 += reach + 1), (j1 += reach + 1); // (the tiles' corners, and as far round as it matters)
  const wide = i1 - i0 + 1, deep = j1 - j0 + 1;
  // along each row of tiles, how many tiles from each corner to the nearest of the row's
  const along = new Uint16Array(wide * deep).fill(9999);
  for (let k = 0; k < runs.length; k += 3) along.fill(0, (runs[k] - j0) * wide + runs[k + 1] - i0, (runs[k] - j0) * wide + runs[k + 2] - i0 + 2);
  for (let j = 0; j < deep; j++) {
    const row = j * wide;
    for (let i = 1; i < wide; i++) along[row + i] = Math.min(along[row + i], along[row + i - 1] + 1);
    for (let i = wide - 2; i >= 0; i--) along[row + i] = Math.min(along[row + i], along[row + i + 1] + 1);
  }
  // each corner's distance, worked out when it's first asked for; between them, as straight as the four make it
  const known = new Float32Array(wide * deep).fill(-1);
  const corner = (i: number, j: number) => {
    const at = j * wide + i;
    if (known[at] >= 0) return known[at];
    let best = reach * reach;
    for (let r = Math.max(0, j - reach); r < Math.min(deep, j + reach); r++) {
      const dx = along[r * wide + i], dz = r >= j ? r - j : j - r - 1;
      best = Math.min(best, dx * dx + dz * dz);
    }
    return (known[at] = Math.sqrt(best) * size);
  };
  return {
    depth(x, z) {
      const u = x / size - i0, v = z / size - j0, i = Math.floor(u), j = Math.floor(v);
      if (!(i >= 0 && j >= 0 && i < wide - 1 && j < deep - 1)) return Infinity;
      const s = u - i, t = v - j, a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), d = corner(i + 1, j + 1);
      const far = EDGE + a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
      return far >= SHELF ? Infinity : far;
    },
    nearest(x, z) {
      const j = Math.floor(z / size), near = { x: 0, z: 0 };
      let best = Infinity;
      for (let r = j - reach; r <= j + reach; r++) {
        const row = rows.get(r);
        if (!row) continue;
        const nz = Math.min((r + 1) * size, Math.max(r * size, z));
        for (let k = 0; k < row.length; k += 2) {
          const nx = Math.min((row[k + 1] + 1) * size, Math.max(row[k] * size, x)), d = (nx - x) ** 2 + (nz - z) ** 2;
          if (d < best) (best = d), (near.x = nx), (near.z = nz);
        }
      }
      return best < Infinity ? near : undefined;
    },
  };
}

/** The depth (Land) down to which the ground's left alone. */
const MARGIN = 280;
/** The depths the shore lies at, give or take its raggedness: the deepest bays, and the longest headlands. */
const SHORE = { least: 820, most: 2480 };
/** The depth it's open sea from, everywhere. */
export const SHELF = 3500;
export const BED = -14; // metres, under a sea at about nought

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** A number -1 to 1 for a lattice point, the same in every port: whole numbers of 32 bits, no sines. */
function lot(i: number, j: number, seed: number): number {
  let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2147483647.5 - 1;
}

/** Smooth noise, -1 to 1, its lumps about `size` metres across. */
function noise(x: number, z: number, size: number, seed: number): number {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v), s = smooth(u - i), t = smooth(v - j);
  const a = lot(i, j, seed), b = lot(i + 1, j, seed), c = lot(i, j + 1, seed), d = lot(i + 1, j + 1, seed);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
}

/**
 * The distant ground's height at (x, z), `h` metres without the sea. Never raised. The shore wanders between SHORE's
 * two distances: bays and headlands kilometres across, coves and points on those, ragged down to a hundred metres;
 * the headlands mostly stand in cliffs with stacks off them, the bays run down to beaches.
 */
export function channelBed(h: number, x: number, z: number, land: Land): number {
  if (h <= BED) return h;
  const d = land.depth(x, z);
  if (d <= MARGIN) return h;
  if (d >= SHELF) return BED;
  // (where it's asked moved about first: bays that hook round, not waves along a line)
  const wx = x + 420 * noise(x, z, 1500, 1) + 90 * noise(x, z, 420, 2), wz = z + 420 * noise(x, z, 1500, 3) + 90 * noise(x, z, 420, 4);
  const lie = 1.4 * noise(wx, wz, 3600, 5) + noise(wx, wz, 1500, 6);
  // (its raggedness on top of that, or the longest bays would end in a straight line)
  const ragged = 190 * noise(wx, wz, 800, 7) + 130 * noise(wx, wz, 330, 8) + 60 * noise(wx, wz, 130, 9);
  const out = 0.5 + 0.5 * Math.tanh(1.1 * lie); // (0 the head of a bay, 1 a headland's point)
  const shore = SHORE.least + (SHORE.most - SHORE.least) * out + ragged;
  const cliff = smooth(1.7 * (out - 0.2) + 0.45 * noise(x, z, 1900, 10));
  const s = shore - d; // metres inland, or out to sea below nought
  let to: number;
  if (s > 0) {
    // the land comes down to the cliff's top, or a few metres over a beach, and that to the water
    const top = Math.min(4 + 38 * cliff * (1 + 0.35 * noise(x, z, 340, 11)), h * 0.6);
    const fall = smooth((d - MARGIN) / (shore - MARGIN));
    to = (h + (top - h) * fall) * smooth(s / (110 - 75 * cliff));
  } else {
    to = BED * smooth(-s / 520);
    // stacks and islets, a little way off the cliffs
    const off = smooth((-s - 40) / 80) * smooth((480 + s) / 160) * cliff;
    const rock = smooth((noise(x, z, 230, 12) - 0.5) / 0.22);
    if (off * rock > 0) to += (22 - to) * off * rock;
  }
  return Math.min(h, Math.max(BED, to));
}

/** How much of the ground near the shore shows as sand, and as bare rock (0 to 1 each; the rest its own
 * grass), at `height` metres and a `slope` of rise over run. */
export function channelCover(height: number, slope: number): { sand: number; rock: number } {
  const rock = smooth((slope - 0.45) / 0.35);
  return { sand: (1 - rock) * (1 - smooth((height - 2.5) / 2.5)), rock };
}

/** How far the grass on the land down to the coast is the colour of fields, in patches (0 to 1): the tiles it runs
 * on from are fields and hedges, and one flat green up to them showed their edge as a ruled line. */
export function channelFields(x: number, z: number): number {
  return 0.7 + 0.3 * noise(x, z, 420, 13);
}

/** Let a grid of distant ground (`spacing` apart, its corner at (x0, z0)) down to the sea past the land. */
export function cutChannels(heights: Float32Array, g: { samples: number; spacing: number; x0: number; z0: number }, land: Land): void {
  for (let j = 0, k = 0; j < g.samples; j++)
    for (let i = 0; i < g.samples; i++, k++) heights[k] = channelBed(heights[k], g.x0 + i * g.spacing, g.z0 + j * g.spacing, land);
}
