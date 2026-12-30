/**
 * The crosshairs, the web game's and the native games' alike: each weapon's own, in the middle of the screen (where you're
 * aiming) or over a place in the world (where a tank's gun or an aircraft's rockets would land). Only strokes: each game
 * draws them its own way, over a dark edge so that they show on snow and at night alike.
 */
type V3 = { x: number; y: number; z: number };
export type SightShape = "cross" | "ring" | "dot" | "gun" | "lock" | "hit" | "kill" | "none";
/** `at`: over that place, else the middle of the screen. `load`: how far a gun is through loading, 0 to 1 (ready). */
export type Sight = { shape: SightShape; at?: V3; load?: number };

export const SIGHT_COLOURS = [0xffffff, 0xffd34d, 0xff4a3d] as const;
const WHITE = 0, GOLD = 1, RED = 2;
/** Numbers to a stroke: the place (x, y, z), whether it's over that place or the screen's middle, the line, its colour. */
export const STROKE = 9;

const arc = (r: number, from: number, to: number, steps: number): number[][] =>
  Array.from({ length: steps }, (_, i) => {
    const a = from + ((to - from) * i) / steps, b = from + ((to - from) * (i + 1)) / steps;
    return [Math.sin(a) * r, -Math.cos(a) * r, Math.sin(b) * r, -Math.cos(b) * r];
  });
const spot = [[-1, 0, 1, 0]];
const ticks = (r0: number, r1: number) => [[-r1, 0, -r0, 0], [r0, 0, r1, 0], [0, -r1, 0, -r0], [0, r0, 0, r1]];
const TURN = Math.PI * 2;
/** Four strokes in from the corners (a hit on another player: ui/hitMark.ts). */
const corners = (r0: number, r1: number) => [[-r1, -r1, -r0, -r0], [r1, -r1, r0, -r0], [-r1, r1, -r0, r0], [r1, r1, r0, r0]];
const SHAPES: Record<Exclude<SightShape, "gun">, number[][]> = {
  cross: [...ticks(5, 13), ...spot],
  ring: [...arc(15, 0, TURN, 20), ...ticks(15, 20), ...spot],
  dot: [[-2, 0, 2, 0], [0, -2, 0, 2]],
  hit: corners(6, 12),
  none: corners(6, 12),
  kill: corners(6, 16),
  lock: [[-16, 0, 0, -16], [0, -16, 16, 0], [16, 0, 0, 16], [0, 16, -16, 0]],
};

/** The strokes to draw, STROKE numbers each, in points (about a pixel on an ordinary screen). */
export function sightStrokes(sights: readonly Sight[]): Float32Array {
  const out: number[] = [];
  for (const { shape, at, load = 1 } of sights) {
    const put = (lines: number[][], colour: number) => {
      for (const l of lines) out.push(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0, at ? 1 : 0, ...l, colour);
    };
    if (shape !== "gun") put(SHAPES[shape], shape === "lock" || shape === "kill" ? RED : shape === "none" ? GOLD : WHITE);
    // (the gun's ring fills round, gold, as the next round's loaded)
    else if (load >= 1) put(arc(10, 0, TURN, 20), WHITE);
    else if (load > 0) put(arc(10, 0, TURN * load, Math.max(1, Math.round(20 * load))), GOLD);
  }
  return new Float32Array(out);
}

/** The crosshair for what's in your hand: a shotgun's shows its spread, fists only a dot. */
export const sightFor = (slot: string): SightShape => (slot === "melee" ? "dot" : slot === "shotgun" ? "ring" : "cross");
