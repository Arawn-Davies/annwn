import * as T from "three";
import { type Made, dressJob, makeJob, putOn } from "./avatar";
import type { Appearance } from "./appearance";
import { withApron } from "./apron";
import { lighterMade } from "./lighter";
import { type Likeness, likenessJob } from "./likeness";
import { CROWD, LIGHT, PLAYERS, SHAGGY, crowdLook, lookOf } from "./looks";
import { type Shaggy, shaggyParts } from "./shaggy";
import { type Job, finish } from "../shared/slices";

/**
 * The clothes of the people you pass, made away from the game's own thread. Making one person's takes a script engine
 * two or three seconds on a small computer, so the desktop game runs a second engine for it (ports/core/src/tailor.cpp)
 * and what comes across is only text and bytes: which shapes they are, and their arrays.
 */
export type Sent = { plan: string; arrays: ArrayBuffer[] };
/** Asks for person `id`'s clothes: null while they're still being made, false if nobody's making them. `look`: somebody of
 * their own looks (another player), as JSON, `id` being one nobody else has. */
export type Tailored = (id: number, look?: string) => Sent | null | false;

const KINDS = { f: Float32Array, u: Uint32Array, b: Uint8Array };
type Kind = keyof typeof KINDS;
type Part = { index: number; attributes: [name: string, size: number, kind: Kind, array: number][] };
type Plan = { at: NonNullable<Made["worn"]>["form"]["at"]; parts: Record<string, Part> };

/** Person `id` (looks.ts), dressed for a clear day, a piece at a time: with fewer triangles from LIGHT on. */
export function* clothesJob(id: number): Job<Made> {
  const { who, apron } = lookOf(id), made = yield* makeJob(who, "clear");
  yield;
  if (id < LIGHT) return made;
  if (apron !== undefined && made.worn) made.worn.sheets.cloth = withApron(made.worn.sheets.cloth, who, apron);
  yield;
  return lighterMade(made);
}
/** Everyone's clothes made so far, in the game's own engine: shared by whoever's wearing the same. */
const made = new Map<number, Made>();
/** Person `id`'s clothes, ready to put on: null while they're still being made, undefined if nobody's making them (`keep` them, then). */
export function madeFor(id: number, tailored: Tailored | undefined): Made | null | undefined {
  const had = made.get(id);
  if (had) return had;
  const sent = tailored?.(id);
  if (!sent) return sent === null ? null : undefined;
  return keep(id, madeFrom(sent));
}
export function keep(id: number, one: Made) {
  made.set(id, one);
  return one;
}

/** The great shaggy man, to send. */
export const tailorShaggy = (): Sent => finish(shaggyJob());
function* shaggyJob(): Job<Sent> {
  const arrays: ArrayBuffer[] = [], keep = (a: ArrayLike<number>, as: typeof Float32Array | typeof Uint32Array) => arrays.push(as.from(a as number[]).buffer as ArrayBuffer) - 1;
  const parts = Object.entries(yield* shaggyParts()).map(([name, g]) => [name, keep(g.index!.array, Uint32Array), ...["position", "normal", "color"].map((k) => keep(g.attributes[k].array, Float32Array))]);
  return { plan: JSON.stringify(parts), arrays };
}
export function shaggyFrom({ plan, arrays }: Sent): Shaggy {
  return Object.fromEntries((JSON.parse(plan) as [string, number, number, number, number][]).map(([name, index, ...rest]) => {
    const g = new T.BufferGeometry();
    ["position", "normal", "color"].forEach((k, i) => g.setAttribute(k, new T.BufferAttribute(new Float32Array(arrays[rest[i]]), 3)));
    return [name, g.setIndex(new T.BufferAttribute(new Uint32Array(arrays[index]), 1))];
  }));
}

/** Somebody in the crowd, a piece at a time. */
export function crowdJob(id: number): Job<Likeness> {
  const { who, service } = crowdLook(id);
  return likenessJob(who, service);
}
type Told = { at: Likeness["at"]; poses: number; levels: Part[][]; gun?: { id: NonNullable<Likeness["gun"]>["id"]; shape: Part } };
/** Somebody in the crowd, to send. */
function* tailorCrowd(id: number): Job<Sent> {
  const { at, levels, gun, poses } = yield* crowdJob(id), arrays: ArrayBuffer[] = [poses.buffer as ArrayBuffer];
  const keep = (a: ArrayLike<number> & { buffer: ArrayBufferLike }) => arrays.push(a.buffer as ArrayBuffer) - 1;
  const part = (g: T.BufferGeometry): Part => ({
    index: keep(Uint32Array.from(g.index!.array)),
    attributes: Object.entries(g.attributes).map(([key, { array, itemSize }]) => key === "bone" ? [key, itemSize, "b", keep(Uint8Array.from(array))] : [key, itemSize, "f", keep(Float32Array.from(array))]),
  });
  return { plan: JSON.stringify({ at, poses: 0, levels: levels.map((l) => l.map(part)), gun: gun && { id: gun.id, shape: part(gun.shape) } } satisfies Told), arrays };
}
export function likenessFrom({ plan, arrays }: Sent): Likeness {
  const { at, poses, levels, gun } = JSON.parse(plan) as Told;
  const shape = ({ index, attributes }: Part) => {
    const g = new T.BufferGeometry();
    for (const [key, size, kind, array] of attributes) g.setAttribute(key, new T.BufferAttribute(new KINDS[kind](arrays[array]), size));
    return g.setIndex(new T.BufferAttribute(new Uint32Array(arrays[index]), 1));
  };
  return { at, levels: levels.map((l) => l.map(shape)), gun: gun && { id: gun.id, shape: shape(gun.shape) }, poses: new Float32Array(arrays[poses]) };
}

/** What the second engine's asked for. */
export const tailorFor = (id: number): Sent => finish(tailorJob(id));
/** The same a piece at a time: the desktop game closing leaves it between two of them (cut off in the middle of one, the
 * script engine fell over). */
export function* tailorJob(id: number, look?: string): Job<Sent> {
  if (look) return toSend(yield* makeJob(JSON.parse(look) as Appearance, "clear", true, true, true), "another player");
  if (id === SHAGGY) return yield* shaggyJob();
  if (id >= CROWD) return yield* tailorCrowd(id);
  return toSend(yield* clothesJob(id), `person ${id}`);
}
function toSend({ worn, head, lengths, short }: Made, who: string): Sent {
  // (a skirt's shape is worked out as it hangs, by functions, and those can't be sent: none of the crowd has one)
  if (worn!.hanging.length) throw new Error(`${who} wears something that hangs`);
  const arrays: ArrayBuffer[] = [], parts: Plan["parts"] = {};
  const keep = (array: Float32Array | Uint32Array | Uint8Array) => arrays.push(array.slice().buffer as ArrayBuffer) - 1;
  const { leftShoe, rightShoe, sheets } = worn!;
  for (const [name, g] of Object.entries({ ...sheets, leftShoe, rightShoe, head, lengths, short })) {
    if (!g) continue;
    // whole numbers are sent as the renderer takes them: triangles in 32 bits, bones in 8
    parts[name] = {
      index: keep(Uint32Array.from(g.index!.array)),
      attributes: Object.entries(g.attributes).map(([key, { array, itemSize }]) =>
        key === "skinIndex" ? [key, itemSize, "b", keep(Uint8Array.from(array))] : [key, itemSize, "f", keep(Float32Array.from(array))]),
    };
  }
  return { plan: JSON.stringify({ at: worn!.form.at, parts } satisfies Plan), arrays };
}

/** What `tailorFor` sent, ready to put on (avatar.ts putOn): the arrays it came in, not copies. */
export function madeFrom({ plan, arrays }: Sent): Made {
  const { at, parts } = JSON.parse(plan) as Plan;
  const shape = (name: string) => {
    if (!parts[name]) return undefined;
    const g = new T.BufferGeometry();
    for (const [key, size, kind, array] of parts[name].attributes) g.setAttribute(key, new T.BufferAttribute(new KINDS[kind](arrays[array]), size));
    return g.setIndex(new T.BufferAttribute(new Uint32Array(arrays[parts[name].index]), 1));
  };
  return {
    worn: { form: { at }, hanging: [], sheets: { skin: shape("skin"), cloth: shape("cloth"), woven: shape("woven") }, leftShoe: shape("leftShoe")!, rightShoe: shape("rightShoe")! },
    head: shape("head"), lengths: shape("lengths"), short: shape("short"),
  };
}

let players = 0;
/**
 * Another player's clothes put on them a little at a time, while the game goes on: `step` till it's true. Made by the
 * second engine where there is one, else (or for a skirt, which it can't send) here, a piece at a time.
 */
export function dressPlayer(a: Appearance, tailored: Tailored | undefined, ...groups: T.Group[]): () => "done" | "more" | "waiting" {
  const id = PLAYERS + players++, look = JSON.stringify(a);
  let here: Job | undefined;
  return () => {
    if (!here) {
      const sent = tailored?.(id, look);
      if (sent === null) return "waiting";
      if (sent) return putOn(a, "clear", madeFrom(sent), ...groups), "done";
      here = dressJob(a, "clear", ...groups);
    }
    return here.next().done ? "done" : "more";
  };
}
