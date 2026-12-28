/**
 * The pictures of several regions' maps (the bake's map.png of each) as one: each over its own ground, and none of the
 * coast a region's picture has where its own ground stops but another's goes on. The native ports' rules
 * (ports/core/src/map.cpp uncoast, join).
 */
import type { Land } from "../world/channel";
import { MAP_STYLE } from "./mapStyle";
import * as cells from "./seaMap";

const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;
const COAST = rgb(MAP_STYLE.coast), LAND = rgb(MAP_STYLE.land), SEA = rgb(MAP_STYLE.water);
const isSea = (d: Uint8ClampedArray, i: number) => Math.abs(d[i] - SEA[0]) + Math.abs(d[i + 1] - SEA[1]) + Math.abs(d[i + 2] - SEA[2]) < 12;
const NEAR = 200; // metres: a few of the picture's pixels

/** Whose ground a place is on: a region's number, or -1. */
export type WorldAt = (x: number, z: number) => number;
type Placed = { x0: number; z0: number; /** pixels a metre */ scale: number; width: number };

/** Some rows of region `world`'s picture (from its row `row`), made ready to lie beside the others'. `clip`: only its
 * own ground kept (round it, its picture has sea or bare land where another's ground is). */
export function ownGround(d: Uint8ClampedArray, { x0, z0, scale, width }: Placed, row: number, world: number, worldAt: WorldAt, clip: boolean, pastLand?: (x: number, z: number) => boolean): void {
  for (let i = 0; i < d.length; i += 4) {
    const x = x0 + (((i / 4) % width) + 0.5) / scale, z = z0 + (row + Math.floor(i / 4 / width) + 0.5) / scale;
    if (clip && worldAt(x, z) !== world) {
      d[i + 3] = 0;
      continue;
    }
    // (its sea goes on past its own ground: none on another's, nor on the pixel beside it, as no two pictures' pixels
    // lie alike and a line of it showed between them)
    const near = isSea(d, i) ? 1 / scale : d[i] === COAST[0] && d[i + 1] === COAST[1] && d[i + 2] === COAST[2] ? NEAR : 0;
    if (!near) continue;
    for (const [dx, dz] of [[0, 0], [-near, 0], [near, 0], [0, -near], [0, near]]) {
      const there = worldAt(x + dx, z + dz);
      // (where the land's carried on past every region's ground, neither: channel.ts)
      if (there === world || (there < 0 && !(near === NEAR && pastLand?.(x + dx, z + dz)))) continue;
      [d[i], d[i + 1], d[i + 2]] = LAND;
      break;
    }
  }
}

/** A row of the map's outermost pixels made plain: these are carried on past its edges (minimap.ts drawCarried), and a
 * road that ends there was a stripe across the country beyond. */
export function plainEdge(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) if (!isSea(d, i)) [d[i], d[i + 1], d[i + 2]] = LAND;
}

const EDGE = 3; // pixels: what's drawn past the edge is smoothed from the last few
/** The map's four edges made plain. */
export function plainEdges(b: CanvasRenderingContext2D): void {
  const { width, height } = b.canvas;
  for (const [x, y, w, h] of [[0, 0, width, EDGE], [0, height - EDGE, width, EDGE], [0, 0, EDGE, height], [width - EDGE, 0, EDGE, height]]) {
    const edge = b.getImageData(x, y, w, h);
    plainEdge(edge.data);
    b.putImageData(edge, x, y);
  }
}

const ROWS = 128; // rows of a picture at a time: a few milliseconds
const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Draw region `world`'s picture on the map `b` (its corner at (x0, z0), `scale` pixels a metre), a piece at a time. */
export async function drawRegion(
  b: CanvasRenderingContext2D,
  map: { x0: number; z0: number; scale: number },
  picture: CanvasImageSource & { width: number; height: number },
  extent: { x0: number; z0: number; x1: number },
  world: number,
  worldAt: WorldAt,
  pastLand?: (x: number, z: number) => boolean,
): Promise<void> {
  const { width, height } = picture;
  const sheet = document.createElement("canvas");
  sheet.width = width;
  sheet.height = height;
  const g = sheet.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(picture, 0, 0);
  // (its scale to the fraction of a pixel its width was rounded up by: as the map's own is)
  const scale = width / (extent.x1 - extent.x0);
  for (let row = 0; row < height; row += ROWS) {
    const some = g.getImageData(0, row, width, Math.min(ROWS, height - row));
    ownGround(some.data, { x0: extent.x0, z0: extent.z0, scale, width }, row, world, worldAt, world > 0, pastLand);
    g.putImageData(some, 0, row);
    await pause();
  }
  const k = map.scale / scale;
  b.drawImage(sheet, (extent.x0 - map.x0) * map.scale, (extent.z0 - map.z0) * map.scale, width * k, height * k);
  sheet.width = sheet.height = 0; // (its memory let go now, not when it's next swept)
}

/** What's drawn of the map past its regions' own ground: sea, land, or the line of the coast between them (seaMap.ts);
 * undefined on their ground. */
export type PastGround = { wide: number; deep: number; is: (at: number) => number | undefined };

/** Work out the country past the regions' ground for a map `wide` by `deep` pixels: as it's drawn in the world, the land
 * let down to the sea with its coast (channel.ts). A band of rows for each step. */
export function* pastGround(map: { x0: number; z0: number; scale: number; wide: number; deep: number }, o: { worldAt: WorldAt; land: Land; height: (x: number, z: number) => number; seaLevel: number }): Generator<void, PastGround> {
  const { x0, z0, scale, wide, deep } = map, GROUND = 3;
  const of = new Uint8Array(wide * deep);
  for (let j = 0, k = 0; j < deep; j++) {
    const z = z0 + (j + 0.5) / scale;
    for (let i = 0; i < wide; i++, k++) {
      const x = x0 + (i + 0.5) / scale;
      of[k] = o.worldAt(x, z) >= 0 ? GROUND : o.land.depth(x, z) === Infinity || o.height(x, z) <= o.seaLevel ? cells.SEA : cells.LAND;
    }
    if (j % 32 === 31) yield;
  }
  const wet = (i: number, j: number) => i >= 0 && j >= 0 && i < wide && j < deep && of[j * wide + i] === cells.SEA;
  return {
    wide, deep,
    is(at) {
      if (of[at] === GROUND) return undefined;
      const i = at % wide, j = (at - i) / wide;
      return of[at] === cells.LAND && (wet(i - 1, j) || wet(i + 1, j) || wet(i, j - 1) || wet(i, j + 1)) ? cells.COAST : of[at];
    },
  };
}

/** Draw it on the map `b`, a piece at a time. */
export async function drawPastGround(b: CanvasRenderingContext2D, job: Generator<void, PastGround>): Promise<void> {
  let step = job.next();
  for (; !step.done; step = job.next()) await pause();
  const { wide, deep, is } = step.value;
  for (let y = 0; y < deep; y += ROWS) {
    const some = b.getImageData(0, y, wide, Math.min(ROWS, deep - y)), d = some.data;
    for (let k = 0; k < d.length; k += 4) {
      const what = is(y * wide + k / 4);
      if (what !== undefined) [d[k], d[k + 1], d[k + 2]] = what === cells.SEA ? SEA : what === cells.COAST ? COAST : LAND;
    }
    b.putImageData(some, 0, y);
    await pause();
  }
}
