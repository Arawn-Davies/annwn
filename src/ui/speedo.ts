import { type Car, NITRO } from "../player/car";
import { type Tank, motorised } from "../game/fuel";

/**
 * The speedometer, the web game's and the native games' alike: a round dial, its needle, and round its rim how much fuel
 * (left) and nitrous (right) there is. Only discs' worth of strokes and numbers, about its middle, in points (about a pixel
 * on an ordinary screen): each game draws them its own way (speedoCanvas.ts, ports/core/src/app.cpp), over a dark disc.
 */
export const DIAL_RADIUS = 84;
/** Numbers to a stroke: from (x, y), to (x, y), its width, its colour (0xrrggbb), how solid. */
export const DIAL_STROKE = 7;
/** Numbers to a label, centred on its place: the number to write (or MPH, REVERSE), x, y (its middle), how tall, its colour. */
export const DIAL_LABEL = 5;
/** Labels that are words. */
export const MPH_WORD = -1, REVERSE_WORD = -2;

const FROM = (-135 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180; // clockwise from straight up
const MPH = 2.23694, FLAT_OUT = 42.5; // m/s: a stock car's (car.ts POWER and DRAG)
const WHITE = 0xffffff, DIM = 0x59626b, RED = 0xff4a3d, BLUE = 0x5ab3ff, ORANGE = 0xff8c1a, AMBER = 0xffb52e, GREEN = 0x6fd08c;

/** What the dial reads up to, mph: this vehicle flat out on nitrous, rounded up to a whole mark. */
export function dialTop(car: Pick<Car, "tune" | "topSpeed">): number {
  const top = (car.topSpeed !== undefined ? car.topSpeed * 1.5 : FLAT_OUT * Math.cbrt((car.tune ?? 1) * NITRO)) * MPH;
  return top <= 60 ? Math.max(20, Math.ceil(top / 10) * 10) : Math.min(400, Math.ceil(top / 20) * 20);
}
/** The numbers written round it are this far apart: seven to eleven of them. */
const stepOf = (top: number) => (top <= 30 ? 5 : top <= 60 ? 10 : top <= 200 ? 20 : 40);

const on = (r: number, a: number): [number, number] => [Math.sin(a) * r, -Math.cos(a) * r];
function arc(out: number[], r: number, from: number, to: number, width: number, colour: number, alpha: number): void {
  const n = Math.max(1, Math.ceil(Math.abs(to - from) / 0.12));
  for (let i = 0; i < n; i++) out.push(...on(r, from + ((to - from) * i) / n), ...on(r, from + ((to - from) * (i + 1)) / n), width, colour, alpha);
}

// (the face, the same till you're in something faster)
let face: { top: number; strokes: number[]; labels: number[] } | undefined;
function faceOf(top: number): { top: number; strokes: number[]; labels: number[] } {
  if (face?.top === top) return face;
  const strokes: number[] = [], labels: number[] = [], step = stepOf(top), at = (v: number) => FROM + (SWEEP * v) / top;
  arc(strokes, 70, FROM, FROM + SWEEP, 4, DIM, 0.8);
  for (let v = 0; v <= top; v += step / 2) {
    const whole = v % step === 0, a = at(v);
    strokes.push(...on(whole ? 59 : 63, a), ...on(68, a), whole ? 2.5 : 1.5, v >= top * 0.85 ? RED : WHITE, whole ? 1 : 0.6);
    if (whole) labels.push(v, ...on(48, a), 11, v >= top * 0.85 ? RED : 0xd5dbe0);
  }
  return (face = { top, strokes, labels });
}

export type Dial = { strokes: Float32Array; labels: Float32Array };

export function speedo(car: Pick<Car, "speed" | "slip" | "tune" | "topSpeed" | "nitrous" | "boosting"> & Tank): Dial {
  const top = dialTop(car), mph = Math.hypot(car.speed, car.slip) * MPH, base = faceOf(top), strokes = base.strokes.slice(), labels = base.labels.slice();
  const share = Math.min(1, mph / top), a = FROM + SWEEP * share;
  if (share > 0.004) arc(strokes, 70, FROM, a, 4, share >= 0.85 ? RED : WHITE, 1);
  // round the rim, from the bottom up: fuel on the left, nitrous on the right
  const bar = (side: 1 | -1, left: number, colour: number) => {
    const low = side * 2.3, high = side * 0.75;
    arc(strokes, 79, low, high, 4, DIM, 0.6);
    if (left > 0.004) arc(strokes, 79, low, low + (high - low) * Math.min(1, left), 4, colour, 1);
  };
  if (motorised(car)) {
    const fuel = car.unlimitedFuel ? 1 : (car.fuel ?? 1);
    bar(-1, fuel, fuel <= 0.1 ? RED : fuel <= 0.25 ? AMBER : GREEN);
  }
  bar(1, car.nitrous ?? 1, car.boosting ? ORANGE : BLUE);
  // the needle, short of the middle, where the speed's written
  strokes.push(...on(30, a), ...on(66, a), 3, 0xff6a3d, 1);
  labels.push(Math.round(mph), 0, 4, 30, WHITE, MPH_WORD, 0, 25, 11, 0xd5dbe0);
  if (car.speed < -0.3) labels.push(REVERSE_WORD, 0, 52, 16, RED);
  return { strokes: new Float32Array(strokes), labels: new Float32Array(labels) };
}
