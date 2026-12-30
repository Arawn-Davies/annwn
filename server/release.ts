// A build of the game put up for the launchers (ports/launcher): the server's game folder says which is the latest for each
// system, in latest.json, and each is signed here, with a key that never goes to the server. A launcher starts nothing that
// isn't signed with it: whoever's between it and the server, or on the server, can't give it a program of their own.
//   node server/release.ts key                    make the signing key, once, and say its public half
//   node server/release.ts GAMEFOLDER VERSION     sign what's in the folder: Annwn.exe, Annwn-mac.zip, Annwn.nro
//   node server/release.ts GAMEFOLDER VERSION restart     and have those playing an older one (on a Switch) start again for it
// The key's in ~/.annwn/signing-key.pem, or where ANNWN_SIGNING_KEY says. Lose it, and every launcher has to be given out again.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/** What each system's build is called in the game folder. */
export const BUILDS = { windows: "Annwn.exe", mac: "Annwn-mac.zip", switch: "Annwn.nro" } as const;
export type System = keyof typeof BUILDS;
/** What's said of a build, and that saying signed (hex). The launcher reads the lines it's checked, and nothing else. */
export type Signed = { text: string; sig: string };
export type Latest = Partial<Record<System, Signed>>;

/** One of the lines: "size 123". */
export const line = (text: string, name: string) => new RegExp(`^${name} (.+)$`, "m").exec(text)?.[1] ?? "";

export function readLatest(game: string): Latest {
  const at = join(game, "latest.json");
  return existsSync(at) ? JSON.parse(readFileSync(at, "utf8")) : {};
}

/** Sign each build that isn't the one that's up already. Its number's the time it was put up: a launcher takes only a higher
 * one than it has, so an old build can't be passed off as a new one (and going back to one is putting it up again). */
export function release(game: string, version: string, key: string, now = Math.floor(Date.now() / 1000), restart = false): System[] {
  if (!/^[\w.-]{1,40}$/.test(version)) throw new Error("a version is letters, numbers, . - and _");
  const latest = readLatest(game), put: System[] = [], secret = createPrivateKey(key);
  for (const [system, name] of Object.entries(BUILDS) as [System, string][]) {
    if (!existsSync(join(game, name))) continue;
    const bytes = readFileSync(join(game, name)), sha256 = createHash("sha256").update(bytes).digest("hex"), was = latest[system];
    if (was && line(was.text, "sha256") === sha256) continue;
    const number = Math.max(now, was ? Number(line(was.text, "number")) + 1 : 0);
    const text = `annwn build\nsystem ${system}\nnumber ${number}\nversion ${version}\nsize ${bytes.length}\nsha256 ${sha256}\n${restart ? "restart now\n" : ""}`;
    latest[system] = { text, sig: sign("sha256", Buffer.from(text), secret).toString("hex") };
    put.push(system);
  }
  if (put.length) {
    writeFileSync(join(game, "latest.json.new"), JSON.stringify(latest, null, 1));
    renameSync(join(game, "latest.json.new"), join(game, "latest.json"));
  }
  return put;
}

/** The public half of a key, as ports/launcher/publickey.h has it: its modulus, in hex (the exponent's 65537). */
export const publicHalf = (key: string) => Buffer.from(createPublicKey(key).export({ format: "jwk" }).n!, "base64url").toString("hex");

export const newKey = () => generateKeyPairSync("rsa", { modulusLength: 3072, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.env.ANNWN_SIGNING_KEY ?? join(homedir(), ".annwn/signing-key.pem"), [what = "", version = "", also = ""] = process.argv.slice(2);
  try {
    if (what === "key") {
      if (!existsSync(at)) {
        mkdirSync(dirname(at), { recursive: true, mode: 0o700 });
        writeFileSync(at, newKey(), { mode: 0o600, flag: "wx" });
      }
      console.log(publicHalf(readFileSync(at, "utf8")));
    } else {
      if (!what || !version) throw new Error("it's: node server/release.ts GAMEFOLDER VERSION (or: key)");
      if (also && also !== "restart") throw new Error(`what's "${also}"? After the version there's only: restart`);
      if (!existsSync(at)) throw new Error("there's no signing key here (node server/release.ts key makes one)");
      const put = release(what, version, readFileSync(at, "utf8"), undefined, also === "restart");
      console.log(put.length ? `up now, as ${version}: ${put.map((s) => BUILDS[s]).join(", ")}` : "nothing's changed: they're all up already");
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
