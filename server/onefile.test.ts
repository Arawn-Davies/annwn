import { expect, test } from "vitest";
import { copyFor, fileFrom, inside, oneFile } from "./onefile";

const program = Buffer.from("MZ the program");
const files = { "logic.js": Buffer.from("rules ".repeat(1000)), "sounds/sounds.pcm": Buffer.from([1, 2, 3]), "views.json": Buffer.alloc(0) };

test("the program's first, untouched, and every file comes back out of it", () => {
  const one = oneFile(program, files);
  expect(one.subarray(0, program.length)).toEqual(program);
  for (const [name, bytes] of Object.entries(files)) expect(fileFrom(one, name), name).toEqual(bytes);
  expect(fileFrom(one, "nothing.js")).toBeNull();
  expect(one.length).toBeLessThan(program.length + 1000);  // (the rules squeezed)
});

test("a friend's copy has the server and their key, and the same files; another's made from the same game", () => {
  const one = oneFile(program, files);
  const dai = copyFor(one, "https://annwn.test/", "k1"), eira = copyFor(one, "https://annwn.test/", "k2");
  expect(inside(one)).not.toHaveProperty("key");
  expect(inside(dai)).toMatchObject({ server: "https://annwn.test/", key: "k1" });
  expect(inside(eira)).toMatchObject({ key: "k2" });
  expect(fileFrom(dai, "logic.js")).toEqual(files["logic.js"]);
  expect(inside(copyFor(dai, "https://other.test/", "k3"))).toMatchObject({ server: "https://other.test/", key: "k3" });
});

test("a program by itself has nothing in it, and isn't taken for the game in one file", () => {
  expect(inside(program)).toBeNull();
  expect(() => copyFor(program, "https://annwn.test/", "k")).toThrow(/one file/);
  expect(() => oneFile(oneFile(program, files), files)).toThrow(/already/);
});
