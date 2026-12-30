/**
 * Distant ground for the places past a map's tiles that no world's own reaches (each is a square round its own middle:
 * off the corner between two there was none, and the coast was the tiles' bare edge). It carries on at the height of
 * the tiles' edge, and is let down to the sea like the rest (channel.ts). The native ports' rule too.
 */
import { BED, EDGE, type Land } from "./channel";
import type { Grid } from "./shoreMesh";

type Box = { x0: number; z0: number; x1: number; z1: number };
const PIECES = 8; // the grid's cells a side go into this many pieces
const BLEND = 2048; // metres from another's distant ground over which this comes away from it

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The ground carried on past the tiles at (x, z): `edge` gives the tiles' height at their edge. The mean of the edge
 * nearest the place and nearest four points round it, the further out the wider, or each bump in the edge would be drawn
 * out as a ridge. */
export function carriedOn(land: Land, x: number, z: number, edge: (x: number, z: number) => number | undefined): number | undefined {
  const own = land.nearest(x, z);
  if (!own) return undefined;
  const d = Math.hypot(own.x - x, own.z - z) / 2;
  let sum = 0, n = 0;
  for (const [a, b] of [[0, 0], [-d, 0], [d, 0], [0, -d], [0, d]]) {
    const p = land.nearest(x + a, z + b), h = p && edge(p.x, p.z);
    if (h !== undefined) (sum += h), n++;
  }
  return n ? sum / n : undefined;
}

/** A grid of that ground (before the sea) for the places in `within` that none of `others` covers; undefined if there are
 * none. `others`: the distant ground there is, its box and its height at a point of its rim. Where there's nothing to
 * fill the grid lies under the sea's bed. */
export function gapGround(o: {
  land: Land; within: Box; others: (Box & { rim(x: number, z: number): number })[]; spacing: number;
  edge: (x: number, z: number) => number | undefined;
}): Grid | undefined {
  const { land, within, others, spacing } = o;
  const found: number[] = [];
  const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  const first = (v: number) => Math.ceil(v / spacing) * spacing;
  for (let z = first(within.z0); z <= within.z1; z += spacing)
    for (let x = first(within.x0); x <= within.x1; x += spacing) {
      const d = land.depth(x, z);
      // (a sample in under the tiles' edge too, to meet it)
      if (d === Infinity || (d <= EDGE && ![[-1, 0], [1, 0], [0, -1], [0, 1]].some(([a, b]) => land.depth(x + a * spacing, z + b * spacing) > EDGE))) continue;
      if (others.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)) continue;
      found.push(x, z);
      box.x0 = Math.min(box.x0, x), box.x1 = Math.max(box.x1, x), box.z0 = Math.min(box.z0, z), box.z1 = Math.max(box.z1, z);
    }
  if (!found.length) return undefined;
  const x0 = box.x0 - spacing, z0 = box.z0 - spacing;
  const cells = Math.ceil((Math.max(box.x1 - x0, box.z1 - z0) / spacing + 1) / PIECES) * PIECES, samples = cells + 1;
  const heights = new Float32Array(samples * samples).fill(BED - 2);
  for (let k = 0; k < found.length; k += 2) {
    const x = found[k], z = found[k + 1];
    let h = carriedOn(land, x, z, o.edge);
    if (h === undefined) continue;
    for (const b of others) {
      const px = Math.min(b.x1, Math.max(b.x0, x)), pz = Math.min(b.z1, Math.max(b.z0, z)), t = smooth(Math.hypot(px - x, pz - z) / BLEND);
      if (t < 1) h = b.rim(px, pz) * (1 - t) + h * t;
    }
    heights[Math.round((z - z0) / spacing) * samples + Math.round((x - x0) / spacing)] = h;
  }
  return { heights, samples, spacing, x0, z0 };
}
