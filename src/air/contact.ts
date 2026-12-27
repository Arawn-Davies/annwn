import { type ObstacleIndex, STEP_UP, type Span, type Spans, eachNear, pushOut } from "../world/obstacles";
import { heightOn } from "../world/roofs";
import { type Aircraft, attitude } from "./flight";
import { AIRCRAFT, type AircraftKind } from "./types";

/** Where an aircraft is, and which way it lies. */
export type Flown = Pick<Aircraft, "x" | "y" | "z" | "heading" | "pitch" | "roll" | "q">;
export const flown = (a: Aircraft): Flown => ({ x: a.x, y: a.y, z: a.z, heading: a.heading, pitch: a.pitch, roll: a.roll, q: a.q });

/** Something solid standing about, up to `top`: `r` round (x, z), and as far as (dx, dz) from it either way (a car's
 * length, a parked aircraft's fuselage). */
export type Body = { x: number; z: number; dx?: number; dz?: number; r: number; top: number };
/** From the nearest of a body's middle line to (x, z). */
const fromBody = (b: Body, x: number, z: number): { x: number; z: number } => {
  const dx = b.dx ?? 0, dz = b.dz ?? 0, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(-1, Math.min(1, ((x - b.x) * dx + (z - b.z) * dz) / l2)) : 0;
  return { x: x - b.x - dx * t, z: z - b.z - dz * t };
};
/** How far a circle of `radius` at (x, z) must move to be clear of `b`, or undefined if it is. */
const offBody = (b: Body, x: number, z: number, radius: number): { x: number; z: number } | undefined => {
  const by = fromBody(b, x, z), d = Math.hypot(by.x, by.z), need = radius + b.r;
  if (d >= need) return undefined;
  if (d > 1e-6) return { x: by.x * (need / d - 1), z: by.z * (need / d - 1) };
  const l = Math.hypot(b.dx ?? 0, b.dz ?? 0); // (dead on its middle line: out sideways)
  return l ? { x: ((b.dz ?? 0) / l) * need, z: (-(b.dx ?? 0) / l) * need } : { x: need, z: 0 };
};

/** What an aircraft met: where it's stopped, how much of its speed it keeps (sliding along a wall), and whether it came
 * down on something (a roof) or up under it. */
export type Contact = Flown & { kept: number; flat: boolean };

type Part = { x: number; y: number; z: number; r: number };
/** An aircraft's body from its middle, as circles along its fuselage, and its wings (or its rotor's sweep). */
function partsOf(a: Pick<Aircraft, "kind">, at: Flown): Part[] {
  const { length, span } = AIRCRAFT[a.kind ?? "light"], r = girth(a), parts: Part[] = [];
  const { forward: f, up: u } = attitude(at as Aircraft);
  const across = { x: f.y * u.z - f.z * u.y, y: f.z * u.x - f.x * u.z, z: f.x * u.y - f.y * u.x };
  const row = (way: { x: number; y: number; z: number }, from: number, to: number) => {
    const n = Math.max(1, Math.ceil((to - from) / (2 * r)));
    for (let i = 0; i <= n; i++) {
      const d = from + ((to - from) * i) / n;
      parts.push({ x: way.x * d, y: way.y * d, z: way.z * d, r });
    }
  };
  row(f, r - length / 2, length / 2 - r);
  row(across, r - span / 2, -r);
  row(across, r, span / 2 - r);
  return parts;
}

const girth = (a: Pick<Aircraft, "kind">) => Math.max(1, AIRCRAFT[a.kind ?? "light"].length * 0.055);
/** A parked aircraft as something solid: its fuselage (you can walk under its wings). */
export const planeSolid = (a: Aircraft): Body => {
  const r = girth(a), l = AIRCRAFT[a.kind ?? "light"].length / 2 - r;
  return { x: a.x, z: a.z, dx: -Math.sin(a.heading) * l, dz: -Math.cos(a.heading) * l, r, top: a.y + r };
};
/** A car standing there: `ends` its nose and tail from its middle, if it's a long one. */
export const carSolid = (c: { x: number; y: number; z: number; heading: number; radius?: number; ends?: number }, radius: number): Body =>
  ({ x: c.x, z: c.z, dx: -Math.sin(c.heading) * (c.ends ?? 0), dz: -Math.cos(c.heading) * (c.ends ?? 0), r: c.radius ?? radius, top: c.y + 1.5 });

/** (x, z), `radius` wide, pushed clear of the bodies whose tops are over `feet`. */
export function clearOfBodies(p: { x: number; z: number }, radius: number, feet: number, bodies: Body[]): { x: number; z: number } {
  for (const b of bodies) {
    const by = feet < b.top && offBody(b, p.x, p.z, radius);
    if (by) p = { x: p.x + by.x, z: p.z + by.z };
  }
  return p;
}

/** A footprint in reach: the box round it, and how tall it is. */
type Near = { f: number[]; x0: number; z0: number; x1: number; z1: number; span: Span };
type Solids = {
  /** What a part could touch, its aircraft's middle anywhere from (x0, z0) to (x1, z1): only that is looked at after. */
  about(parts: Part[], x0: number, z0: number, x1: number, z1: number): Near[][];
  /** How far a part must move, its aircraft's middle at (x, y, z), to be clear of the first thing it's in; undefined if it is. */
  push(p: Part, near: Near[], x: number, y: number, z: number, r?: number): { x: number; z: number } | undefined;
};
/** What's solid for an aircraft of `kind` with its middle in (x0, z0)-(x1, z1), no part of it under `lowest`; undefined: nothing. */
function solidsAbout(kind: AircraftKind, x0: number, z0: number, x1: number, z1: number, lowest: number, index: ObstacleIndex | undefined, spans: Spans, bodies: Body[]): Solids | undefined {
  const reach = Math.max(AIRCRAFT[kind].length, AIRCRAFT[kind].span) / 2 + 2, belly = STEP_UP - AIRCRAFT[kind].gear; // (from its middle to what rolls over a step)
  lowest += belly; x0 -= reach; z0 -= reach; x1 += reach; z1 += reach;
  const all: Near[] = [];
  if (index)
    eachNear(index, x0, z0, x1, z1, new Set(), (f) => {
      const span = spans.get(f);
      if (!span || span.top <= lowest) return;
      const n: Near = { f, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, span };
      for (let i = 0; i < f.length; i += 2) {
        if (f[i] < n.x0) n.x0 = f[i];
        if (f[i] > n.x1) n.x1 = f[i];
        if (f[i + 1] < n.z0) n.z0 = f[i + 1];
        if (f[i + 1] > n.z1) n.z1 = f[i + 1];
      }
      if (n.x1 > x0 && n.x0 < x1 && n.z1 > z0 && n.z0 < z1) all.push(n);
    });
  const others = bodies.filter((b) => {
    const wide = b.r + Math.abs(b.dx ?? 0), deep = b.r + Math.abs(b.dz ?? 0);
    return b.top > lowest && b.x > x0 - wide && b.x < x1 + wide && b.z > z0 - deep && b.z < z1 + deep;
  });
  if (!all.length && !others.length) return undefined;
  return {
    about: (parts, ax0, az0, ax1, az1) =>
      parts.map((p) => all.filter((n) => n.x1 > ax0 + p.x - p.r && n.x0 < ax1 + p.x + p.r && n.z1 > az0 + p.z - p.r && n.z0 < az1 + p.z + p.r)),
    push(p, near, x, y, z, r = p.r) {
      x += p.x; y += p.y; z += p.z;
      for (const n of near) {
        if (x <= n.x0 - r || x >= n.x1 + r || z <= n.z0 - r || z >= n.z1 + r || y + 1 <= n.span.bottom || y + belly >= n.span.top) continue;
        const out = pushOut(x, z, r, n.f);
        if (out && y + belly < heightOn(n.f, x, z, n.span.top)) return { x: out.x - x, z: out.z - z };
      }
      for (const b of others) {
        const by = y + belly < b.top && offBody(b, x, z, r);
        if (by) return by;
      }
      return undefined;
    },
  };
}
const lowestOf = (parts: Part[]) => Math.min(...parts.map((p) => p.y));

/** Whether an aircraft fits where it is, all of it clear of the buildings and of `bodies`. */
export function airClear(a: Aircraft, index: ObstacleIndex | undefined, spans: Spans, bodies: Body[] = []): boolean {
  const parts = partsOf(a, a), solids = solidsAbout(a.kind ?? "light", a.x, a.z, a.x, a.z, a.y + lowestOf(parts), index, spans, bodies);
  if (!solids) return true;
  const near = solids.about(parts, a.x, a.z, a.x, a.z);
  return parts.every((p, i) => !solids.push(p, near[i], a.x, a.y, a.z));
}

/**
 * What an aircraft met on its way from `was` to where it is now, all of it (nose, tail and wings) and all the way (in
 * steps too short to miss a wall): a building or the castle, below its roof, or one of `bodies`. It's stopped short,
 * sliding along what it can. Fences, hedges and trees don't count. One that was in something already (put there, or the
 * town only now loaded round it) is free to leave.
 */
export function airContact(a: Aircraft, was: Flown, index: ObstacleIndex | undefined, spans: Spans, bodies: Body[] = []): Contact | undefined {
  type At = { x: number; y: number; z: number };
  type Shape = { parts: Part[]; near: Near[][] };
  const dx = a.x - was.x, dy = a.y - was.y, dz = a.z - was.z, far2 = dx * dx + dz * dz, far = Math.sqrt(far2);
  const now = partsOf(a, a), then = partsOf(a, was);
  const x0 = Math.min(was.x, a.x), z0 = Math.min(was.z, a.z), x1 = Math.max(was.x, a.x), z1 = Math.max(was.z, a.z);
  const solids = solidsAbout(a.kind ?? "light", x0, z0, x1, z1, Math.min(was.y, a.y) + Math.min(lowestOf(now), lowestOf(then)), index, spans, bodies);
  if (!solids) return undefined;
  const slack = far + 1; // (sliding along a wall takes it aside of where it was going, by no more than it had to go)
  const shape = (parts: Part[]): Shape => ({ parts, near: solids.about(parts, x0 - slack, z0 - slack, x1 + slack, z1 + slack) });
  const clear = ({ parts, near }: Shape, at: At) => parts.every((p, i) => !solids.push(p, near[i], at.x, at.y, at.z, p.r * 0.98));
  /** Eased clear of what it's touching, if a nudge no longer than `most` does it. */
  const eased = (body: Shape, at: At, most: number): At | undefined => {
    const to = { ...at };
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < body.parts.length; i++) {
        const by = solids.push(body.parts[i], body.near[i], to.x, to.y, to.z);
        if (!by) continue;
        to.x += by.x;
        to.z += by.z;
        if (Math.hypot(to.x - at.x, to.z - at.z) > most) return undefined;
      }
      if (clear(body, to)) return to;
    }
    return undefined;
  };

  const before = shape(then);
  if (!clear(before, was)) return undefined;
  let body = shape(now), at: At = { x: was.x, y: was.y, z: was.z }, wall = false, flat = false, lies: Flown = a;
  // turned (or tipped) into something: eased off it, else not turned
  if (!clear(body, at)) {
    wall = true;
    const off = eased(body, at, 1);
    if (off) at = off;
    else (body = before), (lies = was);
  }
  const steps = Math.max(1, Math.ceil(Math.hypot(far, dy) / (now[0].r * 0.6))), stride = far / steps;
  for (let k = 0; k < steps; k++) {
    const stood = at;
    // down (or up) first: onto a roof it goes no further that way
    const up = { ...at, y: at.y + dy / steps };
    if (clear(body, up)) at = up;
    else flat = true;
    const on = { ...at, x: at.x + dx / steps, z: at.z + dz / steps };
    if (clear(body, on)) at = on;
    else {
      wall = true;
      at = eased(body, on, stride * 1.5 + 0.05) ?? at;
    }
    if (at === stood) break; // (stopped dead: the rest of the way's no different)
  }
  if (!wall && !flat) return undefined;
  const made = far2 > 1e-9 ? ((at.x - was.x) * dx + (at.z - was.z) * dz) / far2 : 1;
  return { ...at, heading: lies.heading, pitch: lies.pitch, roll: lies.roll, q: lies.q, kept: wall ? Math.min(1, Math.max(0, made)) : 1, flat };
}
