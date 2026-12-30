/**
 * What a nuclear bomb has laid waste: circles on the map, each with how far its front has got. The one answer to
 * "is it gone, here?" for everything that asks (the buildings, ruins.ts; who's alive; what's drawn), so that what's
 * loaded long after it went off is found destroyed too. Kept in the saved game, till a new one. Shared by the web
 * game and the native ports.
 */
export const MILE = 1609.344;
export const NUKE_RADIUS = 40234; // metres: twenty-five miles, unless the Debug menu says otherwise (game/god.ts nukeMiles)
const WIDEST = 100 * MILE; // the most it can say
export const FRONT_SPEED = 1000; // metres a second the front goes out
/** As many as are kept (and the shaders are told of): past that the oldest gives way. */
export const MOST_DEVASTATION = 8;

export type Devastation = {
  x: number;
  z: number;
  r: number;
  /** Metres from the middle the front has reached: `r` once it's done. */
  reach: number;
  /** Being put back: how much of it is left to go, 1 to 0. */
  left?: number;
  /** Who it caught near you, and where they stood: two numbers each, tenths of a metre from the middle (bodyShadows.ts). */
  dead?: number[];
};

const MOST_DEAD = 200; // whose places are kept: the rest of the dead are miles off

let circles: Devastation[] = [];
let changes = 0;
/** A number that's another whenever they've changed: one gone off, a front further out, some put back. */
export const wasteVersion = (): number => changes;
let mended = 0;
/** One that's another only when some of it's been put back: till then, wherever a front's been over it still has. */
export const mendings = (): number => mended;

/** One goes off at (x, z): its front starts out (from `reach`, if it went off a while ago: another player's). */
export function devastate(x: number, z: number, r = NUKE_RADIUS, reach = 0): Devastation {
  const d = { x, z, r, reach: Math.min(r, reach) };
  if (circles.length >= MOST_DEVASTATION) mended++;
  circles = [...circles.slice(-(MOST_DEVASTATION - 1)), d];
  changes++;
  return d;
}

export const HEALS = 6; // seconds it takes to put it all back

/** Put everything back as it was, all of it together (God Mode): false if there's nothing to. */
export function healDevastation(): boolean {
  for (const d of circles) d.left ??= 1;
  return circles.length > 0;
}

/** Let the fronts go on for `dt` seconds: whether any was still going out. */
export function stepDevastation(dt: number): boolean {
  let going = false;
  if (circles.some((d) => d.left !== undefined)) {
    for (const d of circles) if (d.left !== undefined) d.left -= dt / HEALS;
    const were = circles.length;
    circles = circles.filter((d) => (d.left ?? 1) > 0);
    if (circles.length < were) mended++;
    changes++;
  }
  for (const d of circles) {
    if (d.reach >= d.r || d.left !== undefined) continue;
    going = true;
    d.reach = Math.min(d.r, d.reach + FRONT_SPEED * dt);
  }
  if (going) changes++;
  return going;
}

/** Which of them did for (x, z): the first whose front has been over it. */
export const wastedBy = (x: number, z: number): Devastation | undefined => circles.find((d) => d.reach > 0 && (x - d.x) ** 2 + (z - d.z) ** 2 <= d.reach * d.reach);

/** Somebody stood at (x, z) as a front went over: remembered, for the shadow they leave. (Not one found dead there
 * later, with the fronts all done.) */
export function diedAt(x: number, z: number): void {
  const d = circles.find((c) => c.reach < c.r && (x - c.x) ** 2 + (z - c.z) ** 2 <= c.reach * c.reach);
  if (!d || (d.dead?.length ?? 0) >= MOST_DEAD * 2) return;
  (d.dead ??= []).push(Math.round((x - d.x) * 10), Math.round((z - d.z) * 10));
}

/** Whether a front has been over (x, z). */
export function devastated(x: number, z: number): boolean {
  for (const d of circles) if (d.reach > 0 && (x - d.x) ** 2 + (z - d.z) ** 2 <= d.reach * d.reach) return true;
  return false;
}

export const devastation = (): readonly Devastation[] => circles;
/** A new game: the land as it was. */
export const clearDevastation = (): void => void ((circles = []), changes++, mended++);
export const restoreDevastation = (all: Devastation[]): void => void ((circles = all.map((d) => ({ ...d }))), changes++, mended++);

/** Those in a saved game, checked one by one (an old save has none). */
export function parseDevastation(v: unknown): Devastation[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((d) => {
    if (!d || ![d.x, d.z, d.r, d.reach].every(Number.isFinite) || d.r <= 0 || d.reach < 0) return [];
    const r = Math.min(d.r, WIDEST);
    const dead = Array.isArray(d.dead) ? d.dead.slice(0, MOST_DEAD * 2) : [];
    return [{ x: d.x, z: d.z, r, reach: Math.min(d.reach, r), ...(dead.length && dead.length % 2 === 0 && dead.every(Number.isInteger) ? { dead } : {}) }];
  }).slice(-MOST_DEVASTATION);
}

/** Every region's, for the saved game: this one's, and what was read of the others'. */
let others: Record<string, Devastation[]> = {};
export function savedWaste(region: string): Record<string, Devastation[]> | undefined {
  const here = circles.filter((d) => d.left === undefined); // (one being put back is as good as gone)
  const { [region]: _here, ...rest } = others, all = { ...rest, ...(here.length ? { [region]: here } : {}) };
  return Object.keys(all).length ? all : undefined;
}
/** Take up a saved game's in `region` (none: the land as it was). */
export function restoreWaste(all: Record<string, Devastation[]> | undefined, region: string): void {
  others = { ...all };
  restoreDevastation(others[region] ?? []);
}

const WELL_PAST = 400; // metres: so that what's round about has been reached as well
/** How many have been over (x, z) and well past it, or have stopped with it inside or not far outside: it changes as
 * one goes, for what's laid out afresh when it does. (A small one never gets well past anywhere.) */
export const passes = (x: number, z: number): number => circles.reduce((n, d) => n + (Math.hypot(x - d.x, z - d.z) <= (d.reach >= d.r ? d.r + WELL_PAST : d.reach - WELL_PAST) ? 1 : 0), 0);

/** How high the rubble lies over the ground at (x, z): the shaders' own sum (WASTE_GLSL), so your feet are on what's drawn. */
export const rubble = (x: number, z: number): number => 0.42 + 0.14 * Math.sin(x * 0.83) * Math.sin(z * 1.07);
let groundAt: (x: number, z: number) => number = () => -Infinity;
/** What the ground is, for how high the rubble stands. */
export const setWasteGround = (ground: (x: number, z: number) => number): void => void (groundAt = ground);
/** The top of what's left of a building at (x, z). */
export const rubbleTop = (x: number, z: number): number => groundAt(x, z) + rubble(x, z);

const data = new Float32Array(MOST_DEVASTATION * 4);
/** For the shaders: each circle's middle, how far its front has got and its radius (or, being put back, less than nought:
 * how much is left to go); undefined with none. */
export function wasteData(): Float32Array | undefined {
  if (!circles.length) return undefined;
  circles.forEach((d, i) => data.set([d.x, d.z, d.reach, d.left === undefined ? d.r : -Math.max(0.001, d.left)], i * 4));
  return data.subarray(0, circles.length * 4);
}

/** What becomes of a thing drawn: pressed flat to rubble, a tree blown over, or ground scorched where it lies. */
export const WASTE = { none: 0, pressed: 1, tree: 2, scorched: 3 } as const;
export type WasteKind = (typeof WASTE)[keyof typeof WASTE];

/**
 * The vertex shaders' part of it (the web game's and the native renderer's), from where a corner is in the world:
 * `wastePlace` where it is now, and `wasteBurnt` how burnt, 0 to 1. Nothing's rebuilt: what's drawn is as it was baked,
 * and what loads later comes in destroyed. The ground's from a window of heights round the camera (waterLook.ts
 * groundWindow), a finer one near, the water's past that; past them both a building's sunk out of sight.
 */
export const WASTE_GLSL = `
uniform vec4 uWaste[${MOST_DEVASTATION}];
uniform int uWasteCount;
uniform highp sampler2D uWasteGround;
uniform vec4 uWasteGroundK;
uniform highp sampler2D uFarGround;
uniform vec4 uFarGroundK;
float wasteHeight(highp sampler2D g, vec4 k, vec2 p) {
  vec2 c = (p - k.xy) * k.z - 0.5;
  if (c.x < 0.0 || c.y < 0.0 || c.x > k.w - 1.0 || c.y > k.w - 1.0) return -10000.0;
  ivec2 i = ivec2(floor(c)), top = ivec2(int(k.w) - 1);
  vec2 f = fract(c);
  return mix(mix(texelFetch(g, i, 0).r, texelFetch(g, min(i + ivec2(1, 0), top), 0).r, f.x),
             mix(texelFetch(g, min(i + ivec2(0, 1), top), 0).r, texelFetch(g, min(i + ivec2(1, 1), top), 0).r, f.x), f.y);
}
// which way is out from the middle, and how many metres behind the front this is (0: not reached)
vec3 wasteFront(vec2 p) {
  vec3 out3 = vec3(1.0, 0.0, 0.0);
  for (int i = 0; i < uWasteCount; ++i) {
    vec2 d = p - uWaste[i].xy;
    float far = length(d), behind = uWaste[i].z - far;
    // (being put back: everywhere at once, its colour first and then up it comes)
    if (behind > 0.0 && uWaste[i].w < 0.0) behind = 180.0 * -uWaste[i].w;
    if (behind > out3.z) out3 = vec3(far > 0.01 ? d / far : vec2(1.0, 0.0), behind);
    // (its edge: once the front's stopped, what's inside is as gone as the rest)
    if (behind > 0.0 && uWaste[i].w > 0.0 && uWaste[i].z >= uWaste[i].w) out3.z = max(out3.z, 1000.0);
  }
  return out3;
}
float wasteBurnt(vec2 p) { return clamp(wasteFront(p).z / 180.0, 0.0, 1.0); }
// a corner at w of something standing at foot (a tree's; else its own place), kind as WASTE
vec3 wastePlace(vec3 w, vec3 foot, int kind) {
  vec3 front = wasteFront(kind == ${WASTE.tree} ? foot.xz : w.xz);
  if (front.z <= 0.0 || kind == ${WASTE.scorched}) return w;
  float gone = clamp(front.z / 120.0, 0.0, 1.0);
  gone *= gone;
  if (kind == ${WASTE.tree}) {
    // over, away from the middle: up goes to out, and out to down
    vec3 d = w - foot, away = vec3(front.x, 0.0, front.y);
    float up = d.y, along = dot(d, away), a = gone * 1.5;
    d += away * (along * (cos(a) - 1.0) + up * sin(a));
    d.y = up * cos(a) - along * sin(a);
    return foot + vec3(d.x, mix(d.y, max(d.y, 0.0) * 0.5 + 0.1, gone), d.z);
  }
  float ground = wasteHeight(uWasteGround, uWasteGroundK, w.xz);
  if (ground < -9000.0) ground = wasteHeight(uFarGround, uFarGroundK, w.xz);
  float lies = ground < -9000.0 ? -9000.0 : ground + 0.42 + 0.14 * sin(w.x * 0.83) * sin(w.z * 1.07);
  w.y = min(w.y, mix(w.y, lies, gone));
  return w;
}
float wasteHash(vec2 p) {
  vec2 c = fract(p * vec2(0.1031, 0.1130));
  c += dot(c, c.yx + 33.33);
  return fract((c.x + c.y) * c.x);
}
float wasteNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wasteHash(i), wasteHash(i + vec2(1.0, 0.0)), f.x), mix(wasteHash(i + vec2(0.0, 1.0)), wasteHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// what colour it is once it's burnt
vec3 wasteColour(vec3 c, vec2 p, int kind, float burnt) {
  float n = kind == ${WASTE.scorched} ? 0.65 * wasteNoise(p * 0.06) + 0.35 * wasteNoise(p * 0.45) : wasteNoise(p * 1.1), grey = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 ash = kind == ${WASTE.tree} ? vec3(0.012) + 0.05 * grey : kind == ${WASTE.scorched} ? vec3(0.034, 0.029, 0.025) * (0.7 + 0.6 * n) + 0.1 * grey : vec3(0.07, 0.064, 0.058) * (0.5 + 1.3 * n) + 0.12 * grey;
  return mix(c, ash, burnt);
}
`;

/** What becomes of a mesh of the world's, by its name. (The native renderer's: app.cpp wasteKind, the same.) */
export function wasteKind(name: string): WasteKind {
  if (/^(vegetation:trees|grove|clutter:)/.test(name)) return WASTE.tree;
  // (a landmark's pieces go by its own name or its model's: landmarks.ts)
  if (/^(buildings|structure|barriers|walls|vegetation|landmark|clockTower|maidOfHarlech)/.test(name)) return WASTE.pressed;
  return /^(tile|backdrop|roads)/.test(name) ? WASTE.scorched : WASTE.none;
}
