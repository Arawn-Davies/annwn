// Who's playing, and what they've said: each game says how its player is and is told how the rest are (the games' side
// of it is src/shared/together.ts). Nothing's kept: it's all forgotten when the server stops.

type Player = { name: string; heard: number; t: number; s: object; v: number; look?: object };
type Day = { time: number; sky: unknown[]; n: number };
type Asked = { day?: Partial<Record<keyof Day | "lead", unknown>>; id?: unknown; t?: unknown; s?: unknown; v?: unknown; look?: unknown; want?: unknown; say?: unknown; after?: unknown };

/** The most a game says at once, bytes. */
export const SAYS_MOST = 16 * 1024;
const GONE = 10_000; // milliseconds without a word, and they've gone
const GAMES = 64; // at once
const KEPT = 100; // the last things said
const LINES = 5; // the most said at once
const MINUTE = 2000; // milliseconds: one of the game's (src/world/sky.ts)

export function together(now: () => number = Date.now) {
  const players = new Map<string, Player>();
  const said: [number, string, string][] = [];
  let last = 0;
  // the time of day in the game's minutes, and the weather: whoever's here by themselves has their own, and then it's
  // everyone's. The time goes on by itself, the weather as it does in the game of whoever's been here longest, till
  // someone changes either (`lead`; `n` counts them, so what's sent by a game that hasn't heard yet is let go)
  let day: (Day & { at: number }) | undefined;
  return {
    /** `name`'s game has said `text`: what to answer, or undefined if it isn't what a game says. */
    hear(name: string, text: string): string | undefined {
      let a: Asked;
      try {
        a = JSON.parse(text) as Asked;
      } catch {
        return undefined;
      }
      if (!a || typeof a !== "object" || typeof a.id !== "string" || !/^[a-z0-9]{1,16}$/.test(a.id) || typeof a.t !== "number" || !a.s || typeof a.s !== "object") return undefined;
      const at = now(), key = `${name}/${a.id}`; // (nobody can say they're someone else's game)
      for (const [k, p] of players) if (at - p.heard > GONE) players.delete(k);
      const had = players.get(key);
      if (!had && players.size >= GAMES) return undefined;
      const d = a.day, first = !players.size || players.keys().next().value === key;
      if (d && typeof d === "object" && typeof d.time === "number" && d.time >= 0 && d.time < 1e9 && Array.isArray(d.sky) && JSON.stringify(d.sky).length < 200) {
        if (!day || d.lead === true || !players.size || (had && players.size === 1)) day = { time: d.time, sky: d.sky, n: (day?.n ?? 0) + (d.lead === true ? 1 : 0), at };
        else if (first && d.n === day.n) day.sky = d.sky;
      }
      const look = a.look && typeof a.look === "object" ? a.look : had?.look;
      players.set(key, { name, heard: at, t: a.t, s: a.s, v: Number(a.v) || 0, look });
      if (Array.isArray(a.say))
        for (const line of a.say.slice(0, LINES)) {
          if (typeof line !== "string" || !line.trim()) continue;
          said.push([++last, name, line.trim().replace(/\p{Cc}/gu, " ").slice(0, 256)]);
          if (said.length > KEPT) said.shift();
        }
      const after = typeof a.after === "number" ? a.after : -1, want = Array.isArray(a.want) ? a.want : [];
      const others = [...players].filter(([k]) => k !== key).map(([k, p]) => ({ id: k, name: p.name, t: p.t, s: p.s, v: p.look ? p.v : 0, ...(want.includes(k) && p.look ? { look: p.look } : {}) }));
      // (from the server's start for one that's just come: nothing said before; what's said by itself isn't told back.
      // A number higher than any is another server's, from before this one started)
      const since = after > last ? 0 : after;
      return JSON.stringify({ you: name, ...(look ? {} : { lookless: true }), last, others, ...(day ? { day: { time: day.time + (at - day.at) / MINUTE, sky: day.sky, n: day.n, ...(first ? { first } : {}) } } : {}), ...(after >= 0 ? { said: said.filter(([n, who]) => n > since && who !== name) } : {}) });
    },
    here: () => [...players.values()].filter((p) => now() - p.heard <= GONE).map((p) => p.name),
  };
}
