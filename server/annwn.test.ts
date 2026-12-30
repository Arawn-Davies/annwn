import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addFriend, annwn, friends, removeFriend } from "./annwn";
import { inside, oneFile } from "./onefile";
import { namesIn, zipWith } from "./zip";

let dir = "", root = "", key = "", server: http.Server;
const pack = Buffer.from(Array.from({ length: 100000 }, (_, i) => (i * 7919) & 255));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "annwn-server-"));
  mkdirSync(join(dir, "maps/world/sectors/0_0"), { recursive: true });
  mkdirSync(join(dir, "maps/world-avalon"), { recursive: true });
  mkdirSync(join(dir, "maps/LICENSES"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "maps/world/pack.bin"), pack);
  writeFileSync(join(dir, "maps/world/sectors/0_0/decks.json"), JSON.stringify(Array(500).fill("deck")));
  writeFileSync(join(dir, "maps/world/._pack.bin"), "a Mac's");
  writeFileSync(join(dir, "maps/world-avalon/pack.json"), "{}");
  writeFileSync(join(dir, "maps/Annwn.exe"), "a program");
  writeFileSync(join(dir, "secret.txt"), "not yours");
  mkdirSync(join(dir, "game"));
  writeFileSync(join(dir, "game/Annwn.exe"), oneFile(Buffer.from("MZ"), { "logic.js": Buffer.from("rules") }));
  writeFileSync(join(dir, "game/Annwn-mac.zip"), zipWith(Buffer.concat([Buffer.from([0x50, 0x4b, 5, 6]), Buffer.alloc(18)]), "Annwn.app/Contents/Info.plist", Buffer.from("an app")));
  writeFileSync(join(dir, "game/Annwn.nro"), "a Switch's program");
  mkdirSync(join(dir, "web/regions"), { recursive: true });
  writeFileSync(join(dir, "web/index.html"), "<p>the web game");
  writeFileSync(join(dir, "web/.env"), "hidden");
  writeFileSync(join(dir, "web/regions/tile.bin"), pack);
  addFriend({ data: join(dir, "data"), game: join(dir, "game"), web: join(dir, "web") }, "Dai", "https://annwn.test/");
  key = inside(readFileSync(join(dir, "data/friends/Annwn-Dai.exe")))!.key!;
  server = http.createServer(annwn({ maps: join(dir, "maps"), data: join(dir, "data"), web: join(dir, "web"), log: () => {} }));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

/** Asked as the game asks: nothing unzipped on the way. */
const ask = (path: string, headers: Record<string, string> = { "x-annwn-key": key }, method = "GET", body = "") =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((ok, no) => {
    const q = http.request(root + path, { method, headers }, (r) => {
      const parts: Buffer[] = [];
      r.on("data", (d) => parts.push(d));
      r.on("end", () => ok({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(parts) }));
    });
    q.on("error", no);
    q.end(body);
  });

test("the list has the maps' files and nothing else that's beside them", async () => {
  const r = await ask("/map/index.json", { "x-annwn-key": key, "accept-encoding": "gzip" });
  expect(r.status).toBe(200);
  expect(r.headers["content-encoding"]).toBe("gzip");
  const files = JSON.parse(gunzipSync(r.body).toString()).files;
  expect(Object.keys(files).sort()).toEqual(["world-avalon/pack.json", "world/pack.bin", "world/sectors/0_0/decks.json"]);
  expect(files["world/pack.bin"][0]).toBe(pack.length);
});

test("nobody without a key has anything, and a wrong one's no better", async () => {
  for (const path of ["/map/index.json", "/map/world/pack.bin", "/nothing"])
    for (const headers of [{}, { "x-annwn-key": "" }, { "x-annwn-key": "guess" }]) expect((await ask(path, headers as Record<string, string>)).status, path).toBe(403);
  expect((await ask("/healthz", {})).status).toBe(200);
});

test("a piece of a big file, from the middle, and its very end", async () => {
  const r = await ask("/map/world/pack.bin?from=1000&size=1000", { "x-annwn-key": key, "accept-encoding": "gzip" });
  expect(r.status).toBe(200);
  expect(r.headers["content-encoding"]).toBeUndefined();  // (squeezed as it was baked)
  expect(r.body).toEqual(pack.subarray(1000, 2000));
  expect((await ask("/map/world/pack.bin?from=99990&size=10")).body).toEqual(pack.subarray(99990));
  for (const q of ["from=99991&size=10", "from=-1&size=10", "from=0&size=0", "from=0", "from=x&size=1", "from=0&size=1e12"]) expect((await ask(`/map/world/pack.bin?${q}`)).status, q).toBe(416);
});

test("a piece is squeezed too, where that's any use", async () => {
  const at = join(dir, "maps/world/sectors/0_0/decks.json");
  const r = await ask("/map/world/sectors/0_0/decks.json?from=100&size=2000", { "x-annwn-key": key, "accept-encoding": "gzip" });
  expect(r.body.length).toBeLessThan(200);
  expect(gunzipSync(r.body)).toEqual(readFileSync(at).subarray(100, 2100));
});

test("a whole file's squeezed on the way, for whoever takes it so", async () => {
  const at = join(dir, "maps/world/sectors/0_0/decks.json");
  const r = await ask("/map/world/sectors/0_0/decks.json", { "x-annwn-key": key, "accept-encoding": "gzip" });
  expect(r.headers["content-encoding"]).toBe("gzip");
  expect(r.body.length).toBeLessThan(statSync(at).size / 5);
  expect(gunzipSync(r.body)).toEqual(readFileSync(at));
  const plain = await ask("/map/world/sectors/0_0/decks.json");
  expect(plain.headers["content-encoding"]).toBeUndefined();
  expect(plain.body).toEqual(readFileSync(at));
});

test("nothing outside the maps can be asked for", async () => {
  for (const path of ["/map/../secret.txt", "/map/world/../../secret.txt", "/map/%2e%2e/secret.txt", "/map/world/..%2f..%2fsecret.txt", "/map/Annwn.exe", "/map/world/._pack.bin", "/map/world", "/map/", "/map/%"])
    expect((await ask(path)).status, path).toBe(404);
});

test("a file that's changed since the list was read is said to have", async () => {
  const stamp = JSON.parse((await ask("/map/index.json")).body.toString()).files["world-avalon/pack.json"][1];
  expect((await ask(`/map/world-avalon/pack.json?v=${stamp}`)).status).toBe(200);
  expect((await ask("/map/world-avalon/pack.json?v=another")).status).toBe(409);
});

test("a friend taken off has nothing more, at once; the others carry on; no key's kept, only its print", async () => {
  const at = { data: join(dir, "data"), game: join(dir, "game") };
  addFriend(at, "Eira", "https://annwn.test/");
  const eira = inside(readFileSync(join(dir, "data/friends/Annwn-Eira.exe")))!.key!;
  expect(eira.length).toBeGreaterThanOrEqual(43);
  expect(readFileSync(join(dir, "data/keys.json"), "utf8")).not.toContain(eira);
  expect(statSync(join(dir, "data/keys.json")).mode & 0o77).toBe(0);
  expect(friends(at).sort()).toEqual(["Dai", "Eira"]);
  expect((await ask("/map/index.json", { "x-annwn-key": eira })).status).toBe(200);
  expect(removeFriend(at, "Eira")).toBe(true);
  expect(removeFriend(at, "Nobody")).toBe(false);
  expect((await ask("/map/index.json", { "x-annwn-key": eira })).status).toBe(403);
  expect((await ask("/map/index.json")).status).toBe(200);
});

test("a friend has a copy for each system, both with the one key", () => {
  const mac = readFileSync(join(dir, "data/friends/Annwn-Dai-mac.zip"));
  expect(namesIn(mac)).toEqual(["Annwn.app/Contents/Info.plist", "Annwn.app/Contents/Resources/friend.lproj/locversion.plist"]);
  expect(mac.includes(JSON.stringify({ server: "https://annwn.test/", key }))).toBe(true);
  expect(statSync(join(dir, "data/friends/Annwn-Dai-mac.zip")).mode & 0o77).toBe(0);
  expect(() => addFriend({ data: join(dir, "data"), game: join(dir, "maps") + "/world" }, "Gwen", "https://annwn.test/")).toThrow(/no game/);
  expect(friends({ data: join(dir, "data") })).not.toContain("Gwen");
});

test("a friend's Switch copy is the program as it was built, with the server and their key after it", () => {
  const at = join(dir, "data/friends/Annwn-Dai.nro"), nro = readFileSync(at);
  expect(nro.subarray(0, 18).toString()).toBe("a Switch's program");
  expect(inside(nro)).toEqual({ files: {}, server: "https://annwn.test/", key });
  expect(statSync(at).mode & 0o77).toBe(0);
});

test("a friend's copy only goes to a server over https, and a name's only a name", () => {
  const at = { data: join(dir, "data"), game: join(dir, "game") };
  expect(() => addFriend(at, "Gwil", "http://annwn.test/")).toThrow(/https/);
  expect(() => addFriend(at, "../../Gwil", "https://annwn.test/")).toThrow(/name/);
  expect(() => addFriend(at, "Dai", "https://annwn.test/")).toThrow(/already/);
});

test("the web game's for those with a link, which has their key where no server's sent it", async () => {
  const [link] = readFileSync(join(dir, "data/friends/Annwn-Dai-web.txt"), "utf8").split("\n");
  expect(link).toBe(`https://annwn.test/#${key}`);
  const door = await ask("/", {});
  expect(door.status).toBe(200);
  expect(door.body.toString()).not.toContain("the web game");
  expect((await ask("/enter", { "x-annwn-key": "guess" }, "POST")).status).toBe(403);
  const cookie = (await ask("/enter", { "x-annwn-key": key }, "POST")).headers["set-cookie"]![0];
  expect(cookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
  const headers = { cookie: `other=1; ${cookie.split(";")[0]}` };
  const page = await ask("/", headers);
  expect(page.body.toString()).toBe("<p>the web game");
  expect((await ask("/", { ...headers, "if-none-match": page.headers.etag! })).status).toBe(304);
  const part = await ask("/regions/tile.bin", { ...headers, range: "bytes=10-19", "accept-encoding": "gzip" });
  expect([part.status, part.headers["content-range"]]).toEqual([206, `bytes 10-19/${pack.length}`]);
  expect(part.body).toEqual(pack.subarray(10, 20));
  expect(gunzipSync((await ask("/regions/tile.bin", { ...headers, "accept-encoding": "gzip" })).body)).toEqual(pack);
  for (const path of ["/.env", "/../secret.txt", "/%2e%2e/secret.txt", "/regions/..%2f..%2fsecret.txt", "/regions", "/%00", "/%", "//etc/passwd"]) expect((await ask(path, headers)).status, path).toBe(404);
  expect((await ask("/regions/tile.bin", {})).status).toBe(403);
});

test("word between players, by whose key it is", async () => {
  const says = (more = {}) => JSON.stringify({ id: "a", t: 1, s: {}, v: 1, after: 0, ...more });
  const r = await ask("/together", { "x-annwn-key": key }, "POST", says());
  expect(JSON.parse(r.body.toString())).toMatchObject({ you: "Dai", others: [] });
  expect(JSON.parse((await ask("/together")).body.toString())).toEqual({ here: ["Dai"] });
  expect((await ask("/together", {}, "POST", says())).status).toBe(403);
  expect((await ask("/together", { "x-annwn-key": key }, "POST", "{")).status).toBe(400);
  expect((await ask("/together", { "x-annwn-key": key }, "POST", says({ x: "x".repeat(50000) }))).status).toBe(413);
});

test("and a file for a game that has the maps", () => {
  expect(readFileSync(join(dir, "data/friends/Annwn-Dai-server.txt"), "utf8")).toBe(`https://annwn.test/\n${key}\n`);
});
