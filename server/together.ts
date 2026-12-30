// Who's playing, and what they've said: each game says how its player is and is told how the rest are (the games' side
// of it is src/shared/together.ts). Nothing's kept: it's all forgotten when the server stops.

type Player = { name: string; /** What they're called: that, unless they've said otherwise. */ called: string; /** Which to come, counting from the first. */ came: number; heard: number; t: number; s: object; v: number; look?: object };
type Day = { time: number; sky: unknown[]; n: number };
type Asked = { bye?: unknown; name?: unknown; day?: Partial<Record<keyof Day | "lead", unknown>>; id?: unknown; t?: unknown; s?: unknown; v?: unknown; look?: unknown; want?: unknown; say?: unknown; after?: unknown };

/** The most a game says at once, bytes. */
export const SAYS_MOST = 48 * 1024;
const GONE = 8_000; // milliseconds without a word, and they've gone
const GAMES = 64; // at once
const KEPT = 100; // the last things said
const LINES = 5; // the most said at once
const MINUTE = 2000; // milliseconds: one of the game's (src/world/sky.ts)

export function together(now: () => number = Date.now) {
  const players = new Map<string, Player>();
  const said: { by: string; line: [number, string, string] }[] = [];
  let last = 0, come = 0;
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
      const look = a.look && typeof a.look === "object" ? a.look : had?.look;
      // (nobody's called what someone else is: the second to ask has a 2 after it)
      const asked = typeof a.name === "string" ? a.name.replace(/[\p{C}\s:<>]+/gu, " ").trim().slice(0, 20).trim() : "";
      const taken = new Set([...players].filter(([k]) => k !== key).map(([, p]) => p.called.toLowerCase()));
      let called = asked || name;
      for (let n = 2; taken.has(called.toLowerCase()); n++) called = `${asked || name} ${n}`;
      players.set(key, { name, called, came: had?.came ?? ++come, heard: at, t: a.t, s: a.s, v: Number(a.v) || 0, look });
      if (Array.isArray(a.say))
        for (const line of a.say.slice(0, LINES)) {
          if (typeof line !== "string" || !line.trim()) continue;
          said.push({ by: key, line: [++last, called, line.trim().replace(/\p{Cc}/gu, " ").slice(0, 256)] });
          if (said.length > KEPT) said.shift();
        }
      const after = typeof a.after === "number" ? a.after : -1, want = Array.isArray(a.want) ? a.want : [];
      const others = [...players].filter(([k]) => k !== key).map(([k, p]) => ({ id: k, name: p.called, came: p.came, t: p.t, s: p.s, v: p.look ? p.v : 0, ...(want.includes(k) && p.look ? { look: p.look } : {}) }));
      // (from the server's start for one that's just come: nothing said before; what's said by itself isn't told back.
      // A number higher than any is another server's, from before this one started)
      const since = after > last ? 0 : after;
      return JSON.stringify({ you: called, me: key, came: players.get(key)!.came, ...(look ? {} : { lookless: true }), last, others, ...(day ? { day: { time: day.time + (at - day.at) / MINUTE, sky: day.sky, n: day.n, ...(first ? { first } : {}) } } : {}), ...(after >= 0 ? { said: said.filter(({ by, line }) => line[0] > since && by !== key).map(({ line }) => line) } : {}) });
    },
    here: () => [...players.values()].filter((p) => now() - p.heard <= GONE).map((p) => p.called),
  };
}
