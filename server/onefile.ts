// The Windows game as one file: Annwn.exe with everything it reads beside it (its rules, sounds, font, logo and
// licences) inside, after the program itself, and a friend's copy the server to play from and their key with them.
// The program finds them there: ports/core/src/onefile.cpp.
//   node server/onefile.ts ports/desktop/out/package-windows/Annwn OUT.exe
//
// After the program: each file deflated, then a list of them (JSON), the list's length (4 bytes) and "ANNWNONE".
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const MARK = Buffer.from("ANNWNONE");

/** What's inside: each file's place (from the start of the whole), its size there and its own; and whose copy it is. */
export type Inside = { files: Record<string, [at: number, size: number, raw: number]>; server?: string; key?: string };

function end(list: Inside): Buffer {
  const json = Buffer.from(JSON.stringify(list));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(json.length);
  return Buffer.concat([json, size, MARK]);
}

/** The program with `files` inside it. */
export function oneFile(program: Buffer, files: Record<string, Buffer>): Buffer {
  if (inside(program)) throw new Error("that program has its files inside it already");
  const list: Inside = { files: {} }, parts = [program];
  let at = program.length;
  for (const [name, bytes] of Object.entries(files)) {
    const packed = deflateSync(bytes, { level: 9 });
    list.files[name] = [at, packed.length, bytes.length];
    parts.push(packed);
    at += packed.length;
  }
  return Buffer.concat([...parts, end(list)]);
}

function listAt(file: Buffer): { list: Inside; from: number } | null {
  if (file.length < 12 || !file.subarray(file.length - 8).equals(MARK)) return null;
  const from = file.length - 12 - file.readUInt32LE(file.length - 12);
  return from < 0 ? null : { list: JSON.parse(file.subarray(from, file.length - 12).toString("utf8")), from };
}

/** The list of what's in it, or null: a program by itself. */
export const inside = (file: Buffer): Inside | null => listAt(file)?.list ?? null;

export function fileFrom(file: Buffer, name: string): Buffer | null {
  const f = inside(file)?.files[name];
  return f ? inflateSync(file.subarray(f[0], f[0] + f[1])) : null;
}

/** A friend's copy: it plays from `server`, which knows them by `key`. */
export function copyFor(game: Buffer, server: string, key: string): Buffer {
  const at = listAt(game);
  if (!at) throw new Error("that isn't the game in one file (server/onefile.ts makes it)");
  return Buffer.concat([game.subarray(0, at.from), end({ ...at.list, server, key })]);
}

/** Every file under a folder, by its name from there. */
function filesIn(dir: string, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => {
    const name = under ? `${under}/${e.name}` : e.name;
    if (e.name.startsWith(".") || e.name.startsWith("world")) return [];  // (a map: it's on the server)
    return e.isDirectory() ? filesIn(dir, name) : [name];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) {
    console.error("node server/onefile.ts FOLDER OUT.exe   (the folder ports/desktop/windows/build.sh makes)");
    process.exit(2);
  }
  const program = readdirSync(dir).find((n) => n.endsWith(".exe"));  // (the game, or the launcher)
  if (!program) throw new Error(`there's no program in ${dir}`);
  const files = Object.fromEntries(filesIn(dir).filter((n) => n !== program).map((n) => [n, readFileSync(join(dir, n))]));
  const game = oneFile(readFileSync(join(dir, program)), files);
  writeFileSync(out, game);
  console.log(`${out}: ${(game.length / 1e6).toFixed(1)} MB, ${Object.keys(files).length} files inside`);
}
