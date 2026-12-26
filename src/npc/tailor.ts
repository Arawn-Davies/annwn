import * as T from "three";
import { type Made, makeJob } from "./avatar";
import { pedestrianLook } from "./human";
import { finish } from "../shared/slices";

/**
 * The clothes of the people you pass, made away from the game's own thread. Making one person's takes a script engine
 * two or three seconds on a small computer, so the desktop game runs a second engine for it (ports/core/src/tailor.cpp)
 * and what comes across is only text and bytes: which shapes they are, and their arrays.
 */
export type Sent = { plan: string; arrays: ArrayBuffer[] };
/** Asks for person `id`'s clothes: null while they're still being made, false if nobody's making them. */
export type Tailored = (id: number) => Sent | null | false;

const KINDS = { f: Float32Array, u: Uint32Array, b: Uint8Array };
type Kind = keyof typeof KINDS;
type Part = { index: number; attributes: [name: string, size: number, kind: Kind, array: number][] };
type Plan = { at: NonNullable<Made["worn"]>["form"]["at"]; parts: Record<string, Part> };

/** Person `id` of the crowd (human.ts), dressed for a clear day: what the second engine's asked for. */
export function tailorFor(id: number): Sent {
  const { worn, head, lengths, short } = finish(makeJob(pedestrianLook(id), "clear"));
  // (a skirt's shape is worked out as it hangs, by functions, and those can't be sent: none of the crowd has one)
  if (worn!.hanging.length) throw new Error(`person ${id} wears something that hangs`);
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
