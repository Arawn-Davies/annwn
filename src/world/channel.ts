/**
 * A channel of sea between two worlds of one map: where one's distant ground would run on as land to the other's shore,
 * it's let down to the sea bed instead, shelving from the box's edges with a coast that wanders. The native ports' rule
 * too (ports/core/src/pack.cpp). Only distant ground is changed: a world's own tiles are as they were built.
 */

/** Metres on the whole map. */
export type Channel = { x0: number; z0: number; x1: number; z1: number };

/** Metres in from the box's edge the ground's left alone (a box reaches a tile in under its world's own ground). */
const MARGIN = 280;
/** Metres in from the edge the shore lies, give or take its raggedness: the deepest bays, and the longest headlands. */
const SHORE = { least: 820, most: 2480 };
/** Metres in from the edge it's open sea from, everywhere. */
export const SHELF = 3500;
const BED = -14; // metres, under a sea at about nought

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
 * The distant ground's height at (x, z), `h` metres without the channel. Never raised. The shore wanders between SHORE's
 * two distances: bays and headlands kilometres across, coves and points on those, ragged down to a hundred metres;
 * the headlands mostly stand in cliffs with stacks off them, the bays run down to beaches.
 */
export function channelBed(h: number, x: number, z: number, c: Channel): number {
  const d = Math.min(x - c.x0, z - c.z0, c.x1 - x, c.z1 - z);
  if (d <= MARGIN || h <= BED) return h;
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

/** How much of the ground near a channel's shore shows as sand, and as bare rock (0 to 1 each; the rest its own
 * grass), at `height` metres and a `slope` of rise over run. */
export function channelCover(height: number, slope: number): { sand: number; rock: number } {
  const rock = smooth((slope - 0.45) / 0.35);
  return { sand: (1 - rock) * (1 - smooth((height - 2.5) / 2.5)), rock };
}

/** How far the grass on the land down to a channel's coast is the colour of fields, in patches (0 to 1): the tiles it runs
 * on from are fields and hedges, and one flat green up to them showed their edge as a ruled line. */
export function channelFields(x: number, z: number, c: Channel): number {
  const d = Math.min(x - c.x0, z - c.z0, c.x1 - x, c.z1 - z);
  return smooth(d / 250) * (0.7 + 0.3 * noise(x, z, 420, 13));
}

/** Cut the channels through a grid of distant ground (`spacing` apart, its corner at (x0, z0)). */
export function cutChannels(heights: Float32Array, g: { samples: number; spacing: number; x0: number; z0: number }, channels: Channel[]): void {
  for (const c of channels) {
    const from = (v: number) => Math.max(0, Math.ceil(v / g.spacing)), to = (v: number) => Math.min(g.samples - 1, Math.floor(v / g.spacing));
    for (let j = from(c.z0 - g.z0); j <= to(c.z1 - g.z0); j++)
      for (let i = from(c.x0 - g.x0); i <= to(c.x1 - g.x0); i++) {
        const k = j * g.samples + i;
        heights[k] = channelBed(heights[k], g.x0 + i * g.spacing, g.z0 + j * g.spacing, c);
      }
  }
}

const LAND = 10; // metres: any land above the beach has the same shore

/** Where a channel's sea within `box`, for the maps: runs of it along rows `cell` metres deep, west to east. */
export function channelSea(c: Channel, box: Channel, cell: number): { x: number; z: number; long: number }[] {
  const runs: { x: number; z: number; long: number }[] = [];
  const x0 = Math.max(c.x0, box.x0), x1 = Math.min(c.x1, box.x1), z1 = Math.min(c.z1, box.z1);
  for (let z = Math.max(c.z0, box.z0); z < z1; z += cell) {
    let from: number | undefined;
    for (let x = x0; x < x1; x += cell) {
      const sea = channelBed(LAND, x + cell / 2, z + cell / 2, c) < 0;
      if (sea) from ??= x;
      else if (from !== undefined) runs.push({ x: from, z, long: x - from }), (from = undefined);
    }
    if (from !== undefined) runs.push({ x: from, z, long: x1 - from });
  }
  return runs;
}
