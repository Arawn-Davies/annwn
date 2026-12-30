import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createSign, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { addFriend, annwn } from "./annwn";
import { line, newKey, publicHalf, readLatest, release } from "./release";

const key = newKey(), modulus = publicHalf(key);
let dir = "", game = "", data = "", root = "", friend = "", server: http.Server, asked: string[] = [];
const build = (fill: number, size = 2_500_000) => Buffer.alloc(size, Buffer.from(Array.from({ length: 251 }, (_, i) => (i * fill) & 255)));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "annwn-release-"));
  data = join(dir, "data"), game = join(dir, "game");
  mkdirSync(join(dir, "maps/world"), { recursive: true });
  mkdirSync(data), mkdirSync(game);
  writeFileSync(join(game, "Annwn.nro"), "a Switch's program");
  addFriend({ data, game }, "Dai", "https://annwn.test/");
  friend = readFileSync(join(data, "friends/Annwn-Dai-server.txt"), "utf8").split("\n")[1];
  const listener = annwn({ maps: join(dir, "maps"), data, game, log: () => {} });
  server = http.createServer((req, res) => (asked.push(req.url!), listener(req, res)));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true });
});
beforeEach(() => {
  rmSync(game, { recursive: true });
  mkdirSync(game);
  asked = [];
});

test("each system's build is signed with its number, and one that hasn't changed isn't put up again", () => {
  writeFileSync(join(game, "Annwn.nro"), build(3));
  writeFileSync(join(game, "Annwn.exe"), build(5));
  expect(release(game, "abc1234", key, 1000)).toEqual(["windows", "switch"]);
  expect(release(game, "abc1235", key, 2000)).toEqual([]);
  writeFileSync(join(game, "Annwn.nro"), build(7));
  expect(release(game, "abc1236", key, 500)).toEqual(["switch"]);
  const { switch: nro, windows } = readLatest(game);
  expect([line(nro!.text, "version"), line(nro!.text, "number")]).toEqual(["abc1236", "1001"]);  // (never lower than the last, whatever the clock says)
  expect(line(windows!.text, "version")).toBe("abc1234");
});

const compiler = ["c++", "clang++", "g++"].find((c) => spawnSync(c, ["--version"]).status === 0);
const program = () => {
  const at = join(dir, "launcher_check");
  if (!existsSync(at))
    execFileSync(compiler!, ["-std=c++17", "-O2", "-DARDUDWY_CURL", "-Iports/core/src", "-Iports/core/third_party", "-o", at, "ports/core/test/launcher_check.cpp",
      "ports/launcher/builds.cpp", "ports/launcher/signed.cpp", "ports/core/src/net.cpp", "-lcurl"]);
  return at;
};
const hasCurl = !!compiler && spawnSync(compiler, ["-x", "c++", "-fsyntax-only", "-"], { input: "#include <curl/curl.h>\n" }).status === 0;

test.skipIf(!hasCurl)("the launcher's own check of a signature agrees with node's", () => {
  const is = (text: string, sig: string, by = modulus) => execFileSync(program(), ["good", by, text, sig]).toString().trim();
  for (let k = 0; k < 6; k++) {
    const text = "signed ".repeat(k * 11) + k, sig = sign("sha256", Buffer.from(text), key).toString("hex");
    expect(is(text, sig)).toBe("yes");
    expect(is(`${text} `, sig)).toBe("no");
    expect(is(text, sig.slice(0, -2) + (sig.endsWith("00") ? "01" : "00"))).toBe("no");
  }
  expect(is("x", "")).toBe("no");
  expect(is("x", "0".repeat(768))).toBe("no");
  expect(is("x", "f".repeat(768))).toBe("no");
  expect(is("x", createSign("sha512").update("x").sign(key, "hex"))).toBe("no");
  const other = newKey();
  expect(is("x", sign("sha256", Buffer.from("x"), other).toString("hex"))).toBe("no");
  expect(is("x", sign("sha256", Buffer.from("x"), other).toString("hex"), publicHalf(other))).toBe("yes");
  // a key too short to be worth having
  const short = generateKeyPairSync("rsa", { modulusLength: 1024, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey;
  expect(is("x", sign("sha256", Buffer.from("x"), short).toString("hex"), publicHalf(short))).toBe("no");
}, 60_000);

test.skipIf(!hasCurl)("the launcher fetches the latest, once, and keeps the one before", async () => {
  const shelf = `${mkdtempSync(join(dir, "shelf-"))}/`;
  const run = async (as = friend, at = root) => (await promisify(execFile)(program(), ["fetch", shelf, "switch", ".nro", modulus, at, as])).stdout.trim();
  expect(await run()).toBe("not|The server has no build of the game for this.");
  let clock = 1000;
  const put = (fill: number, version: string) => (writeFileSync(join(game, "Annwn.nro"), build(fill)), release(game, version, key, (clock += 10)));
  put(3, "one");
  expect(await run()).toBe("fetched||one sound");
  expect(readdirSync(shelf).length).toBe(2);
  asked = [];
  expect(await run()).toBe("not||one sound");
  expect(asked).toEqual(["/game/latest.json"]);
  put(5, "two");
  expect(await run()).toBe("fetched||two sound|one sound");
  put(7, "three");
  expect(await run()).toBe("fetched||three sound|two sound");
  expect(readdirSync(shelf).length).toBe(4);
  expect(await run("not-a-key")).toBe("not|The server doesn't know your key.|three sound|two sound");
  expect(await run(friend, "http://127.0.0.1:9/")).toBe("not|The server isn't answering (nothing answers there).|three sound|two sound");

  // one cut off is carried on with
  put(9, "four");
  const four = line(readLatest(game).switch!.text, "number");
  writeFileSync(`${shelf}${four}.part`, build(9).subarray(0, 1_500_000));
  asked = [];
  expect(await run()).toBe("fetched||four sound|three sound");
  expect(asked.length).toBe(2);
  // …and if what there was of it was wrong, it's begun again
  put(11, "five");
  writeFileSync(`${shelf}${line(readLatest(game).switch!.text, "number")}.part`, Buffer.alloc(1_500_000));
  expect(await run()).toBe("fetched||five sound|four sound");

  // the newest gone bad on the card: fetched again
  const five = readdirSync(shelf).filter((n) => n.endsWith(".nro")).sort().at(-1)!, bad = readFileSync(shelf + five);
  bad[99]++;
  writeFileSync(shelf + five, bad);
  expect(await run()).toBe("fetched||five sound|four sound");

  // a build nobody here signed, one signed for another system, and an old one passed off as new: none's taken
  const was = readLatest(game), up = (l: object) => writeFileSync(join(game, "latest.json"), JSON.stringify(l));
  writeFileSync(join(game, "Annwn.nro"), build(13));
  release(game, "theirs", newKey(), (clock += 10));
  expect(await run()).toBe("not|The server's build isn't signed by Annwn's maker, so it was left alone.|five sound|four sound");
  up({ switch: { ...was.switch, text: was.switch!.text.replace("five", "six") } });
  expect(await run()).toContain("isn't signed by");
  writeFileSync(join(game, "Annwn.exe"), build(15));
  release(game, "windows", key, (clock += 10));
  up({ switch: readLatest(game).windows });
  expect(await run()).toContain("isn't signed by");
  // (what's signed isn't what's there)
  put(17, "six");
  writeFileSync(join(game, "Annwn.nro"), build(19));
  expect(await run()).toBe("not|The new build came damaged, twice.|five sound|four sound");
}, 60_000);

test.skipIf(!hasCurl)("the build a game was started again for goes straight in, that once and not when it's started by hand", async () => {
  const shelf = `${mkdtempSync(join(dir, "shelf-"))}/`;
  const run = async (what: string[]) => (await promisify(execFile)(program(), what)).stdout.trim();
  const came = (number: string) => run(["came", shelf, `sdmc:/switch/ardudwy/builds/${number}.nro`]);
  const again = () => run(["again", shelf, "switch", ".nro", modulus, root, friend, "sdmc:/switch/ardudwy/builds/93000.nro"]);
  writeFileSync(join(game, "Annwn.nro"), build(24));
  release(game, "now", key, 94_000, true);
  expect(await came("94000")).toBe("no");  // (nobody was started again for it)
  expect(await again()).toBe("again 94000");
  expect(await came("93000")).toBe("no");  // (the one before, started instead)
  expect(await came("94000")).toBe("straight in");
  expect(await came("94000")).toBe("no");
  expect(await again()).toBe("no");  // (and that it was asked for once is still known)
  writeFileSync(join(shelf, "asked.txt"), "94000");  // (as the builds before this one left it)
  expect(await came("94000")).toBe("straight in");
  writeFileSync(join(shelf, "asked.txt"), `94000 ${Math.floor(Date.now() / 1000) - 3600}`);  // (it never came, an hour ago)
  expect(await came("94000")).toBe("no");
});

test.skipIf(!hasCurl)("a connection's kept from one question to the next, and closed when it's hung up", async () => {
  const seen: string[] = [];
  const lines = http.createServer((req, res) => (seen.push(req.url!), res.end("yes")));
  let made = 0, open = 0;
  lines.on("connection", (s) => (made++, open++, s.on("close", () => open--)));
  await new Promise<void>((ok) => lines.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${(lines.address() as AddressInfo).port}/`;
  const run = execFile(program(), ["hangup", at]);
  await expect.poll(() => seen).toEqual(["/one", "/two", "/three"]);
  expect(made).toBe(2);  // (one and two on the first; three on one of its own, after)
  await expect.poll(() => open).toBe(0);  // (hung up again, and the program's still going)
  expect(run.exitCode).toBe(null);
  run.stdin!.end();
  lines.close();
});

test.skipIf(!hasCurl)("a game that's running starts again for a newer build that says to, once", async () => {
  const shelf = `${mkdtempSync(join(dir, "shelf-"))}/`;
  const run = async (running: string) => (await promisify(execFile)(program(), ["again", shelf, "switch", ".nro", modulus, root, friend, running])).stdout.trim();
  const from = (number: string) => `sdmc:/switch/ardudwy/builds/${number}.nro`;
  writeFileSync(join(game, "Annwn.nro"), build(21));
  release(game, "plain", key, 90_000);
  expect(await run(from("80000"))).toBe("no");  // (newer, but it doesn't say to: whoever's playing is left alone)
  writeFileSync(join(game, "Annwn.nro"), build(23));
  release(game, "now", key, 91_000, true);
  expect(readLatest(game).switch!.text).toContain("\nrestart now\n");
  expect(await run(from("91000"))).toBe("no");  // (it's the one that's running)
  expect(await run("sdmc:/switch/ardudwy/annwn.nro")).toBe("no");  // (not one of the launcher's)
  expect(await run(from("90000"))).toBe("again 91000");
  expect(await run(from("90000"))).toBe("no");  // (it was started again for it, and it didn't come: not over and over)
  // …and not for one that isn't signed
  const was = readLatest(game);
  writeFileSync(join(game, "latest.json"), JSON.stringify({ switch: { ...was.switch, text: was.switch!.text.replace("91000", "92000") } }));
  expect(await run(from("90000"))).toBe("no");
  writeFileSync(join(game, "latest.json"), JSON.stringify(was));
}, 60_000);

test("a build's only given to those with a key, and only by what it is", async () => {
  writeFileSync(join(game, "Annwn.nro"), build(3));
  release(game, "one", key);
  const ask = async (path: string, as = friend) => {
    const r = await fetch(root + path, { headers: { "x-annwn-key": as } });
    return [r.status, (await r.arrayBuffer()).byteLength];
  };
  const sha = line(readLatest(game).switch!.text, "sha256");
  expect((await ask("game/latest.json", "nobody"))[0]).toBe(403);
  expect((await ask(`game/${sha}`, "nobody"))[0]).toBe(403);
  expect(await ask(`game/${sha}?from=2000000&size=1000000`)).toEqual([200, 500_000]);
  expect((await ask(`game/${sha}?from=2500000&size=1`))[0]).toBe(416);
  expect((await ask(`game/${sha}?from=-1&size=1`))[0]).toBe(416);
  for (const no of ["game/Annwn.nro", "game/../data/keys.json", "game/%2e%2e%2fdata%2fkeys.json", "game/"]) expect((await ask(no))[0]).toBe(404);
});
