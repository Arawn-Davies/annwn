/**
 * The lines a region's trains run on besides the one its map was built with: found once, through the tracks the map has
 * (scripts/rail-lines.mjs, railRoutes.ts), and kept with the region's pack (regions/<id>/lines.json).
 */
import type { At } from "./joined";
import { type LineRun, type Railway, parseRailway } from "./railway";

type Found = LineRun & {
  /** It runs in place of the line the map was built with, whose own trains don't. */
  main?: boolean;
  line: number[];
  stations: { name: string; x: number; z: number }[];
  loops: { points: number[] }[];
  platforms: number[][];
  platformWidths: number[];
};
/** `links`: track the map has left out, laid and run on with the rest. */
export type RailLines = { links: number[][]; lines: Found[] };

const along = (p: number[], at: At) => p.map((v, i) => v + (i % 2 ? at.z : at.x));

/** A region's lines, moved to where it stands: its missing track, the lines themselves, and whether the map's own is run. */
export function laidLines(given: RailLines | undefined, at: At = { x: 0, z: 0 }): { links: number[][]; lines: Railway[]; own: boolean } {
  if (!given) return { links: [], lines: [], own: true };
  return {
    links: given.links.map((p) => along(p, at)),
    lines: given.lines.map((l) => parseRailway({
      ...l,
      line: along(l.line, at),
      stations: l.stations.map((s) => ({ ...s, x: s.x + at.x, z: s.z + at.z })),
      loops: l.loops.map((o) => ({ points: along(o.points, at) })),
      platforms: l.platforms.map((p) => along(p, at)),
    })),
    own: !given.lines.some((l) => l.main),
  };
}
