// @ts-expect-error (the game has no node types; its tests run in node)
import { execFileSync, spawnSync } from "node:child_process";
// @ts-expect-error (as above)
import { mkdtempSync, readFileSync } from "node:fs";
// @ts-expect-error (as above)
import { tmpdir } from "node:os";
// @ts-expect-error (as above)
import { join } from "node:path";
import { expect, test } from "vitest";
import { MAP_MARGIN, keptOn } from "../ui/minimap";
import { channelBed, channelFields, landOf } from "./channel";

const compiler = ["c++", "clang++", "g++"].find((c) => spawnSync(c, ["--version"]).status === 0);

test.skipIf(!compiler)("the native games' sea between two worlds, and their large map's middle, are the web game's", () => {
  const program = join(mkdtempSync(join(tmpdir(), "channel-")), "bed");
  execFileSync(compiler!, ["-std=c++17", "-O2", "-o", program, "ports/core/test/channel_bed.cpp"]);
  // (a corner of land with a step in it and a notch: the program's given its runs, then the tiles' size)
  const runs = [120, 380, 440, 121, 380, 440, 122, 380, 430, 123, 380, 410, 124, 380, 395, 124, 399, 410];
  const land = landOf(runs, 256), map = { x0: -43264, z0: -64768, x1: 162000, z1: 50176 };
  const asked: number[] = [], web: number[] = [];
  for (let x = 95000; x < 118000; x += 370)
    for (let z = 29000; z < 37000; z += 290)
      for (const h of [120, 3, -20]) {
        asked.push(0, h, x, z, 0, 0, 0, 0, 0);
        web.push(channelBed(h, x, z, land), channelFields(x, z));
      }
  for (const range of [400, 60000, 150000, 400000])
    for (const [x, z] of [[0, 0], [-90000, 90000], [161900, -64700], [50000, 49000]]) {
      asked.push(1, x, z, map.x0, map.z0, map.x1, map.z1, range, range);
      const k = keptOn({ x, z }, map, range);
      web.push(k.x, k.z);
    }
  const run = spawnSync(program, [runs.join(","), "256"], { input: new Uint8Array(Float32Array.from(asked).buffer), maxBuffer: 1 << 26 });
  expect(run.status).toBe(0);
  const native = new Float32Array(run.stdout.buffer.slice(run.stdout.byteOffset, run.stdout.byteOffset + run.stdout.byteLength));
  expect(native.length).toBe(web.length);
  expect(Math.max(...web.map((v, i) => Math.abs(v - native[i])))).toBeLessThan(0.02);
});

test("the native games' maps have as much sea all round as the web game's", () => {
  expect(Number(/MAP_MARGIN = (\d+)/.exec(readFileSync("ports/core/src/channel.h", "utf8"))?.[1])).toBe(MAP_MARGIN);
});
