// Annwn's server: the maps, for games that don't have them, a piece at a time to whoever has a key; word between those
// playing (together.ts); and the web game, if it's been given it. It only ever reads the maps. README.md has how to run it.
//   node server/annwn.ts                               the server
//   node server/annwn.ts friend NAME https://ADDRESS/  a friend's own copies of the game (Windows, Mac), made in DATA/friends/
//   node server/annwn.ts friends                       who has one
//   node server/annwn.ts remove NAME                   their key no longer works
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import http from "node:http";
import { extname, join } from "node:path";
import { pipeline } from "node:stream";
import { pathToFileURL } from "node:url";
import { createGzip } from "node:zlib";
import { copyFor, oneFile } from "./onefile.ts";
import { BUILDS, line, readLatest, type System } from "./release.ts";
import { SAYS_MOST, together } from "./together.ts";
import { zipWith } from "./zip.ts";

type Places = {
  /** Where the keys and the friends' copies are kept. */
  data: string;
  /** The folder the game's in: Annwn.exe (in one file) for Windows, Annwn-mac.zip, Annwn.nro for a Switch. */
  game: string;
  /** The folder the web game's in, as it's built, its regions with it, if there is one. */
  web?: string;
};
type MapFile = { size: number; stamp: string };

/** The biggest piece of a file given at once, bytes. */
const PIECE_MOST = 16 * 1024 * 1024;
/** Squeezed already, as they were baked: not again. */
const PACKED = /\.(jpg|png)$|\/(pack(\.[^/]*)?|map|map-shapes)\.bin$/;

const print = (key: string) => createHash("sha256").update(key).digest("hex");
const keysAt = (data: string) => join(data, "keys.json");
const readKeys = (data: string): Record<string, string> => (existsSync(keysAt(data)) ? JSON.parse(readFileSync(keysAt(data), "utf8")) : {});

function writeKeys(data: string, keys: Record<string, string>) {
  writeFileSync(`${keysAt(data)}.new`, JSON.stringify(keys, null, 1), { mode: 0o600 });
  renameSync(`${keysAt(data)}.new`, keysAt(data));
}

export const friends = ({ data }: Pick<Places, "data">) => Object.values(readKeys(data));

/** Where the Mac app looks for whose copy it is (ports/sdl/main.cpp): the one kind of file in an app that its signature
 * leaves out, so putting it there doesn't break it. */
const MAC_KEY = "Annwn.app/Contents/Resources/friend.lproj/locversion.plist";

/** A friend's copies of the game, one for each system there's a game for, with a key of their own. The key's only in
 * those: its print is what's kept here. */
export function addFriend({ data, game, web }: Places, name: string, server: string): string[] {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,30}$/u.test(name)) throw new Error("a name is letters, numbers, spaces, - and _");
  if (!/^https:\/\/[^\s/?#]+\/([^\s?#]*\/)?$/.test(server)) throw new Error("the server's address must start https:// and end with /");
  const keys = readKeys(data);
  if (Object.values(keys).includes(name)) throw new Error(`${name} has a copy already (remove them first, for a new one)`);
  const key = randomBytes(32).toString("base64url"), copies: [string, Buffer][] = [], as = `Annwn-${name.replaceAll(" ", "-")}`;
  const windows = join(game, "Annwn.exe"), mac = join(game, "Annwn-mac.zip"), nro = join(game, "Annwn.nro");
  if (existsSync(windows)) copies.push([`${as}.exe`, copyFor(readFileSync(windows), server, key)]);
  if (existsSync(mac)) copies.push([`${as}-mac.zip`, zipWith(readFileSync(mac), MAC_KEY, Buffer.from(JSON.stringify({ server, key })))]);
  // (all it reads is in it already, as every Switch program's is: only the server and the key are put after it)
  if (existsSync(nro)) copies.push([`${as}.nro`, copyFor(oneFile(readFileSync(nro), {}), server, key)]);
  if (!copies.length) throw new Error(`there's no game in ${game} (Annwn.exe, Annwn-mac.zip, Annwn.nro)`);
  // for a game that has the maps already: put beside it, as server.txt, it's for playing with the others
  copies.push([`${as}-server.txt`, Buffer.from(`${server}\n${key}\n`)]);
  // (after the #, which a browser never sends: the page there hands it over)
  if (web && existsSync(join(web, "index.html"))) copies.push([`${as}-web.txt`, Buffer.from(`${server}#${key}\n`)]);
  mkdirSync(join(data, "friends"), { recursive: true });
  const out = copies.map(([file, copy]) => {
    const at = join(data, "friends", file);
    writeFileSync(at, copy, { mode: 0o600 });
    chmodSync(at, 0o600);
    return at;
  });
  writeKeys(data, { ...keys, [print(key)]: name });
  return out;
}

export function removeFriend({ data }: Pick<Places, "data">, name: string): boolean {
  const keys = readKeys(data), left = Object.fromEntries(Object.entries(keys).filter(([, who]) => who !== name));
  if (Object.keys(left).length === Object.keys(keys).length) return false;
  writeKeys(data, left);
  return true;
}

/** Every file of the maps (the folders named world…), by its name from there. */
async function listMaps(maps: string): Promise<Map<string, MapFile>> {
  const out = new Map<string, MapFile>();
  const walk = async (under: string) => {
    const entries = (await readdir(join(maps, under), { withFileTypes: true })).filter((e) => !e.name.startsWith("."));
    await Promise.all(entries.map(async (e) => {
      const name = `${under}/${e.name}`;
      if (e.isDirectory()) return walk(name);
      if (!e.isFile()) return;
      const s = await stat(join(maps, name));
      out.set(name, { size: s.size, stamp: Math.floor(s.mtimeMs).toString(36) });
    }));
  };
  for (const e of await readdir(maps, { withFileTypes: true })) if (e.isDirectory() && /^world(-[a-z-]+)?$/.test(e.name)) await walk(e.name);
  return out;
}

/** The web game's door: a friend's link has their key after its #; it's handed over once, and kept by the browser where the
 * page can't read it. */
const DOOR = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Annwn</title>
<body style="font:18px system-ui;background:#101418;color:#eee;display:grid;place-items:center;height:90vh"><p id="p">Annwn is only for those with a link of their own.</p>
<script>
const key = location.hash.slice(1);
if (key) {
  history.replaceState(null, "", location.pathname);
  fetch("enter", { method: "POST", headers: { "x-annwn-key": key } }).then((r) => {
    if (r.ok) location.reload();
    else document.getElementById("p").textContent = "That link doesn't work any more.";
  });
}
</script>`;
const COOKIE = /(?:^|;\s*)annwn=([\w-]+)/;
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

export function annwn({ maps, data, game, web, log = console.log }: { maps: string; data: string; game?: string; web?: string; log?: (line: string) => void }): http.RequestListener {
  const playing = together();
  // the list, read again when it's asked for and a minute old
  let list: Map<string, MapFile> = new Map(), listed = 0, listing: Promise<void> | null = null;
  const fresh = () => {
    if (listed && Date.now() - listed < 60_000) return Promise.resolve();
    return (listing ??= listMaps(maps).then((l) => void ((list = l), (listed = Date.now()))).finally(() => (listing = null)));
  };
  // (over a network, reading it takes ten seconds: begun now, and the one there is does if a new one's slow to come)
  void fresh().catch(() => {});
  const listNow = () => (listed ? Promise.race([fresh(), new Promise<void>((go) => setTimeout(go, 1500))]) : fresh());
  // the keys, read again when they've changed
  let keys: Record<string, string> = {}, keysAs = "";
  const whose = (key: string | string[] | undefined): string | undefined => {
    const s = existsSync(keysAt(data)) ? statSync(keysAt(data)) : null, as = s ? `${s.mtimeMs} ${s.size} ${s.ino}` : "";
    if (as !== keysAs) (keys = readKeys(data)), (keysAs = as);
    if (typeof key !== "string" || !key) return undefined;
    const p = print(key);
    return Object.hasOwn(keys, p) ? keys[p] : undefined;
  };
  const say = (res: http.ServerResponse, status: number, text: string) => void res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(`${text}\n`);

  const answer = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const [path, query = ""] = (req.url ?? "/").split("?");
    if (path === "/healthz") return say(res, 200, "ok");
    const given = req.headers["x-annwn-key"], who = whose(given ?? COOKIE.exec(req.headers.cookie ?? "")?.[1]);
    if (!who) {
      if (!web || path !== "/" || req.method !== "GET") return say(res, 403, "This is Annwn's server: it only answers the game.");
      return void res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store", "referrer-policy": "no-referrer" }).end(DOOR);
    }
    if (path === "/enter" && req.method === "POST" && typeof given === "string") {
      // (only ever sent back here, over https, and by this server's own pages)
      res.setHeader("set-cookie", `annwn=${given}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
      return say(res, 200, "come in");
    }
    if (path === "/together") {
      const reply = (status: number, body: string) => void res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(body);
      if (req.method === "GET") return reply(200, JSON.stringify({ here: playing.here() }));
      if (req.method !== "POST") return say(res, 405, "no");
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of req as AsyncIterable<Buffer>) {
        if ((size += part.length) > SAYS_MOST) return say(res, 413, "that's too long");
        parts.push(part);
      }
      const answer = playing.hear(who, Buffer.concat(parts).toString("utf8"));
      return answer === undefined ? say(res, 400, "that isn't what a game says") : reply(200, answer);
    }
    if (req.method !== "GET") return say(res, 405, "no");
    const squeeze = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    const send = (type: string) => {
      // (cached by nobody on the way: what's here is for whoever has a key; the game keeps its own)
      res.setHeader("content-type", type);
      res.setHeader("cache-control", "private, no-store, no-transform");
    };
    if (path.startsWith("/game/")) {
      // the latest build for each system (release.ts), and the build itself, a piece at a time, by what it is and not what
      // it's called: a new one put up while the last is being fetched is never mixed with it
      const latest = game ? readLatest(game) : {};
      if (path === "/game/latest.json") {
        send("application/json");
        return void res.end(JSON.stringify(latest));
      }
      const [system, build] = Object.entries(latest).find(([, b]) => line(b.text, "sha256") === path.slice(6)) ?? [];
      if (!build) return say(res, 404, "there's no such build");
      const at = join(game!, BUILDS[system as System]), all = Number(line(build.text, "size")), q = new URLSearchParams(query);
      const from = Number(q.get("from") ?? 0), size = Math.min(Number(q.get("size") ?? PIECE_MOST), PIECE_MOST, all - from);
      if (![from, size].every(Number.isSafeInteger) || from < 0 || size < 1) return say(res, 416, "there's no such piece of it");
      if ((await stat(at)).size !== all) return say(res, 404, "there's no such build");
      if (!from) log(`${who} is getting the ${system} game, ${line(build.text, "version")}`);
      send("application/octet-stream");
      res.setHeader("content-length", size);
      return pipeline(createReadStream(at, { start: from, end: from + size - 1 }), res, () => {});
    }
    if (web && !path.startsWith("/map/")) {
      let file = "";
      try {
        file = decodeURIComponent(path === "/" ? "/index.html" : path);
      } catch { /* (not a name) */ }
      // (no way up out of the folder, and nothing hidden in it)
      const at = /^(\/[^/\\\0.][^/\\\0]*)+$/.test(file) ? join(web, file) : "", is = at ? await stat(at).catch(() => null) : null;
      if (!is?.isFile()) return say(res, 404, "there's no such file");
      const tag = `"${is.size.toString(36)}-${Math.floor(is.mtimeMs).toString(36)}"`, headers = { etag: tag, "cache-control": "private, no-cache" };
      if (req.headers["if-none-match"] === tag) return void res.writeHead(304, headers).end();
      const type = TYPES[extname(file)] ?? "application/octet-stream", small = squeeze && !type.startsWith("image/");
      // a part of a big one, if that's what's asked for (never squeezed: its place is in the file as it is)
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ""), from = range ? Number(range[1]) : 0, to = range?.[2] ? Math.min(Number(range[2]), is.size - 1) : is.size - 1;
      if (range && from > to) return void res.writeHead(416, { "content-range": `bytes */${is.size}` }).end();
      res.writeHead(range ? 206 : 200, { ...headers, "content-type": type, "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${from}-${to}/${is.size}` } : {}), ...(small && !range ? { "content-encoding": "gzip" } : { "content-length": is.size ? to - from + 1 : 0 }) });
      if (!is.size) return void res.end();
      const read = createReadStream(at, { start: from, end: to });
      return small && !range ? pipeline(read, createGzip({ level: 5 }), res, () => {}) : pipeline(read, res, () => {});
    }
    if (path === "/map/index.json") {
      await listNow();
      log(`${who} opened the map`);
      const body = JSON.stringify({ files: Object.fromEntries([...list].map(([n, f]) => [n, [f.size, f.stamp]])) });
      send("application/json");
      if (!squeeze) return void res.end(body);
      res.setHeader("content-encoding", "gzip");
      const z = createGzip();
      pipeline(z, res, () => {});
      return void z.end(body);
    }
    if (!listed) await fresh();
    // (by its name in the list, and by nothing else: there's no way out of the maps' folder)
    let name = "";
    try {
      name = path.startsWith("/map/") ? decodeURIComponent(path.slice(5)) : "";
    } catch { /* (not a name) */ }
    const file = list.get(name);
    if (!file) return say(res, 404, "there's no such file");
    const wanted = new URLSearchParams(query).get("v");
    if (wanted && wanted !== file.stamp) return say(res, 409, "that file has changed");
    // all of it, or a piece: ?from=…&size=… (an address of its own: a request for a range is treated specially by
    // some of what's between here and a game)
    const q = new URLSearchParams(query), piece = q.has("from");
    const from = piece ? Number(q.get("from")) : 0, size = piece ? Number(q.get("size")) : file.size;
    if (![from, size].every(Number.isSafeInteger) || from < 0 || size < (piece ? 1 : 0) || from + size > file.size || (piece && size > PIECE_MOST)) return say(res, 416, "there's no such piece");
    send("application/octet-stream");
    if (!size) return void res.end();
    const read = createReadStream(join(maps, name), { start: from, end: from + size - 1 });
    if (squeeze && !PACKED.test(name)) {
      res.setHeader("content-encoding", "gzip");
      return pipeline(read, createGzip({ level: 5 }), res, () => {});
    }
    res.setHeader("content-length", size);
    pipeline(read, res, () => {});
  };
  return (req, res) => void answer(req, res).catch((e) => {
    log(`error: ${e instanceof Error ? e.message : e}`);
    if (!res.headersSent) say(res, 500, "something went wrong here");
    else res.destroy();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const web = process.env.ANNWN_WEB ?? "/web";
  const at = { maps: process.env.ANNWN_MAPS ?? "/maps", data: process.env.ANNWN_DATA ?? "/data", game: process.env.ANNWN_GAME ?? "/game", web: existsSync(join(web, "index.html")) ? web : undefined };
  const [does = "serve", name = "", address = ""] = process.argv.slice(2);
  try {
    if (does === "serve") {
      const port = Number(process.env.PORT ?? 8080);
      if (!existsSync(join(at.maps, "world/pack.json"))) throw new Error(`there are no maps in ${at.maps} (its world/pack.json isn't there)`);
      for (const stop of ["SIGTERM", "SIGINT"] as const) process.on(stop, () => process.exit(0));
      http.createServer({ keepAliveTimeout: 65_000 }, annwn(at)).listen(port, () => console.log(`Annwn's server: port ${port}, maps in ${at.maps}${at.web ? `, the web game in ${at.web}` : ""}`));
    } else if (does === "friend") console.log(`${name}'s copies:\n  ${addFriend(at, name, address).join("\n  ")}\nTheir key is inside every one: give them to nobody else.`);
    else if (does === "friends") console.log(friends(at).join("\n") || "nobody yet");
    else if (does === "remove") console.log(removeFriend(at, name) ? `${name}'s key no longer works` : `there's no ${name}`);
    else throw new Error(`"${does}"? It's: friend NAME https://ADDRESS/, friends, remove NAME, or nothing for the server itself`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
