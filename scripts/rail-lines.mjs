// The lines a region's trains run on besides the one its map was built with (src/world/railRoutes.ts), found through the
// tracks the built map has: node scripts/rail-lines.mjs <region> <its built world's folder>
// regions/<region>/railways.json says which (their stations, what runs on them, and `links`: track the map has left out);
// regions/<region>/lines.json is what's found, which the game reads.
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";

const [id, world] = process.argv.slice(2);
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const { railRoutes } = await vite.ssrLoadModule("/src/world/railRoutes.ts").finally(() => vite.close());
const map = JSON.parse(readFileSync(`${world}/railway-built.json`, "utf8")), { links, lines } = JSON.parse(readFileSync(`regions/${id}/railways.json`, "utf8"));
const cm = (points) => points.map((v) => Math.round(v * 100) / 100);
const found = railRoutes({ ...map, branches: [...map.branches, ...links] }, lines).map((r, k) => {
  const { name, stock, speed, every, down, turns, main, stations } = lines[k];
  if (!r) throw new Error(`${name}: the tracks don't join up`);
  console.log(`${name}: ${(r.length / 1000).toFixed(1)} km, ${r.loops.length ? `${(r.loops.reduce((s, l) => s + l.to - l.from, 0) / 1000).toFixed(1)} of it double` : "single"}`);
  return { name, stock, speed, every, down, turns, main, line: cm(r.points), stations, loops: r.loops.map((l) => ({ points: cm(l.points) })), platforms: r.platforms.map(cm), platformWidths: r.platformWidths.map((w) => Math.round(w * 100) / 100) };
});
writeFileSync(`regions/${id}/lines.json`, JSON.stringify({ links, lines: found }));
