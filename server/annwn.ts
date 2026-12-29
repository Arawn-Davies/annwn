// Annwn's server: the maps, for games that don't have them (the Windows game in one file), a piece at a time to whoever
// has a key. It only ever reads the maps. README.md has how to run it.
//   node server/annwn.ts                               the server
//   node server/annwn.ts friend NAME https://ADDRESS/  a friend's own copies of the game (Windows, Mac), made in DATA/friends/
//   node server/annwn.ts friends                       who has one
//   node server/annwn.ts remove NAME                   their key no longer works
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import http from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream";
import { pathToFileURL } from "node:url";
import { createGzip } from "node:zlib";
import { copyFor } from "./onefile.ts";
import { zipWith } from "./zip.ts";

type Places = { /** Where the keys and the friends' copies are kept. */ data: string; /** The folder the game's in: Annwn.exe (in one file) for Windows, Annwn-mac.zip. */ game: string };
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
export function addFriend({ data, game }: Places, name: string, server: string): string[] {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,30}$/u.test(name)) throw new Error("a name is letters, numbers, spaces, - and _");
  if (!/^https:\/\/[^\s/?#]+\/([^\s?#]*\/)?$/.test(server)) throw new Error("the server's address must start https:// and end with /");
  const keys = readKeys(data);
  if (Object.values(keys).includes(name)) throw new Error(`${name} has a copy already (remove them first, for a new one)`);
  const key = randomBytes(32).toString("base64url"), copies: [string, Buffer][] = [], as = `Annwn-${name.replaceAll(" ", "-")}`;
  const windows = join(game, "Annwn.exe"), mac = join(game, "Annwn-mac.zip");
  if (existsSync(windows)) copies.push([`${as}.exe`, copyFor(readFileSync(windows), server, key)]);
  if (existsSync(mac)) copies.push([`${as}-mac.zip`, zipWith(readFileSync(mac), MAC_KEY, Buffer.from(JSON.stringify({ server, key })))]);
  if (!copies.length) throw new Error(`there's no game in ${game} (Annwn.exe, Annwn-mac.zip)`);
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

export function annwn({ maps, data, log = console.log }: { maps: string; data: string; log?: (line: string) => void }): http.RequestListener {
  // the list, read again when it's asked for and a minute old
  let list: Map<string, MapFile> = new Map(), listed = 0, listing: Promise<void> | null = null;
  const fresh = () => {
    if (listed && Date.now() - listed < 60_000) return Promise.resolve();
    return (listing ??= listMaps(maps).then((l) => void ((list = l), (listed = Date.now()))).finally(() => (listing = null)));
  };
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
    const who = whose(req.headers["x-annwn-key"]);
    if (!who) return say(res, 403, "This is Annwn's server: it only answers the game.");
    if (req.method !== "GET") return say(res, 405, "no");
    const squeeze = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
    const send = (type: string) => {
      // (cached by nobody on the way: what's here is for whoever has a key; the game keeps its own)
      res.setHeader("content-type", type);
      res.setHeader("cache-control", "private, no-store, no-transform");
    };
    if (path === "/map/index.json") {
      await fresh();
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
  const at = { maps: process.env.ANNWN_MAPS ?? "/maps", data: process.env.ANNWN_DATA ?? "/data", game: process.env.ANNWN_GAME ?? "/game" };
  const [does = "serve", name = "", address = ""] = process.argv.slice(2);
  try {
    if (does === "serve") {
      const port = Number(process.env.PORT ?? 8080);
      http.createServer({ keepAliveTimeout: 65_000 }, annwn(at)).listen(port, () => console.log(`Annwn's server: port ${port}, maps in ${at.maps}`));
    } else if (does === "friend") console.log(`${name}'s copies:\n  ${addFriend(at, name, address).join("\n  ")}\nTheir key is inside them: give them to nobody else.`);
    else if (does === "friends") console.log(friends(at).join("\n") || "nobody yet");
    else if (does === "remove") console.log(removeFriend(at, name) ? `${name}'s key no longer works` : `there's no ${name}`);
    else throw new Error(`"${does}"? It's: friend NAME https://ADDRESS/, friends, remove NAME, or nothing for the server itself`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
