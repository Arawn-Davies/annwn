import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { namesIn, zipWith } from "./zip";

/** A zip of nothing. */
const EMPTY = Buffer.concat([Buffer.from([0x50, 0x4b, 5, 6]), Buffer.alloc(18)]);

test("a file's added after what's there, and only once by a name", () => {
  const one = zipWith(EMPTY, "Annwn.app/a.txt", Buffer.from("one")), two = zipWith(one, "Annwn.app/b/ŵ.txt", Buffer.from("two"));
  expect(namesIn(two)).toEqual(["Annwn.app/a.txt", "Annwn.app/b/ŵ.txt"]);
  expect(two.subarray(0, 30)).toEqual(one.subarray(0, 30));
  expect(() => zipWith(two, "Annwn.app/a.txt", Buffer.from("x"))).toThrow(/already/);
  expect(() => zipWith(Buffer.from("not a zip at all, whatever it's called"), "a", Buffer.from("x"))).toThrow(/zip/);
});

test("the system's own unzip reads it", ({ skip }) => {
  try { execFileSync("unzip", ["-v"]); } catch { return skip(); }
  const dir = mkdtempSync(join(tmpdir(), "annwn-zip-"));
  mkdirSync(join(dir, "out"));
  writeFileSync(join(dir, "a.zip"), zipWith(zipWith(EMPTY, "Annwn.app/a.txt", Buffer.from("one")), "Annwn.app/b/c.txt", Buffer.from("two")));
  execFileSync("unzip", ["-q", join(dir, "a.zip"), "-d", join(dir, "out")]);
  expect(readFileSync(join(dir, "out/Annwn.app/b/c.txt"), "utf8")).toBe("two");
  rmSync(dir, { recursive: true });
});
