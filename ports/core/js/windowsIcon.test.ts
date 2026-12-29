import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { encodePng } from "./mapPng";
import { decodePng, windowsIcon } from "./windowsIcon";

const logo = readFileSync("public/logo.png");

test("a PNG with see-through parts comes back out as it went in", () => {
  const px = Uint8Array.from({ length: 5 * 3 * 4 }, (_, i) => (i * 37) % 256);
  expect(decodePng(encodePng(px, 5, 3, 4))).toEqual({ width: 5, height: 3, rgba: px });
  expect(decodePng(logo)).toMatchObject({ width: 512, height: 512 });
});

test("the Windows icon has the logo at every size Explorer and the taskbar ask for", () => {
  const ico = windowsIcon(logo), v = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  expect([v.getUint16(0, true), v.getUint16(2, true)]).toEqual([0, 1]); // (an icon, not a cursor)
  const sizes: number[] = [];
  let end = 6 + 16 * v.getUint16(4, true);
  for (let k = 0; k < v.getUint16(4, true); k++) {
    const at = 6 + 16 * k, size = v.getUint8(at) || 256, bytes = v.getUint32(at + 8, true), from = v.getUint32(at + 12, true);
    sizes.push(size);
    expect(v.getUint8(at + 1) || 256).toBe(size);
    expect(v.getUint16(at + 6, true)).toBe(32);
    expect(from).toBe(end); // (one after another, none over another)
    end = from + bytes;
    if (size === 256) {
      const { width, height, rgba } = decodePng(ico.subarray(from, end));
      expect([width, height, rgba[3]]).toEqual([256, 256, 0]); // (the corner's cut round)
      continue;
    }
    // a bitmap: its header, the picture from its bottom row up as blue, green, red, alpha, and a mask
    expect([v.getUint32(from, true), v.getInt32(from + 4, true), v.getInt32(from + 8, true), v.getUint16(from + 14, true)]).toEqual([40, size, size * 2, 32]);
    expect(bytes).toBe(40 + size * size * 4 + size * (Math.ceil(size / 32) * 4));
    const px = (x: number, y: number) => [...ico.subarray(from + 40 + ((size - 1 - y) * size + x) * 4, from + 44 + ((size - 1 - y) * size + x) * 4)];
    expect(px(0, 0)[3]).toBeLessThan(90);
    const [blue, , red, alpha] = px(size >> 1, 1), [seaBlue, , seaRed] = px(1, Math.round(size * 0.62));
    expect(alpha).toBe(255);
    expect(blue).toBeGreaterThan(red); // (dusk at the top)
    expect(seaBlue).toBeGreaterThan(seaRed + 20); // (and the sea low on the left: the right way up)
  }
  expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  expect(end).toBe(ico.length);
});
