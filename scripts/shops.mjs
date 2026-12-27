// The whole map's shops for the map key (src/world/shopList.ts): regions/<id>/shops.json, from a baked world.
//   node scripts/shops.mjs WORLD_DIR REGION_ID
// (After scripts/businesses.mjs: the businesses are OpenStreetMap's, on the buildings they're in.) Read a piece at a time: buildings.json is over 150 MB.
import { createReadStream, writeFileSync } from "node:fs";
import { createServer } from "vite";

const [world, id] = process.argv.slice(2);
if (!world || !id) throw new Error("node scripts/shops.mjs WORLD_DIR REGION_ID");
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: "custom", logLevel: "error" });
const { LISTED, calledOf, listedAs, nameOf } = await vite.ssrLoadModule("/src/world/usage.ts");
const { trading } = await vite.ssrLoadModule("/src/world/businesses.ts");
const out = Object.fromEntries(LISTED.map((t) => [t, []]));
const take = (text) => {
  const b = trading(JSON.parse(text));
  const trade = b.door && listedAs(b);
  if (trade) out[trade].push([Math.round(b.door[0]), Math.round(b.door[1]), nameOf({ ...b, region: id }) ?? calledOf({ ...b, region: id }).replace(/^an? /, "").replace(/^./, (c) => c.toUpperCase())]);
};
let rest = "", depth = 0, from = -1, quoted = false, at = 0, inside = false;
for await (const chunk of createReadStream(`${world}/buildings.json`, { encoding: "utf8", highWaterMark: 1 << 20 })) {
  rest += chunk;
  for (; at < rest.length; at++) {
    const c = rest[at];
    if (quoted) {
      if (c === "\\") at++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (!inside) inside = c === "[";
    else if (c === "{" && depth++ === 0) from = at;
    else if (c === "}" && --depth === 0) (take(rest.slice(from, at + 1)), (from = -1));
    else if (c === "]" && depth === 0) inside = false;
  }
  const cut = from < 0 ? rest.length : from;
  rest = rest.slice(cut);
  at -= cut;
  if (from >= 0) from = 0;
}
for (const t of LISTED) out[t].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const text = `{\n${LISTED.map((t) => `"${t}": [\n${out[t].map((s) => JSON.stringify(s)).join(",\n")}\n]`).join(",\n")}\n}\n`;
JSON.parse(text);
writeFileSync(`regions/${id}/shops.json`, text);
console.log(id, LISTED.map((t) => `${t} ${out[t].length}`).join(", "), `${Math.round(text.length / 1024)} KB`);
await vite.close();
