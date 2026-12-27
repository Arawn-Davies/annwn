/**
 * The ground under the bridges, for a world baked already. Its floor (floor.bin) has every bridge's deck in it, so
 * whoever came to one on the ground came to a wall. sectors/<sx>_<sz>/under.bin has, for each of the floor's points
 * that's a deck's, the ground's own height below it: how many (u32), which (u32 each, its place in the sector's
 * floor.bin), and the heights (u16 each, as the floor's); then the bridges' piers that stand in a road (how many, u32,
 * and each one's x and z, f32). The ports put the ground into the floor as they read it, stand whoever's up on a deck on
 * it by decks.json, and leave those piers out. From the region's own tiles, in seconds: no bake.
 *
 *   bun ports/core/js/underDecks.ts REGION WORLD   (the region's name, and the baked world's folder)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { type Bridges, deckAt, decksFromJson, inWay, pierSpots } from "../../../src/world/bridges";
import { type RailProfile, cutRailBed } from "../../../src/world/railBed";

type Grid = { per: number; step: number; tileSize: number };

/** The floor's points (`i + j * per` in each tile, by its key) that a bridge's deck reaches. */
export function pointsUnder(decks: { road?: Bridges; rail?: Bridges }, { per, step, tileSize }: Grid): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const b of [decks.road, decks.rail])
    for (const s of b?.segments ?? []) {
      const x0 = Math.min(s.ax, s.bx) - s.half, x1 = Math.max(s.ax, s.bx) + s.half, z0 = Math.min(s.az, s.bz) - s.half, z1 = Math.max(s.az, s.bz) + s.half;
      for (let tx = Math.floor(x0 / tileSize - 1e-6); tx * tileSize <= x1; tx++)
        for (let tz = Math.floor(z0 / tileSize - 1e-6); tz * tileSize <= z1; tz++) {
          const ox = tx * tileSize, oz = tz * tileSize;
          for (let j = Math.max(0, Math.ceil((z0 - oz) / step)); j < per && oz + j * step <= z1; j++)
            for (let i = Math.max(0, Math.ceil((x0 - ox) / step)); i < per && ox + i * step <= x1; i++) {
              if (deckAt(b!, ox + i * step, oz + j * step) === undefined) continue;
              const key = `${tx}_${tz}`;
              (out.get(key) ?? out.set(key, new Set()).get(key)!).add(j * per + i);
            }
        }
    }
  return out;
}

/** A sector's under.bin: `tiles` in the order of its `floor`, `under` from pointsUnder, `ground` each tile's own floor,
 * `piers` those in a road, x and z in turn. */
export function underBin(tiles: [number, number][], floor: Uint16Array, under: Map<string, Set<number>>, per: number, ground: (tx: number, tz: number) => Uint16Array | undefined, piers: number[] = []): Uint8Array {
  const at: number[] = [], to: number[] = [];
  tiles.forEach(([tx, tz], k) => {
    const points = under.get(`${tx}_${tz}`);
    const own = points && ground(tx, tz);
    if (!own) return;
    for (const p of [...points].sort((a, b) => a - b)) if (own[p] < floor[k * per * per + p]) at.push(k * per * per + p), to.push(own[p]);
  });
  const out = new Uint8Array(4 + at.length * 6 + 4 + piers.length * 4);
  out.set(new Uint8Array(new Uint32Array([at.length, ...at]).buffer));
  out.set(new Uint8Array(new Uint16Array(to).buffer), 4 + at.length * 4);
  out.set(new Uint8Array(new Uint32Array([piers.length / 2]).buffer), 4 + at.length * 6);
  out.set(new Uint8Array(new Float32Array(piers).buffer), 8 + at.length * 6);
  return out;
}

/** Write every sector's into `world`, a world baked from the region whose data's in `source`, its railway dug in by `profile`. */
export function writeUnder(source: string, world: string, profile?: RailProfile): void {
  const m = JSON.parse(readFileSync(source + "manifest.json", "utf8")) as { tileSize: number; samples: number; height: { scale: number; offset: number }; tiles: { tx: number; tz: number; file?: string }[] };
  const pack = JSON.parse(readFileSync(world + "sectors.json", "utf8")) as { list: [number, number][] };
  const step = 2, per = m.tileSize / step + 1, spacing = m.tileSize / (m.samples - 1), stride = step / spacing;
  const { road, rail, platforms, level } = decksFromJson(JSON.parse(readFileSync(world + "decks.json", "utf8")));
  const under = pointsUnder({ road, rail }, { per, step, tileSize: m.tileSize });
  // (a point on a station's platform as well keeps its height)
  if (platforms) for (const [key, points] of under) {
    const [tx, tz] = key.split("_").map(Number);
    for (const p of points) if (deckAt(platforms, tx * m.tileSize + (p % per) * step, tz * m.tileSize + Math.floor(p / per) * step) !== undefined) points.delete(p);
  }
  const piers = new Map<string, number[]>();
  if (level) for (const s of [...(road?.segments ?? []), ...(rail?.segments ?? [])]) for (const { x, z } of pierSpots(s)) {
    if (!inWay(level, x, z)) continue;
    const key = `${Math.floor(x / m.tileSize)}_${Math.floor(z / m.tileSize)}`;
    (piers.get(key) ?? piers.set(key, []).get(key)!).push(x, z);
  }
  const files = new Map(m.tiles.map((t) => [`${t.tx}_${t.tz}`, t.file ?? `tiles/${t.tx}_${t.tz}/height.bin`]));
  let checked = 0, apart = 0;
  const ground = (tx: number, tz: number) => {
    const file = source + files.get(`${tx}_${tz}`);
    if (!existsSync(file)) return undefined;
    const b = readFileSync(file);
    const fine = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const heights = Float32Array.from(fine, (v) => v * m.height.scale + m.height.offset);
    if (profile) cutRailBed(profile, tx * m.tileSize, tz * m.tileSize, m.samples, spacing, heights);
    return Uint16Array.from({ length: per * per }, (_, k) => Math.round((heights[Math.floor(k / per) * stride * m.samples + (k % per) * stride] - m.height.offset) / m.height.scale));
  };
  let points = 0, sectors = 0, out = 0;
  for (const [a, b] of pack.list) {
    const dir = `${world}sectors/${a}_${b}/`;
    const { tiles } = JSON.parse(readFileSync(dir + "sector.json", "utf8")) as { tiles: [number, number][] };
    if (!tiles.some(([tx, tz]) => under.has(`${tx}_${tz}`))) continue;
    const raw = readFileSync(dir + "floor.bin");
    const floor = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const inRoads = tiles.flatMap(([tx, tz]) => piers.get(`${tx}_${tz}`) ?? []);
    const bin = underBin(tiles, floor, under, per, ground, inRoads);
    // (away from every deck the two are the same ground, or the world was baked from another: then it's no use)
    const [tx, tz] = tiles.find(([x, z]) => under.has(`${x}_${z}`))!, k = tiles.findIndex(([x, z]) => x === tx && z === tz), own = ground(tx, tz), mine = under.get(`${tx}_${tz}`)!;
    if (own) for (let p = 0; p < own.length; p += 7) if (!mine.has(p)) checked++, (apart += Math.abs(own[p] - floor[k * per * per + p]) > 2 ? 1 : 0);
    if (bin.length <= 8) continue;
    writeFileSync(dir + "under.bin", bin);
    points += new DataView(bin.buffer).getUint32(0, true);
    out += inRoads.length / 2;
    sectors++;
  }
  console.log(`under the bridges: ${points} points in ${sectors} sectors, ${out} piers in a road; the ground elsewhere the same as the floor but for ${apart} of ${checked} looked at`);
}

if (process.argv[1]?.endsWith("underDecks.ts")) {
  const [id, world] = process.argv.slice(2);
  const region = Object.values((await import(`../../../regions/${id}/index.ts`)) as Record<string, { railProfile?: RailProfile }>).find((r) => r?.railProfile);
  writeUnder(`public/regions/${id}/`, world.replace(/\/?$/, "/"), region?.railProfile);
}
