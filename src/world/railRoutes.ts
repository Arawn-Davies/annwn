/**
 * More lines for a map's trains (a region's `lines`), found through the tracks it already has: OpenStreetMap's every road
 * of every railway (railway.json's `branches`), drawn wherever they are, but with trains on the one line the map was built
 * with. Each is a path through its stations that a train could take, no turning back at a junction; and the other road of a
 * double line is a long passing loop beside it, which trains keep left through (railway.ts, signalling.ts).
 */
import { type LineRun, PLATFORM_WIDTH, type Railway, nearestAlong, parseRailway, trackAt, trackOf } from "./railway";

export type RailStop = { name: string; x: number; z: number };
/** A line to find: the stations it calls at in order, how far past its first and last it runs on (m: out of sight, or half
 * a train where it turns back), and how it's run. `main`: it runs in place of the one the map was built with. */
export type RailLine = LineRun & { name: string; stations: RailStop[]; runOn?: number | [number, number]; main?: boolean };

/** (`way`: which way its trains run, 1 from its a to its b; none, on a single line.) */
type Edge = { a: number; b: number; points: number[]; length: number; used: boolean; way?: 1 | -1 };
/** An edge run along one way: from its a to its b, or back. */
type Leg = { e: number; back: boolean };

const REACH = 60; // metres from a station's middle that its roads are
const ON = 0.3; // metres: a track's end this near another is on it
const ASIDE = 150; // metres longer it'd go to call a metre nearer its platforms
const SHARP = 0.6; // radians: more than this at a junction, and no train turns that way
const TURN = 1500; // metres longer it'd go to save a radian's turn: it stays on its road where it can
const SHARED = 25; // times as far a road another line has counts: only where there's no other
const WRONG = 40; // and against its trains: more yet
const SAME = 100; // and the road it goes out by, coming back
const BESIDE = 400; // metres: the road back is no further than this from the road out

const key = (x: number, z: number) => Math.round(x * 20) * 4000037 + Math.round(z * 20);

/** The lines asked for; undefined where the tracks don't join up. */
export function railRoutes(data: unknown, wanted: RailLine[]): (Railway | undefined)[] {
  const d = data as { line?: number[]; loops?: { points: number[] }[]; branches?: number[][]; platforms?: number[][] };
  const taken = [d.line ?? [], ...(d.loops ?? []).map((l) => l.points)].filter((p) => p.length >= 4);
  const all = wanted.flatMap((w) => w.stations);
  const own = !wanted.some((w) => w.main);
  const net = network([...taken.map((points) => ({ points, used: own })), ...(d.branches ?? []).filter((p) => p.length >= 4).map((points) => ({ points, used: false }))], all);
  return wanted.map((w) => {
    const list = w.stations, on: [number, number] = typeof w.runOn === "object" ? w.runOn : [w.runOn ?? 0, w.runOn ?? 0], back = [...list].reverse();
    const pair = net.pair(list, back, on, w.turns);
    if (!pair) return undefined;
    const [out, home] = pair;
    const mine = new Set(out.map((l) => l.e)), nodes = new Set(out.flatMap((l) => [net.from(l), net.to(l)]));
    const loops: number[][] = [];
    let run: Leg[] = [];
    const close = () => {
      const points = net.pointsOf(run), length = lengthOf(points);
      // (joined to the line at both ends, or two lines side by side to the edge of the map)
      if (length > 60 && (length > 400 || (nodes.has(net.from(run[0])) && nodes.has(net.to(run[run.length - 1]))))) {
        loops.push(points);
        for (const l of run) net.edges[l.e].way ??= l.back ? -1 : 1;
      }
      run = [];
    };
    for (const l of home) (mine.has(l.e) ? close() : run.push(l));
    close();
    const { name, speed, every, down, turns, stock } = w;
    const found = parseRailway({
      name, speed, every, down, turns, stock,
      line: net.pointsOf(out),
      stations: list,
      loops: loops.map((points) => ({ points })),
      platforms: (d.platforms ?? []).filter((p) => list.some((s) => near(p, s))),
    });
    // (which way each road's trains run, for the lines after this one: both ways where it has only the one)
    let along = 0;
    for (const l of out) {
      const e = net.edges[l.e], middle = along + e.length / 2;
      along += e.length;
      if (found.loops.some((o) => middle > o.from && middle < o.to)) e.way ??= l.back ? -1 : 1;
    }
    for (const l of [...out, ...home]) net.edges[l.e].used = true;
    return found;
  });
}
const near = (p: number[], s: RailStop) => p.some((_, i) => i % 2 === 0 && Math.hypot(p[i] - s.x, p[i + 1] - s.z) < 200 + PLATFORM_WIDTH);
const lengthOf = (p: number[]) => {
  let s = 0;
  for (let i = 2; i < p.length; i += 2) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return s;
};

/** Whether a track turns at point `i` of it as no train could (the map's own line was joined up of pieces, back and forth). */
const doubles = (p: number[], i: number) => {
  const ax = p[i] - p[i - 2], az = p[i + 1] - p[i - 1], bx = p[i + 2] - p[i], bz = p[i + 3] - p[i + 1];
  return ax * bx + az * bz < Math.cos(SHARP) * Math.hypot(ax, az) * Math.hypot(bx, bz);
};

/** The tracks as a net: edges between the places they meet (and the places a station is on them). */
function network(ways: { points: number[]; used: boolean }[], stops: RailStop[]) {
  const seen = new Map<number, number>();
  for (const { points } of ways) for (let i = 0; i < points.length; i += 2) {
    const k = key(points[i], points[i + 1]), end = i === 0 || i === points.length - 2;
    seen.set(k, (seen.get(k) ?? 0) + (end ? 2 : 1)); // (2 and up: a place to cut at)
  }
  const ids = new Map<number, number>(), edges: Edge[] = [], at: Leg[][] = [];
  const node = (x: number, z: number) => {
    const k = key(x, z);
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = ids.size)), at.push([]);
    return id;
  };
  /** Which nodes each station has a road at, and how far off it that is. */
  const platforms = stops.map(() => new Map<number, number>());
  const add = (points: number[], used: boolean) => {
    const length = lengthOf(points);
    if (length < 0.01) return;
    const n = points.length, a = node(points[0], points[1]), b = node(points[n - 2], points[n - 1]);
    at[a].push({ e: edges.length, back: false });
    at[b].push({ e: edges.length, back: true });
    edges.push({ a, b, points, length, used });
  };
  /** `points` cut at each of `at` that's within its reach of it (at the place itself, or as it is on this track): the pieces. */
  const cut = (points: number[], at: { x: number; z: number; reach: number; there?: boolean; met?: (node: number, off: number) => void }[]): number[][] => {
    const cuts: { i: number; t: number; k: number; off: number }[] = [];
    at.forEach((s, k) => {
      let best = s.reach, seg = -1, t = 0;
      for (let i = 0; i + 3 < points.length; i += 2) {
        const ax = points[i], az = points[i + 1], ex = points[i + 2] - ax, ez = points[i + 3] - az, len2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((s.x - ax) * ex + (s.z - az) * ez) / len2)), off = Math.hypot(s.x - ax - ex * u, s.z - az - ez * u);
        if (off < best) (best = off), (seg = i), (t = u);
      }
      if (seg >= 0) cuts.push({ i: seg, t, k, off: best });
    });
    const out: number[][] = [];
    let part = [points[0], points[1]], next = 0;
    cuts.sort((p, q) => p.i - q.i || p.t - q.t);
    for (let i = 0; i + 3 < points.length; i += 2) {
      for (; next < cuts.length && cuts[next].i === i; next++) {
        const { t, k, off } = cuts[next], s = at[k];
        const x = s.there ? s.x : points[i] + (points[i + 2] - points[i]) * t, z = s.there ? s.z : points[i + 1] + (points[i + 3] - points[i + 1]) * t;
        part.push(x, z);
        out.push(part);
        part = [x, z];
        s.met?.(node(x, z), off);
      }
      part.push(points[i + 2], points[i + 3]);
    }
    return [...out, part];
  };
  const loose = ways.flatMap(({ points: p }) => [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]].filter(([x, z]) => seen.get(key(x, z)) === 2)).map(([x, z]) => ({ x, z, reach: ON, there: true }));
  const called = stops.map((s, k) => ({ ...s, reach: REACH, met: (n: number, off: number) => void platforms[k].set(n, off) }));
  for (const { points, used } of ways) {
    // cut where it meets another (at a point of both, or an end that's on another between its points) and where it doubles
    // back; then each piece where a station's nearest on it
    const n = points.length, own = ({ x, z }: { x: number; z: number }) => [0, n - 2].some((i) => points[i] === x && points[i + 1] === z);
    for (const piece of cut(points, loose.filter((l) => !own(l)))) {
      let part = [piece[0], piece[1]];
      for (let i = 2; i < piece.length; i += 2) {
        part.push(piece[i], piece[i + 1]);
        if (i < piece.length - 2 && seen.get(key(piece[i], piece[i + 1]))! < 2 && !doubles(piece, i)) continue;
        for (const p of cut(part, called)) add(p, used);
        part = [piece[i], piece[i + 1]];
      }
    }
  }

  const from = (l: Leg) => (l.back ? edges[l.e].b : edges[l.e].a), to = (l: Leg) => (l.back ? edges[l.e].a : edges[l.e].b);
  /** Which way a leg sets off, or comes in: taken over its first or last few metres, not one short stitch. */
  const heading = (l: Leg, end: boolean) => {
    const p = edges[l.e].points, n = p.length, fromStart = l.back === end; // (the end of it that's at the points' start)
    const x = fromStart ? p[0] : p[n - 2], z = fromStart ? p[1] : p[n - 1];
    let i = fromStart ? 2 : n - 4;
    const step = fromStart ? 2 : -2;
    while (i + step >= 0 && i + step < n && Math.hypot(p[i] - x, p[i + 1] - z) < 12) i += step;
    const h = Math.atan2(p[i + 1] - z, p[i] - x);
    return end ? h + Math.PI : h;
  };
  /** The first `far` metres of a leg, as one of its own. */
  const part = (l: Leg, far: number): Leg => {
    const p = edges[l.e].points, n = p.length, points: number[] = [];
    let gone = 0;
    for (let i = 0; i < n; i += 2) {
      const k = l.back ? n - 2 - i : i;
      if (points.length) {
        const m = points.length, step = Math.hypot(p[k] - points[m - 2], p[k + 1] - points[m - 1]);
        if (gone + step >= far) {
          const t = (far - gone) / step;
          points.push(points[m - 2] + (p[k] - points[m - 2]) * t, points[m - 1] + (p[k + 1] - points[m - 1]) * t);
          break;
        }
        gone += step;
      }
      points.push(p[k], p[k + 1]);
    }
    add(points, edges[l.e].used);
    return { e: edges.length - 1, back: false };
  };
  const turn = (a: Leg, b: Leg) => Math.abs(((heading(b, false) - heading(a, true)) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
  const state = (l: Leg) => l.e * 2 + (l.back ? 1 : 0);
  const indexOf = new Map(stops.map((s, i) => [s, i]));

  return {
    edges,
    from,
    to,
    pointsOf(legs: Leg[]): number[] {
      const out: number[] = [];
      for (const l of legs) {
        const p = edges[l.e].points, n = p.length;
        for (let i = 0; i < n; i += 2) {
          const k = l.back ? n - 2 - i : i;
          if (!out.length || Math.hypot(out[out.length - 2] - p[k], out[out.length - 1] - p[k + 1]) > 0.01) out.push(p[k], p[k + 1]);
        }
      }
      return out;
    },
    /** Through `list` one way, and through `back` the other by a road beside it, on its right (trains keep left): from
     * either way first, each put right by the other in turn while that's any better, and the better pair of those. Where
     * they turn back (`turns`), a train sets off from the platform it came in at. */
    pair(list: RailStop[], back: RailStop[], runOn: [number, number], turns: [boolean, boolean] = [false, false]): [Leg[], Leg[]] | undefined {
      const beside = (stops: RailStop[], { legs, ends }: { legs: Leg[]; ends: [number, number] }) => {
        // (its first is the other's last)
        const [t0, t1] = stops === list ? turns : [turns[1], turns[0]], held: [number?, number?] = [t0 ? ends[1] : undefined, t1 ? ends[0] : undefined];
        const mine = new Set(legs.map((l) => l.e)), there = trackOf(this.pointsOf(legs)), known = new Map<number, number>();
        return this.through(stops, stops === list ? runOn : [runOn[1], runOn[0]], mine, (e) => {
          let much = known.get(e);
          if (much === undefined) {
            const own = trackOf(edges[e].points);
            let left = 0, far = false;
            for (const t of [0.25, 0.5, 0.75]) {
              const q = trackAt(own, own.length * t), on = trackAt(there, nearestAlong(there, q.x, q.z));
              if (Math.hypot(q.x - on.x, q.z - on.z) > BESIDE) far = true;
              if ((q.x - on.x) * -Math.cos(on.heading) + (q.z - on.z) * Math.sin(on.heading) > 1) left++;
            }
            known.set(e, (much = mine.has(e) ? 1 : far ? Infinity : left > 1 ? WRONG : 1));
          }
          return much;
        }, held);
      };
      let best: { legs: [Leg[], Leg[]]; cost: number } | undefined;
      for (const first of [0, 1]) {
        const stops = first ? [back, list] : [list, back];
        let a = this.through(stops[0], first ? [runOn[1], runOn[0]] : runOn), cost = Infinity;
        for (let turn = 1; a && turn < 9; turn++) {
          const b = beside(stops[turn % 2], a); // (the way back from \`a\`, then \`a\` again from that...)
          if (!b || a.own + b.cost >= cost) break;
          cost = a.own + b.cost;
          const legs: [Leg[], Leg[]] = (turn + first) % 2 ? [a.legs, b.legs] : [b.legs, a.legs];
          if (!best || cost < best.cost) best = { legs, cost };
          a = b;
        }
      }
      return best?.legs;
    },
    /** The shortest way a train could go through `list` in order, running on past each end. */
    through(list: RailStop[], runOn: [number, number], out: Set<number> = new Set(), dear: (e: number) => number = () => 1, held: [number?, number?] = []): { legs: Leg[]; /** The places it starts and finishes. */ ends: [number, number]; cost: number; /** Without what sharing the other way's road adds. */ own: number } | undefined {
      const only = (at: Map<number, number>, n: number | undefined) => (n === undefined ? at : new Map([...at].filter(([k]) => k === n)));
      const stages = list.map((s, i) => only(platforms[indexOf.get(s)!], i === 0 ? held[0] : i === list.length - 1 ? held[1] : undefined));
      if (stages.some((s) => !s.size)) return undefined;
      // (each place reached: which leg brought it there, how many stations it's called at, and the one before)
      type Reached = { l: Leg; stage: number; cost: number; own: number; before?: Reached };
      const heap = new Heap<Reached>((r) => r.cost), done = new Set<number>(), N = stages.length;
      const push = (l: Leg, extra: number, stage: number, before?: Reached) => {
        const much = dear(l.e);
        if (much === Infinity) return;
        const e = edges[l.e], off = stages[stage]?.get(to(l)), there = off === undefined ? stage : stage + 1;
        const plain = e.length * (e.used ? SHARED : 1) * (e.way === (l.back ? 1 : -1) ? WRONG : 1), more = extra + (off ?? 0) * ASIDE;
        const c = (before?.cost ?? 0) + more + (out.has(l.e) ? e.length * SAME : plain * much);
        if (!done.has(state(l) * (N + 1) + there)) heap.push({ l, stage: there, cost: c, own: (before?.own ?? 0) + more + plain, before });
      };
      for (const [n, off] of stages[0]) for (const l of at[n]) push(l, off * ASIDE, 1);
      for (let r = heap.pop(); r; r = heap.pop()) {
        const k = state(r.l) * (N + 1) + r.stage;
        if (done.has(k)) continue;
        done.add(k);
        if (r.stage === N) {
          const legs: Leg[] = [];
          for (let q: Reached | undefined = r; q; q = q.before) legs.unshift(q.l);
          return { ends: [from(legs[0]), to(legs[legs.length - 1])], legs: [...this.on(legs[0], runOn[0], true, out), ...legs, ...this.on(legs[legs.length - 1], runOn[1], false, out)], cost: r.cost, own: r.own };
        }
        for (const l of at[to(r.l)]) {
          if (l.e === r.l.e) continue;
          const t = turn(r.l, l);
          if (t < SHARP) push(l, t * TURN, r.stage, r);
        }
      }
      return undefined;
    },
    /** On from a leg's end (or back from its start) by the straightest road, for `far` metres or to where the track stops. */
    on(leg: Leg, far: number, before: boolean, shun: Set<number>): Leg[] {
      const out: Leg[] = [], been = new Set([leg.e]);
      let l: Leg = before ? { e: leg.e, back: !leg.back } : leg;
      for (let gone = 0; gone < far; ) {
        let best: Leg | undefined, least = SHARP;
        for (const n of at[to(l)]) {
          if (been.has(n.e)) continue;
          const t = turn(l, n) + (shun.has(n.e) ? 0.4 : edges[n.e].used ? 0.2 : 0) + (edges[n.e].way === (n.back !== before ? 1 : -1) ? 0.1 : 0);
          if (t < least) (least = t), (best = n);
        }
        if (!best) break;
        been.add(best.e);
        if (gone + edges[best.e].length > far) best = part(best, far - gone);
        gone += edges[best.e].length;
        out.push((l = best));
      }
      return before ? out.map((o) => ({ e: o.e, back: !o.back })).reverse() : out;
    },
  };
}

/** The least first. */
class Heap<T> {
  private list: T[] = [];
  constructor(private of: (t: T) => number) {}
  push(t: T): void {
    const { list, of } = this;
    let i = list.push(t) - 1;
    for (let p = (i - 1) >> 1; i > 0 && of(list[p]) > of(t); i = p, p = (i - 1) >> 1) list[i] = list[p];
    list[i] = t;
  }
  pop(): T | undefined {
    const { list, of } = this, top = list[0], last = list.pop();
    if (!list.length || last === undefined) return top;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= list.length) break;
      if (c + 1 < list.length && of(list[c + 1]) < of(list[c])) c++;
      if (of(list[c]) >= of(last)) break;
      list[i] = list[c];
      i = c;
    }
    list[i] = last;
    return top;
  }
}
