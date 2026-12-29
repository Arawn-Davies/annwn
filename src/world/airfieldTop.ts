import type { DrawnTop } from "./underfoot";
import { inPoly } from "./publicLand";
import type { Airfield } from "./world";

/** How far over the ground an airfield's runways, taxiways and aprons are drawn, metres (main.ts draws them, and the native games' maps have them so). */
export const FIELD_LIFT = { runway: 0.12, taxiway: 0.1, apron: 0.11 };
const CELL = 64;

type Tarmac = Pick<Airfield, "runways" | "taxiways" | "aprons">;

/** Where the airfields' tarmac is: how far over the ground it's drawn at (x, z), metres, or 0 off it. */
export function airfieldTarmac(field: Tarmac | undefined): (x: number, z: number) => number {
  if (!field) return () => 0;
  const near = new Map<string, ((x: number, z: number) => number)[]>();
  const file = (x0: number, z0: number, x1: number, z1: number, lift: (x: number, z: number) => number) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const key = `${i}_${j}`, list = near.get(key);
        if (list) list.push(lift);
        else near.set(key, [lift]);
      }
  };
  for (const [lines, up] of [[field.runways, FIELD_LIFT.runway], [field.taxiways, FIELD_LIFT.taxiway]] as const)
    for (const { points: p, width } of lines)
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]], len = Math.hypot(bx - ax, bz - az), w = width / 2;
        if (len < 0.01) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        file(Math.min(ax, bx) - w, Math.min(az, bz) - w, Math.max(ax, bx) + w, Math.max(az, bz) + w, (x, z) => {
          const t = (x - ax) * ux + (z - az) * uz;
          return t >= 0 && t <= len && Math.abs((z - az) * ux - (x - ax) * uz) <= w ? up : 0;
        });
      }
  for (const a of field.aprons) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i + 1 < a.length; i += 2) (x0 = Math.min(x0, a[i])), (x1 = Math.max(x1, a[i])), (z0 = Math.min(z0, a[i + 1])), (z1 = Math.max(z1, a[i + 1]));
    file(x0, z0, x1, z1, (x, z) => (inPoly(a, x, z) ? FIELD_LIFT.apron : 0));
  }
  return (x, z) => {
    let lift = 0;
    for (const f of near.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`) ?? []) lift = Math.max(lift, f(x, z));
    return lift;
  };
}

/** `top`, and the airfields' tarmac, which is drawn over the ground as the roads are: stood on, not in. */
export function withAirfields(top: DrawnTop | undefined, field: Tarmac | undefined, ground: (x: number, z: number) => number): DrawnTop | undefined {
  if (!field) return top;
  const tarmac = airfieldTarmac(field);
  return (x, z, low, high) => {
    let y = top ? top(x, z, low, high) : NaN;
    const lift = tarmac(x, z);
    if (!lift) return y;
    const at = ground(x, z) + lift;
    if (at >= low && at <= high && !(at <= y)) y = at;
    return y;
  };
}
