import { AIRCRAFT } from "../air/types";
import { type Aircraft, fixedGear, hoversOrFlies } from "../air/flight";
import { engineCount } from "../air/birds";

/**
 * The instruments while you fly, with ERYRI on, the web game's and the native games' alike (Classic keeps
 * air/instruments.ts): a ball with the horizon in it, your speed and height on moving scales either side, the heading
 * over it, throttle, nitrous and climb at the ends, the wheels and how far down the ground is along the bottom, and warnings across
 * the middle. Made once here as a list, first to last, about its own middle in points; each game draws it its own way
 * (flightCanvas.ts, ports/core/src/app.cpp).
 */
export const FLIGHT_BOX = { x: 142, y: 90 };
/** Numbers to a mark: its kind; x, y; then a line's other end and width, a box's width and height, a disc's radius, or a
 * word's height, which of `words` it is and where it's hung from (0 its left, 0.5 its middle, 1 its right); its colour (0xrrggbb), how solid. */
export const FLIGHT_MARK = 8;
export const KIND = { line: 0, box: 1, text: 2, disc: 3 } as const;
export type FlightHud = { marks: Float32Array; words: string[] };

const KNOTS = 1.94384, FEET = 3.28084, DEG = 180 / Math.PI;
const BALL = 52, UP_DOWN = 1.55; // points; and points a degree of pitch
const TAPE = { near: 64, far: 116, half: 54 };
const INK = 0xf2f7fb, DIM = 0xb9c6d1, DARK = 0x0a1018, GOLD = 0xffd44c, GREEN = 0x7fe3a6, RED = 0xff4a3d, AMBER = 0xffb52e, BLUE = 0x5ab3ff, ORANGE = 0xff8c1a, PINK = 0xff7ad9, EARTH = 0x8a5c33;
/** The horizon itself: a white of its own, to be found by. */
const HORIZON = 0xfffffe;

const mix = (a: number, b: number, t: number) => {
  const one = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t) << s;
  return one(16) | one(8) | one(0);
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const POINTS = ["N", "30", "60", "E", "120", "150", "S", "210", "240", "W", "300", "330"];

/** `ground`: how high the ground (or the sea) is under it; `now`: seconds; `waypoint`: the one you've set. */
export function flightHud(a: Aircraft, seen: { ground: number; now: number; waypoint?: { x: number; z: number } }): FlightHud {
  const marks: number[] = [], words: string[] = [], type = AIRCRAFT[a.kind ?? "light"];
  const line = (x0: number, y0: number, x1: number, y1: number, width: number, colour: number, alpha = 1) => marks.push(KIND.line, x0, y0, x1, y1, width, colour, alpha);
  const box = (x: number, y: number, w: number, h: number, colour: number, alpha: number) => void (w > 0 && h > 0 && marks.push(KIND.box, x, y, w, h, 0, colour, alpha));
  const text = (s: string, x: number, y: number, size: number, colour = INK, hung = 0.5, alpha = 1) => marks.push(KIND.text, x, y, size, words.push(s) - 1, hung, colour, alpha);

  const c = Math.cos(a.roll), s = Math.sin(a.roll), horizon = a.pitch * DEG * UP_DOWN;
  const knots = Math.abs(a.speed) * KNOTS, feet = a.y * FEET, over = Math.max(0, a.y - type.gear - seen.ground);
  const flying = !a.grounded, winged = !type.rotorDrag && !(type.hover && a.vtol !== "jet");

  // the ball: sky and earth in bands, each deeper further from the horizon
  marks.push(KIND.disc, 0, 0, BALL + 9, 0, 0, DARK, 0.5);
  const across = (off: number, half: number, width: number, colour: number, alpha = 1) => line(off * s - half * c, off * c + half * s, off * s + half * c, off * c - half * s, width, colour, alpha);
  for (let i = 1 - BALL; i < BALL; i += 2) {
    const from = Math.min(1, Math.abs(i - horizon) / 70);
    across(i, Math.sqrt(BALL * BALL - i * i), 2.4, i < horizon ? mix(0x86bfe6, 0x1b4a80, from) : mix(0x94683c, 0x432b16, from));
  }
  const inside = (off: number, most: number) => (Math.abs(off) < BALL - 3 ? Math.min(most, Math.sqrt(BALL * BALL - off * off) - 1) : 0);
  if (inside(horizon, 1)) across(horizon, inside(horizon, BALL), 1.8, HORIZON);
  const middle = Math.round((a.pitch * DEG) / 5) * 5;
  for (let d = middle - 35; d <= middle + 35; d += 5) {
    const off = horizon - d * UP_DOWN, half = inside(off, d % 10 ? 6 : 13);
    if (!d || !half || Math.abs(d) > 90) continue;
    across(off, half, 1.2, INK, 0.9);
    if (d % 10 === 0 && Math.abs(off) < BALL - 14) for (const side of [-1, 1]) text(String(Math.abs(d)), off * s + side * 20 * c, off * c - side * 20 * s, 7.5, INK, 0.5, 0.9);
  }
  // how far over it is: marks round the top, and a pointer
  for (const d of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const x = Math.sin(d / DEG), y = -Math.cos(d / DEG), far = d % 30 === 0 ? 60 : 57;
    line(x * 53.5, y * 53.5, x * far, y * far, d ? 1.2 : 2, INK, 0.9);
  }
  const steep = Math.abs(a.roll) * DEG > 60 ? AMBER : GOLD, tip = [-s * 52, -c * 52], foot = [-s * 45, -c * 45];
  for (const side of [-4, 0, 4]) line(tip[0], tip[1], foot[0] + side * c, foot[1] - side * s, 2, steep);
  // where it's really going, which isn't always where its nose is
  if (flying && Math.abs(a.speed) > 8) {
    const off = clamp(horizon - Math.atan2(a.climb, Math.abs(a.speed) * Math.cos(a.pitch)) * DEG * UP_DOWN, -44, 44), x = off * s, y = off * c;
    for (let k = 0; k < 8; k++) line(x + Math.cos(k * 0.7854) * 4, y + Math.sin(k * 0.7854) * 4, x + Math.cos((k + 1) * 0.7854) * 4, y + Math.sin((k + 1) * 0.7854) * 4, 1.5, GREEN);
    for (const side of [-1, 1]) line(x + side * 4, y, x + side * 9, y, 1.5, GREEN);
  }
  // the aircraft itself
  for (const [w, colour] of [[4.6, DARK], [2.6, GOLD]]) {
    for (const side of [-1, 1]) line(side * 12, 0, side * 32, 0, w, colour), line(side * 12, 0, side * 12, 5, w, colour);
    line(-1.4, 0, 1.4, 0, w, colour);
  }

  // speed on the left, height on the right: scales that move behind the figure you read
  const fade = (y: number) => clamp((TAPE.half - Math.abs(y)) / 12, 0, 1);
  const tape = (side: 1 | -1, value: number, per: number, step: number, unit: string, extra: (at: (v: number) => number, inner: number) => void) => {
    const left = side < 0 ? -TAPE.far : TAPE.near, w = TAPE.far - TAPE.near, inner = side * TAPE.near, at = (v: number) => (value - v) * per;
    box(left, -TAPE.half, w, TAPE.half * 2, DARK, 0.64);
    extra(at, inner);
    const reach = TAPE.half / per;
    for (let k = Math.ceil((value - reach) / step); k * step <= value + reach; k++) {
      if (side < 0 && k < 0) continue; // (no such speed)
      const y = at(k * step), whole = k % 2 === 0;
      line(inner, y, inner + side * (whole ? 8 : 4.5), y, 1.2, INK, 0.85 * fade(y));
      if (whole) text(String(k * step), inner + side * 12, y, 9, DIM, side < 0 ? 1 : 0, fade(y));
    }
    box(left - 1, -10.5, w + 2, 21, DARK, 0.92);
    line(left - 1, -10.5, left + w + 1, -10.5, 1.2, INK, 0.75);
    line(left - 1, 10.5, left + w + 1, 10.5, 1.2, INK, 0.75);
    text(String(Math.round(value)), left + w / 2, -0.5, 16.5, INK);
    text(unit, left + w / 2, TAPE.half + 6.5, 7.5, DIM);
  };
  tape(-1, knots, 1, 10, "KNOTS", (at, inner) => {
    // (under the red it's a stone; on the ground, the green's where it'll fly)
    if (!winged) return;
    const y = clamp(at(type.stall * KNOTS), -TAPE.half, TAPE.half);
    box(inner - 3, y, 3, TAPE.half - y, RED, 0.9);
    const lift = at(type.liftOff * KNOTS);
    if (a.grounded && Math.abs(lift) < TAPE.half) line(inner, lift, inner - 14, lift, 2.4, GREEN);
  });
  tape(1, feet, 0.2, 50, "FEET", (at) => {
    const y = clamp(at((seen.ground + type.gear) * FEET), -TAPE.half, TAPE.half);
    box(TAPE.near, y, TAPE.far - TAPE.near, TAPE.half - y, EARTH, 0.55);
    if (y > -TAPE.half && y < TAPE.half) line(TAPE.near, y, TAPE.far, y, 1.6, 0xd9a066);
  });

  // at the ends: throttle and nitrous, and how fast it's climbing
  const bar = (x: number, w: number, share: number, colour: number) => (box(x, -TAPE.half, w, TAPE.half * 2, DARK, 0.5), box(x, TAPE.half - TAPE.half * 2 * clamp(share, 0, 1), w, TAPE.half * 2 * clamp(share, 0, 1), colour, 0.95));
  bar(-128, 8, a.throttle, a.throttle > 0.995 ? AMBER : GREEN);
  bar(-137, 5, a.nitrous ?? 1, a.boosting ? ORANGE : BLUE);
  text(`${Math.round(a.throttle * 100)}%`, -127, -TAPE.half - 6.5, 8, INK);
  text("PWR", -127, TAPE.half + 6.5, 7.5, DIM);
  const fpm = Math.round((a.climb * 196.85) / 50) * 50, rise = clamp(Math.sign(a.climb) * Math.sqrt(Math.abs(a.climb) / 40), -1, 1) * TAPE.half; // (finer about level)
  box(120, -TAPE.half, 8, TAPE.half * 2, DARK, 0.5);
  box(120, Math.min(0, -rise), 8, Math.abs(rise), a.climb < 0 ? AMBER : GREEN, 0.95);
  line(118, 0, 130, 0, 1.4, INK);
  text((fpm > 0 ? "+" : "") + fpm, 124, -TAPE.half - 6.5, 8, INK);
  text("FT/MIN", 126, TAPE.half + 6.5, 7.5, DIM);

  // the heading, over it all, and which way your waypoint is
  const heading = (((-a.heading * DEG) % 360) + 360) % 360, wide = 100, turn = 1.5;
  box(-wide, -88, wide * 2, 20, DARK, 0.64);
  for (let k = Math.ceil((heading - wide / turn) / 10); k * 10 <= heading + wide / turn; k++) {
    const x = (k * 10 - heading) * turn, solid = clamp((wide - Math.abs(x)) / 14, 0, 1), d = ((k * 10) % 360 + 360) % 360;
    line(x, -68, x, d % 30 ? -71 : -73.5, 1.2, INK, 0.85 * solid);
    if (d % 30 === 0) text(POINTS[d / 30], x, -80, d % 90 ? 8.5 : 11, d % 90 ? DIM : INK, 0.5, solid);
  }
  if (seen.waypoint) {
    const way = Math.atan2(seen.waypoint.x - a.x, -(seen.waypoint.z - a.z)) * DEG - heading, off = ((((way + 180) % 360) + 360) % 360) - 180, x = clamp(off * turn, -wide + 4, wide - 4);
    for (const side of [-4, 0, 4]) line(x, -72, x + side, -65.5, 2.2, PINK);
  }
  box(-18, -89, 36, 17, DARK, 0.95);
  text(String(Math.round(heading) % 360).padStart(3, "0"), 0, -80.5, 13.5, INK);

  // along the bottom: the wheels, how far down the ground is, and a jump jet's nozzles
  const cells: [string, string, number][] = [
    fixedGear(a) ? ["FIXED GEAR", "", DIM] : a.gearUp ? ["GEAR UP", "G / X", AMBER] : ["GEAR DOWN", "G / X", GREEN],
    [a.grounded ? "ON THE GROUND" : over * FEET < 9950 ? `${Math.round((over * FEET) / 10) * 10} FT OVER GROUND` : "HIGH UP", "", over < 60 && flying ? AMBER : INK],
  ];
  if (hoversOrFlies(a)) cells.push(a.converting ? ["GOING OVER", "U / RB", AMBER] : a.vtol === "jet" ? ["JET", "U / RB", BLUE] : ["HOVER", "U / RB", GREEN]);
  const gap = 4, shares = cells.length > 2 ? [86, 112, 74] : [92, 136], all = shares.reduce((n, w) => n + w + gap, -gap);
  let left = -all / 2;
  cells.forEach(([say, key, colour], i) => {
    const w = shares[i], room = key ? 22 : 0;
    box(left, 71, w, 17, DARK, 0.62);
    box(left, 71, 2.5, 17, colour, 0.95);
    text(say, left + (w - room) / 2 + 1, 79.5, 8.5, INK);
    if (key) text(key, left + w - 3, 79.5, 7, DIM, 1);
    left += w + gap;
  });

  // what'll kill you, across the ball, the worst first
  const engines = engineCount(a), failed = a.failed ?? 0, warn: [string, number][] = [];
  if (flying && a.climb < -6 && over / -a.climb < 4.5) warn.push(["PULL UP", RED]);
  if (flying && a.stalled) warn.push(["STALL", RED]);
  if (a.caught) warn.push(["SNAGGED", RED]);
  if (flying && a.gearUp && !fixedGear(a) && over < 120 && a.climb < -0.5 && a.speed < type.liftOff * 1.8) warn.push(["GEAR IS UP", AMBER]);
  if (failed) warn.push([engines > 1 ? `${Math.min(failed, engines)} OF ${engines} ENGINES OUT` : "ENGINE OUT", AMBER]);
  warn.slice(0, 2).forEach(([say, colour], i) => {
    const lit = (seen.now * 2.2) % 1 < 0.65, w = say.length * 7.2 + 14, y = 17 + i * 17;
    box(-w / 2, y, w, 15, lit ? colour : DARK, 0.92);
    text(say, 0, y + 7.5, 11, lit ? DARK : colour);
  });
  return { marks: new Float32Array(marks), words };
}
