// Who's playing, and what they've said: each game says how its player is and is told how the rest are (the games' side
// of it is src/shared/together.ts). And what's become of the world they're all in: what's been knocked down, broken, left
// about or taken, for whoever comes later (src/shared/sharedWorld.ts knows what each means; here it's a name and what's
// said of it). It's forgotten when the server stops, or a while after the last of them has gone.

type Player = { name: string; /** What they're called: that, unless they've said otherwise. */ called: string; /** Which to come, counting from the first. */ came: number; heard: number; t: number; s: object; v: number; look?: object };
type Day = { time: number; sky: unknown[]; n: number };
type Asked = { bye?: unknown; name?: unknown; day?: Partial<Record<keyof Day | "lead", unknown>>; world?: { id?: unknown; n?: unknown; tell?: unknown; old?: unknown }; id?: unknown; t?: unknown; s?: unknown; v?: unknown; look?: unknown; want?: unknown; say?: unknown; after?: unknown };

/** The most a game says at once, bytes. */
export const SAYS_MOST = 48 * 1024;
const GONE = 8_000; // milliseconds without a word, and they've gone
const GAMES = 64; // at once
const KEPT = 100; // the last things said
const LINES = 5; // the most said at once
const WORLD_MOST = 6000; // things known of the world
const WORLD_IDLE = 600_000; // milliseconds with nobody here, and it's as it was
const WORLD_SAYS = 40 * 1024; // bytes of it told at once
const VALUE_MOST = 400, TELLS = 60; // bytes said of a thing, and things said at once
const MINUTE = 2000; // milliseconds: one of the game's (src/world/sky.ts)

export function together(now: () => number = Date.now) {
  const players = new Map<string, Player>();
  const said: { by: string; /** To one of them, and nobody else. */ to?: string; line: [number, string, string] | [number, string, string, true] }[] = [];
  let last = 0, come = 0;
  // the time of day in the game's minutes, and the weather: whoever's here by themselves has their own, and then it's
  // everyone's. The time goes on by itself, the weather as it does in the game of whoever's been here longest, till
  // someone changes either (`lead`; `n` counts them, so what's sent by a game that hasn't heard yet is let go)
  let day: (Day & { at: number }) | undefined;
  // what's become of the world: each thing by its name, and the number of what was last said of it (the latest last)
  let world = { id: "", n: 0, things: new Map<string, { n: number; v: unknown; at: number }>() }, worlds = 0, lastHere = -Infinity;
  const tellWorld = (list: unknown, at: number, old: boolean) => {
    if (!Array.isArray(list)) return;
    for (const c of list.slice(0, TELLS)) {
      if (!Array.isArray(c) || typeof c[0] !== "string" || !/^[^\p{C}"\\]{3,100}$/u.test(c[0]) || (JSON.stringify(c[1]) ?? "").length > VALUE_MOST) continue;
      const [key, v] = c as [string, unknown], ago = typeof c[2] === "number" && c[2] >= 0 ? Math.min(1e6, c[2]) : 0;
      // (what a game knew of before: only if nobody's said since)
      if (old && world.things.has(key)) continue;
      world.things.delete(key);
      world.things.set(key, { n: ++world.n, v: v ?? null, at: at - ago * 1000 });
      if (world.things.size > WORLD_MOST) world.things.delete(world.things.keys().next().value!);
    }
  };
  /** What a game that's heard up to `n` of world `id` hasn't been told, the oldest first; undefined: nothing. */
  const newsOf = (id: unknown, n: unknown, at: number) => {
    const since = id === world.id && typeof n === "number" ? n : 0;
    if (id === world.id && since >= world.n) return undefined;
    const c: [string, unknown, number][] = [];
    let size = 0, to = since;
    for (const [key, w] of world.things) {
      if (w.n <= since) continue;
      if ((size += key.length + JSON.stringify(w.v).length + 12) > WORLD_SAYS) break;
      c.push([key, w.v, Math.round((at - w.at) / 100) / 10]);
      to = w.n;
    }
    return { id: world.id, n: size > WORLD_SAYS ? to : world.n, ...(world.things.size ? {} : { bare: true }), c };
  };
  return {
    /** `name`'s game has said `text`: what to answer, or undefined if it isn't what a game says. */
    hear(name: string, text: string): string | undefined {
      let a: Asked;
      try {
        a = JSON.parse(text) as Asked;
      } catch {
        return undefined;
      }
      if (!a || typeof a !== "object" || typeof a.id !== "string" || !/^[a-z0-9]{1,16}$/.test(a.id) ) return undefined;
      const at = now(), key = `${name}/${a.id}`; // (nobody can say they're someone else's game)
      if (a.bye === true) return players.delete(key), "{}";
      if (typeof a.t !== "number" || !a.s || typeof a.s !== "object") return undefined;
      for (const [k, p] of players) if (at - p.heard > GONE) players.delete(k);
      const had = players.get(key);
      if (!had && players.size >= GAMES) return undefined;
      const d = a.day, first = !players.size || players.keys().next().value === key;
      if (d && typeof d === "object" && typeof d.time === "number" && d.time >= 0 && d.time < 1e9 && Array.isArray(d.sky) && JSON.stringify(d.sky).length < 200) {
        if (!day || d.lead === true || !players.size || (had && players.size === 1)) day = { time: d.time, sky: d.sky, n: (day?.n ?? 0) + (d.lead === true ? 1 : 0), at };
        else if (first && d.n === day.n) day.sky = d.sky;
      }
      if (!world.id || (!players.size && at - lastHere > WORLD_IDLE)) world = { id: `${Math.floor(at).toString(36)}.${++worlds}`, n: 0, things: new Map() };
      lastHere = at;
      const w = a.world && typeof a.world === "object" ? a.world : {};
      // (told what's happened to another world, from before this server started or after everyone had gone: what it knew of
      // it comes separately, once it's been told this one's new)
      if (w.id === world.id) tellWorld(w.tell, at, false), tellWorld(w.old, at, true);
      const look = a.look && typeof a.look === "object" ? a.look : had?.look;
      // (nobody's called what someone else is: the second to ask has a 2 after it)
      const asked = typeof a.name === "string" ? a.name.replace(/[\p{C}\s:<>]+/gu, " ").trim().slice(0, 20).trim() : "";
      const taken = new Set([...players].filter(([k]) => k !== key).map(([, p]) => p.called.toLowerCase()));
      let called = asked || name;
      for (let n = 2; taken.has(called.toLowerCase()); n++) called = `${asked || name} ${n}`;
      players.set(key, { name, called, came: had?.came ?? ++come, heard: at, t: a.t, s: a.s, v: Number(a.v) || 0, look });
      if (Array.isArray(a.say))
        for (const line of a.say.slice(0, LINES)) {
          const alone = line && typeof line === "object" ? (line as { to?: unknown; text?: unknown }) : undefined, text = alone ? alone.text : line;
          if (typeof text !== "string" || !text.trim() || (alone && (typeof alone.to !== "string" || !players.has(alone.to)))) continue;
          const words = text.trim().replace(/\p{Cc}/gu, " ").slice(0, 256);
          said.push(alone ? { by: key, to: alone.to as string, line: [++last, called, words, true] } : { by: key, line: [++last, called, words] });
          if (said.length > KEPT) said.shift();
        }
      const after = typeof a.after === "number" ? a.after : -1, want = Array.isArray(a.want) ? a.want : [];
      const others = [...players].filter(([k]) => k !== key).map(([k, p]) => ({ id: k, name: p.called, came: p.came, t: p.t, s: p.s, v: p.look ? p.v : 0, ...(want.includes(k) && p.look ? { look: p.look } : {}) }));
      // (from the server's start for one that's just come: nothing said before; what's said by itself isn't told back.
      // A number higher than any is another server's, from before this one started)
      const since = after > last ? 0 : after;
      const news = newsOf(w.id, w.n, at);
      return JSON.stringify({ you: called, me: key, came: players.get(key)!.came, ...(look ? {} : { lookless: true }), last, others, ...(day ? { day: { time: day.time + (at - day.at) / MINUTE, sky: day.sky, n: day.n, ...(first ? { first } : {}) } } : {}), ...(after >= 0 ? { said: said.filter(({ by, to, line }) => line[0] > since && by !== key && (to === undefined || to === key)).map(({ line }) => line) } : {}), ...(news && a.world ? { world: { ...news, ...(news.bare && players.size > 1 ? { bare: false } : {}) } } : {}) });
    },
    here: () => [...players.values()].filter((p) => now() - p.heard <= GONE).map((p) => p.called),
  };
}
