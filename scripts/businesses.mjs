// The real businesses, on the buildings they're in: regions/<id>/businesses.json, read by src/world/businesses.ts.
//   node scripts/businesses.mjs WORLD_DIR REGION_ID OVERPASS.json
// WORLD_DIR is a baked world (its buildings.json); OVERPASS.json is OpenStreetMap's answer (ODbL) for the region's box:
//   nwr["shop"]; nwr["amenity"~"fuel|bank|cafe|..."]; nwr["craft"]; out center tags;
// A building mapped as the business is matched by its id (the bake keeps OpenStreetMap's), a point by the building it's in.
import { createReadStream, readFileSync, writeFileSync } from "node:fs";

const [world, id, overpass] = process.argv.slice(2);
if (!world || !id || !overpass) throw new Error("node scripts/businesses.mjs WORLD_DIR REGION_ID OVERPASS.json");
const toml = readFileSync(`regions/${id}/region.toml`, "utf8");
const E0 = Number(/origin_e = (\d+)/.exec(toml)[1]), N0 = Number(/origin_n = (\d+)/.exec(toml)[1]);
const RELATION = 1e12; // (a relation's outer rings: osm.py RELATION_ID_BASE)
const NEAR = 7; // metres from a wall a point may be and still be that building's
const CLOSED = new Set(["vacant", "disused", "erotic"]); // (nothing trading there, or nothing for this game)

/** WGS84 to British National Grid by the seven-parameter shift: a few metres out, put right below from the buildings known both ways. */
function toGrid(lat, lon) {
  const R = Math.PI / 180, s = Math.sin(lat * R), c = Math.cos(lat * R);
  const a1 = 6378137, e1 = 0.00669437999014, v1 = a1 / Math.sqrt(1 - e1 * s * s);
  const x1 = v1 * c * Math.cos(lon * R), y1 = v1 * c * Math.sin(lon * R), z1 = v1 * (1 - e1) * s;
  const m = 1 + 20.4894e-6, rx = (-0.1502 / 3600) * R, ry = (-0.247 / 3600) * R, rz = (-0.8421 / 3600) * R;
  const x = -446.448 + x1 * m - y1 * rz + z1 * ry, y = 125.157 + x1 * rz + y1 * m - z1 * rx, z = -542.06 - x1 * ry + y1 * rx + z1 * m;
  const a = 6377563.396, b = 6356256.909, e2 = 1 - (b * b) / (a * a), p = Math.hypot(x, y);
  let phi = Math.atan2(z, p * (1 - e2));
  for (let k = 0; k < 8; k++) phi = Math.atan2(z + e2 * (a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2)) * Math.sin(phi), p);
  const lam = Math.atan2(y, x), F = 0.9996012717, p0 = 49 * R, l = lam + 2 * R, n = (a - b) / (a + b);
  const S = Math.sin(phi), Q = Math.cos(phi), T = Math.tan(phi);
  const nu = (a * F) / Math.sqrt(1 - e2 * S * S), rho = (a * F * (1 - e2)) / (1 - e2 * S * S) ** 1.5, eta = nu / rho - 1;
  const d = phi - p0, u = phi + p0;
  const M = b * F * ((1 + n + 1.25 * n * n + 1.25 * n ** 3) * d - (3 * n + 3 * n * n + 2.625 * n ** 3) * Math.sin(d) * Math.cos(u) + (1.875 * n * n + 1.875 * n ** 3) * Math.sin(2 * d) * Math.cos(2 * u) - (35 / 24) * n ** 3 * Math.sin(3 * d) * Math.cos(3 * u));
  const N = M - 100000 + (nu / 2) * S * Q * l * l + (nu / 24) * S * Q ** 3 * (5 - T * T + 9 * eta) * l ** 4 + (nu / 720) * S * Q ** 5 * (61 - 58 * T * T + T ** 4) * l ** 6;
  const E = 400000 + nu * Q * l + (nu / 6) * Q ** 3 * (nu / rho - T * T) * l ** 3 + (nu / 120) * Q ** 5 * (5 - 18 * T * T + T ** 4 + 14 * eta - 58 * T * T * eta) * l ** 5;
  return [E, N];
}

// the buildings, a piece at a time (over 150 MB of them): their footprints, and whether there's a door
const buildings = new Map();
const take = (text) => {
  const b = JSON.parse(text);
  buildings.set(b.id, { p: b.points, door: !!b.door });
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

const things = JSON.parse(readFileSync(overpass, "utf8")).elements.map((e) => {
  const t = e.tags ?? {}, kind = t.shop ?? t.amenity ?? (t.craft && "craft"), where = e.center ?? e;
  const [E, N] = toGrid(where.lat, where.lon);
  const name = t.name ?? t.brand ?? t.operator ?? "";
  return { own: e.type === "way" ? e.id : e.type === "relation" ? RELATION + e.id * 100 : 0, point: e.type === "node", kind, name, cy: t["name:cy"], x: E - E0, z: N0 - N };
});
// how far out the shift is hereabouts: from the buildings that are businesses themselves, by 20 km squares
const box = (p) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < p.length; i += 2) (a = Math.min(a, p[i])), (c = Math.max(c, p[i])), (b = Math.min(b, p[i + 1])), (d = Math.max(d, p[i + 1])); return [(a + c) / 2, (b + d) / 2]; };
const squares = new Map(), everywhere = [];
const square = (x, z) => `${Math.floor(x / 20000)}/${Math.floor(z / 20000)}`;
for (const t of things) {
  const b = !t.point && buildings.get(t.own);
  if (!b) continue;
  const [x, z] = box(b.p), by = [x - t.x, z - t.z];
  if (Math.hypot(...by) > 15) continue; // (redrawn since the snapshot)
  everywhere.push(by);
  if (!squares.has(square(t.x, t.z))) squares.set(square(t.x, t.z), []);
  squares.get(square(t.x, t.z)).push(by);
}
const middle = (list, k) => list.map((v) => v[k]).sort((a, b) => a - b)[list.length >> 1] ?? 0;
for (const t of things) {
  const near = squares.get(square(t.x, t.z)), list = near && near.length > 8 ? near : everywhere;
  t.x += middle(list, 0);
  t.z += middle(list, 1);
}

const CELL = 32, cells = new Map();
for (const [key, b] of buildings) {
  const xs = b.p.filter((_, i) => !(i & 1)), zs = b.p.filter((_, i) => i & 1);
  for (let i = Math.floor((Math.min(...xs) - NEAR) / CELL); i <= Math.floor((Math.max(...xs) + NEAR) / CELL); i++)
    for (let j = Math.floor((Math.min(...zs) - NEAR) / CELL); j <= Math.floor((Math.max(...zs) + NEAR) / CELL); j++) {
      const c = `${i}/${j}`;
      if (!cells.has(c)) cells.set(c, []);
      cells.get(c).push(key);
    }
}
/** Metres from (x, z) to a footprint: 0 inside it. */
function off(p, x, z) {
  let best = Infinity, within = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], az = p[j + 1], dx = p[i] - ax, dz = p[i + 1] - az;
    if (p[i + 1] > z !== az > z && x < ((ax - p[i]) * (z - p[i + 1])) / (az - p[i + 1]) + p[i]) within = !within;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
  }
  return within ? 0 : best;
}
// (a building with several: the one that is the building, then by what's most use to somebody playing, then by name)
const FIRST = ["bank", "fuel", "supermarket", "jewelry", "pawnbroker", "pub", "car", "car_repair", "post_office", "pharmacy", "convenience", "fast_food", "cafe", "restaurant", "bar"];
const rank = (t) => (t.point ? 100 : 0) + (FIRST.indexOf(t.kind) + 1 || 50) + (t.name ? 0 : 20);
const claims = new Map(), n = { given: things.length, closed: 0, away: 0, doorless: 0, shared: 0 };
for (const t of things) {
  if (CLOSED.has(t.kind)) { n.closed++; continue; }
  let key = buildings.has(t.own) ? t.own : undefined;
  if (key === undefined) {
    let best = NEAR;
    for (const k of cells.get(`${Math.floor(t.x / CELL)}/${Math.floor(t.z / CELL)}`) ?? []) {
      const b = buildings.get(k), d = off(b.p, t.x, t.z) + (b.door ? 0 : 2);
      if (d < best) (best = d), (key = k);
    }
  }
  if (key === undefined) { n.away++; continue; }
  if (!claims.has(key)) claims.set(key, []);
  claims.get(key).push(t);
}
const out = {}, kinds = {};
for (const [key, list] of [...claims].sort((a, b) => a[0] - b[0])) {
  list.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1));
  n.shared += list.length - 1;
  if (!buildings.get(key).door) n.doorless++;
  out[key] = [list[0].kind, list[0].name];
  kinds[list[0].kind] = (kinds[list[0].kind] ?? 0) + 1;
}
const text = `{\n${Object.entries(out).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(",\n")}\n}\n`;
JSON.parse(text);
writeFileSync(`regions/${id}/businesses.json`, text);
console.log(id, JSON.stringify({ ...n, buildings: Object.keys(out).length, shift: [middle(everywhere, 0).toFixed(1), middle(everywhere, 1).toFixed(1)], KB: Math.round(text.length / 1024) }));
console.log(Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${k} ${v}`).join(", "));
