/**
 * A channel of sea between two worlds of one map: where one's distant ground would run on as land to the other's shore,
 * it's let down to the sea bed instead, shelving from the box's edges with a coast that wanders. The native ports' rule
 * too (ports/core/src/pack.cpp). Only distant ground is changed: a world's own tiles are as they were built.
 */

/** Metres on the whole map. */
export type Channel = { x0: number; z0: number; x1: number; z1: number };

/** Metres from the edge to the full depth; the shore's about half way. */
export const SHELF = 1400;
const BED = -14; // metres, under a sea at about nought

/** The distant ground's height at (x, z), `h` metres without the channel. Never raised. */
export function channelBed(h: number, x: number, z: number, c: Channel): number {
  const d = Math.min(x - c.x0, z - c.z0, c.x1 - x, c.z1 - z);
  if (d <= 0 || h <= BED) return h;
  const wander = 1 + 0.22 * Math.sin(x / 910 + z / 1370) + 0.13 * Math.sin(x / 390 - z / 530 + 1.7);
  const t = Math.min(1, d / (SHELF * wander));
  return h + (BED - h) * t * t * (3 - 2 * t);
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
