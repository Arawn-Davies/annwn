/**
 * What's become of the world everyone on a server's in, the same for all of them and for whoever comes later: what's been
 * laid waste, brought down, broken and set alight; what's been picked up; and what's been left about. The server keeps a
 * list of it all, each thing by its name with what's last been said of it (server/together.ts); here's a game's side of
 * that. What each kind of thing means, and does, is lastingDamage.ts's and leftAbout.ts's.
 *
 * Every half second a game's asked what's changed in it (`news`), and tells the server; and what the others have changed
 * is `put` here once you're near enough to it for it to be there.
 */
export type Value = unknown;
export type Kind = {
  /** What's changed here since it was last asked: each by its own name, with what's to be said of it (null: nothing now),
   * and how many seconds ago, if it wasn't just now. */
  news(): [id: string, value: Value, ago?: number][];
  /** Another's: done here (or not worth doing): true; false to be asked again later. `ago`: seconds since it happened. */
  put(id: string, value: Value, ago: number): boolean;
  /** Where in the value its place is (x and z), and how near it you've to be, in metres, for it to be put. With no
   * `within`: wherever you are. With no `place` it's known only by its name, which is only good on its own map. */
  place?: readonly [x: number, z: number];
  within?: number;
  /** You've joined others whose world it is: what you'd done to your own (in a saved game) goes. */
  forget?(): void;
};
type Thing = { v: Value; /** When, by this game's clock. */ at: number; done: boolean; map: string; kind: string; name: string; /** Not to be tried again till then. */ wait: number };
/** What's sent, and what's answered. */
export type Told = { id: string; n: number; tell?: [string, Value, number][]; old?: [string, Value, number][] };
type Heard = { id?: unknown; n?: unknown; bare?: unknown; c?: unknown };

const EACH = 0.5; // seconds between looks
const TELLS = 60; // at once: as many as the server takes
const AGAIN = 3; // seconds till one that couldn't be put (what it was done to isn't loaded) is tried again
const MOST = 6000; // things known of
const PUTS = 12; // things put in one go, so that joining a long-played world isn't one long frame
const same = (a: Value, b: Value) => JSON.stringify(a) === JSON.stringify(b);

export function createSharedWorld(o: {
  /** The map being played, and the kinds of thing there are; undefined while there's no game. */
  game: () => { map: string; you: { x: number; z: number }; kinds: Record<string, Kind> } | undefined;
  /** Where another map's metres are on this one, or undefined if it isn't joined on to it. */
  placeOf?: (map: string) => { x: number; z: number } | undefined;
}) {
  const things = new Map<string, Thing>();
  let clock = 0, next = 0, id = "", n = 0, was: Record<string, Kind> | undefined, map = "", away = true;
  const keys = new Map<string, string>(); // (by kind and name, on whichever map it was first told of)
  const telling = new Map<string, "tell" | "old">(), sent = new Map<string, "tell" | "old">();
  const set = (key: string, v: Value, at: number, done: boolean) => {
    const had = things.get(key);
    if (had) return void Object.assign(had, { v, at, done, wait: 0 });
    const bar = key.indexOf("|"), k = key.indexOf(":", bar);
    if (bar < 0 || k < 0) return;
    const t = { v, at, done, map: key.slice(0, bar), kind: key.slice(bar + 1, k), name: key.slice(k + 1), wait: 0 };
    things.set(key, t);
    keys.set(`${t.kind}:${t.name}`, key);
    if (things.size > MOST) things.delete(things.keys().next().value!);
  };
  /** A value whose place is on another map, on this one (or, `back`, the other way). */
  const moved = (k: Kind, v: Value, by: { x: number; z: number }, back = 1): Value =>
    k.place && Array.isArray(v) && (by.x || by.z) ? v.map((x, i) => (typeof x !== "number" ? x : i === k.place![0] ? x + by.x * back : i === k.place![1] ? x + by.z * back : x)) : v;
  const placeOf = (on: string) => (on === map ? { x: 0, z: 0 } : o.placeOf?.(on));
  return {
    /** What's to be said to the server along with the rest; undefined with no game. */
    out(): Told | undefined {
      if (!o.game()) return undefined;
      const tell: Told["tell"] = [], old: Told["old"] = [];
      sent.clear();
      if (id)
        for (const [key, how] of telling) {
          if (tell.length + old.length >= TELLS) break;
          const t = things.get(key);
          sent.set(key, how);
          telling.delete(key);
          if (t) (how === "tell" ? tell : old).push([key, t.v, Math.round((clock - t.at) * 10) / 10]);
        }
      return { id, n, ...(tell.length ? { tell } : {}), ...(old.length ? { old } : {}) };
    },
    /** You've gone to the title: the world goes on without you. */
    left: () => void (away = true),
    /** The server hasn't answered: what was being said's to be said again. */
    unheard() {
      for (const [key, how] of sent) if (!telling.has(key)) telling.set(key, how);
      sent.clear();
    },
    /** What it answered. */
    heard(raw: unknown) {
      const a = raw as Heard | undefined, g = o.game();
      if (a && typeof a === "object" && typeof a.id === "string" && Array.isArray(a.c)) {
        if (a.id !== id) {
          // a world that's new to this game. (The server's been started again, or it's nobody's yet: what's known of it here
          // is told to it. Otherwise it's theirs, and what you'd done to your own is let go)
          const mine = (!!id && !away) || a.bare === true;
          this.unheard();
          if (mine) for (const [key, t] of things) t.v !== null && !telling.has(key) && telling.set(key, "old");
          else {
            things.clear();
            keys.clear();
            telling.clear();
            for (const k of Object.values(g?.kinds ?? {})) k.news(), k.forget?.();
          }
          id = a.id;
        }
        away = false;
        sent.clear();
        if (typeof a.n === "number") n = a.n;
        for (const c of a.c) {
          if (!Array.isArray(c) || typeof c[0] !== "string") continue;
          const [key, v, ago] = c as [string, Value, unknown], had = things.get(key);
          // (changed here since: what's been said of it is from before)
          if (telling.has(key) || (had && same(had.v, v))) continue;
          set(key, v, clock - (typeof ago === "number" && ago >= 0 ? ago : 0), false);
        }
        next = Math.min(next, clock);
      } else sent.clear();
    },
    /** What's changed here told, and what the others have done put here. */
    step(dt: number) {
      clock += dt;
      if (clock < next) return;
      next = clock + EACH;
      const g = o.game();
      if (!g) return;
      if (g.kinds !== was || g.map !== map) {
        // (another game begun, or this one's town made again: nothing's been done to it yet)
        was = g.kinds;
        map = g.map;
        for (const t of things.values()) t.done = false;
      }
      for (const [kind, k] of Object.entries(g.kinds))
        for (const [name, v, ago = 0] of k.news()) {
          const key = keys.get(`${kind}:${name}`) ?? `${map}|${kind}:${name}`, had = things.get(key), to = had && had.map !== map ? placeOf(had.map) : undefined;
          const said = to ? moved(k, v, to, -1) : v;
          if (had ? same(had.v, said) : v === null) continue;
          set(key, said, clock - ago, true);
          telling.set(key, "tell");
        }
      let puts = 0;
      for (const t of things.values()) {
        if (t.done || clock < t.wait) continue;
        const k = Object.hasOwn(g.kinds, t.kind) ? g.kinds[t.kind] : undefined, to = placeOf(t.map);
        if (!k || !to || (t.map !== map && !k.place)) continue;
        let v = t.v;
        if (k.place && v !== null) {
          const x = Array.isArray(v) ? (v[k.place[0]] as number) + to.x : NaN, z = Array.isArray(v) ? (v[k.place[1]] as number) + to.z : NaN;
          if (!Number.isFinite(x) || !Number.isFinite(z)) {
            t.done = true; // (nonsense)
            continue;
          }
          if (Math.hypot(x - g.you.x, z - g.you.z) > (k.within ?? Infinity)) continue;
          v = moved(k, v, to);
        }
        if (!(t.done = k.put(t.name, v, clock - t.at))) t.wait = clock + AGAIN;
        if (++puts >= PUTS) {
          next = clock; // (and the rest of them next time)
          break;
        }
      }
    },
    /** What's known of one, and how many are. */
    value: (kind: string, name: string): Value => things.get(keys.get(`${kind}:${name}`) ?? "")?.v,
    count: () => things.size,
  };
}
export type SharedWorld = ReturnType<typeof createSharedWorld>;

/** `v` as `n` numbers, or undefined if it isn't. */
export const numbers = (v: Value, n: number): number[] | undefined => (Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Math.abs(x) < 1e8) ? (v as number[]) : undefined);
export const round = (v: number, by = 100): number => Math.round(v * by) / by;
/** A name for something new, that no other game will give. */
export const newName = (): string => Math.floor(Math.random() * 2 ** 40).toString(36);
/** A place as a name: to the centimetre. */
export const placeName = (x: number, z: number): string => `${Math.round(x * 100)}.${Math.round(z * 100)}`;
