// @ts-expect-error (the game has no node types; its tests run in node)
import { execFileSync, spawnSync } from "node:child_process";
// @ts-expect-error (as above)
import { mkdtempSync } from "node:fs";
// @ts-expect-error (as above)
import { tmpdir } from "node:os";
// @ts-expect-error (as above)
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Pedestrian, buildWalkGraph, stepPedestrians } from "./pedestrians";
import { strideAt } from "./likeness";
import * as W from "./walkers";

const compiler = ["c++", "clang++", "g++"].find((c) => spawnSync(c, ["--version"]).status === 0);
const graph = buildWalkGraph([
  { id: "a", kind: "residential", width: 6, points: [0, 0, 40, 9, 41, 60, -30, 61] },
  { id: "b", kind: "footway", width: 1.5, points: [40, 9, 80, -20, 80.5, -20.25] },
] as never);

let seed = 7;
const some = (from: number, to: number) => from + (to - from) * ((seed = (seed * 48271) % 2147483647) / 2147483647);

/** A line for each thing worked out: what it was given, and what the rules made of it. */
function worked(): (string | number)[][] {
  const lines: (string | number)[][] = [["strides", ...W.strideTable()]];
  // along their way, and at the end of it left to the rules
  for (let k = 0; k < 60; k++) {
    const from = Math.floor(some(0, graph.count)), ways = graph.neighbours(from), to = ways[Math.floor(some(0, ways.length))];
    const p: Pedestrian = { from, to, t: some(0, 1), speed: some(0.9, 1.8), seed: 3 }, dt = k % 5 ? some(0.004, 0.12) : 0, row = W.newRow(new Float64Array(W.ROW), k);
    W.onWay(row, p, graph);
    const at = { x: row[W.AX] + row[W.DX] * p.t + row[W.OFF_X], z: row[W.AZ] + row[W.DZ] * p.t + row[W.OFF_Z] };
    // (some on it, some with a way to go to get back to it)
    p.shown = k % 3 ? { x: at.x, z: at.z } : { x: at.x + some(-2, 2), z: at.z + some(-2, 2) };
    const given = [...row.slice(0, W.OFF_Z + 1), p.t, p.speed, dt, p.shown.x, p.shown.z];
    stepPedestrians([p], graph, dt);
    const on = p.from === from && p.to === to;
    lines.push(["way", ...given, on ? 1 : 0, on ? p.t : 0, on ? p.shown.x : 0, on ? p.shown.z : 0]);
  }
  // a stride at a time, at every pace, with a gun and without
  for (const speed of [0, 0.1, 0.5, 1.3, 2.2, 3.5, 5.6, 40]) for (const armed of [0, 1, 2]) {
    const row = W.newRow(new Float64Array(W.ROW), Math.floor(some(0, 50)), 0, 0), dt = some(0.01, 0.1), scale = some(0.9, 1.1);
    for (let k = 1; k <= 25; k++) {
      const x = some(-0.01, 0.01), z = -k * speed * dt, given = [...row.slice(W.WAS_X, W.CYCLE + 1), x, z, dt, scale, armed];
      const pose = W.strode(row, x, z, dt, scale, true, armed > 0, armed ? (armed === 1 ? "carries" : "aims") : undefined);
      if (k % 6 === 1) lines.push(["stride", ...given, ...row.slice(W.WAS_X, W.CYCLE + 1), pose]);
    }
  }
  // the ground looked for
  for (const away of [10, 200]) {
    const row = W.newRow(new Float64Array(W.ROW), 3);
    for (let k = 0; k < 40; k++) {
      const x = k < 8 ? k * 0.12 : 1, given = [row[W.FOOT_X], row[W.FOOT_Z], row[W.LOOKS], x, 2, away], ask = W.footing(row, x, 2, away);
      lines.push(["foot", ...given, ask ? 1 : 0, row[W.FOOT_X], row[W.FOOT_Z], row[W.LOOKS]]);
    }
  }
  return lines;
}

test.skipIf(!compiler)("the native games walk people as the rules do: on their way, through a stride, and on the ground", () => {
  const program = join(mkdtempSync(join(tmpdir(), "people-")), "sums");
  execFileSync(compiler!, ["-std=c++17", "-O2", "-Wall", "-Wextra", "-o", program, "ports/core/test/people_sums.cpp", "ports/core/src/people.cpp"]);
  const run = spawnSync(program, { input: worked().map((l) => l.join(" ")).join("\n") + "\n", encoding: "utf8" });
  expect(run.stdout).toMatch(/^people: \d+ on their way/);
  expect(run.status).toBe(0);
}, 60000);

test("a stride's length is told by the pace it's in", () => {
  const t = W.strideTable();
  for (const [speed, k] of [[0.2, 0], [0.79, 0], [0.8, 1], [2.29, 1], [2.3, 2], [4.59, 2], [4.6, 3], [9, 3]]) expect(strideAt(speed)).toBe(t[k]);
  for (const [speed, k] of [[0.2, 4], [2.9, 4], [3, 5], [9, 5]]) expect(strideAt(speed, true)).toBe(t[k]);
});

/** The native side as it is when it does nothing at all: the rules are left everybody. */
const idle: W.Hands = { strides: () => {}, walk: (near, _of, _rows, _spots, _nodes, _version, _dt, left) => (near.forEach((_, i) => (left[i] = i)), near.length), draw: () => 0 };

test("whoever's still near keeps their row, whichever place they're in; a new one starts afresh", () => {
  const walkers = W.createWalkers(3, idle), [a, b, c, d] = [0, 1, 2, 3].map((k) => ({ from: 0, to: 1, t: 0.1 * k, speed: 1, seed: k }) as Pedestrian);
  walkers.seat([a, b, c]);
  walkers.row(b)![W.PACE] = 1.25;
  walkers.row(c)![W.PACE] = 2.5;
  walkers.seat([b, d, a]);
  expect(walkers.row(b)![W.PACE]).toBe(1.25);
  expect(walkers.row(c)).toBeUndefined();
  expect(walkers.row(d)![W.PACE]).toBe(0);
  expect(new Set([a, b, d].map((p) => walkers.row(p)!.byteOffset)).size).toBe(3);
  expect([...walkers.of].map((r) => r * W.ROW * 8)).toEqual([b, d, a].map((p) => walkers.row(p)!.byteOffset));
});

test("whoever the native side leaves is walked by the rules, and where they've got to is in their row; not somebody down", () => {
  const walkers = W.createWalkers(2, idle), a: Pedestrian = { from: 0, to: 1, t: 0.2, speed: 1.4, seed: 1 }, b: Pedestrian = { from: 1, to: 2, t: 0.5, speed: 1, seed: 2, down: { x: 5, z: 6, heading: 0, elapsed: 0 } };
  const near = [a, b];
  walkers.seat(near);
  walkers.walk(near, graph, 0.1, (p) => stepPedestrians([p], graph, 0.1));
  expect([walkers.spots[0], walkers.spots[1]]).toEqual([a.shown!.x, a.shown!.z]);
  expect(walkers.row(a)![W.KNOWN]).toBe(1);
  expect(walkers.row(a)![W.X]).toBe(a.shown!.x);
  expect(walkers.row(a)![W.LEN]).toBeCloseTo(41, 9);
  expect(walkers.row(b)![W.KNOWN]).toBe(0);
  expect(walkers.spots[2]).toBeNaN();
  expect(b.down!.elapsed).toBeCloseTo(0.1);
});
