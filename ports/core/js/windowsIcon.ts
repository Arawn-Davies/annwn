// The logo as a Windows icon, for the program itself (ports/CMakeLists.txt puts it in Annwn.exe): what Explorer, the
// taskbar and the window show.
//   node ports/core/js/windowsIcon.ts public/logo.png OUT.ico
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { encodePng } from "./mapPng.ts";

/** The sizes Windows asks for, at each scale a screen's set to. */
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

type Picture = { width: number; height: number; /** Rows top first, four bytes a pixel. */ rgba: Uint8Array };

/** An 8-bit RGBA PNG's pixels (not interlaced: what the logo is). */
export function decodePng(file: Uint8Array): Picture {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const width = v.getUint32(16), height = v.getUint32(20);
  if (v.getUint8(24) !== 8 || v.getUint8(25) !== 6 || v.getUint8(28) !== 0) throw new Error("the logo must be an 8-bit RGBA PNG, not interlaced");
  const packed: Uint8Array[] = [];
  for (let at = 8; at < file.length; at += 12 + v.getUint32(at)) if (String.fromCharCode(...file.subarray(at + 4, at + 8)) === "IDAT") packed.push(file.subarray(at + 8, at + 8 + v.getUint32(at)));
  const raw = inflateSync(Buffer.concat(packed)), row = width * 4, rgba = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const left = i < 4 ? 0 : rgba[y * row + i - 4], up = y ? rgba[(y - 1) * row + i] : 0, corner = y && i >= 4 ? rgba[(y - 1) * row + i - 4] : 0;
      const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
      const guess = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
      rgba[y * row + i] = raw[y * (row + 1) + 1 + i] + guess;
    }
  }
  return { width, height, rgba };
}

/** A square picture made `size` across, each pixel the mean of what it covers (weighted by how solid that is). */
function shrink({ width, rgba }: Picture, size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4), step = width / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let all = 0, solid = 0;
      const sum = [0, 0, 0];
      for (let j = Math.floor(y * step); j < (y + 1) * step; j++)
        for (let i = Math.floor(x * step); i < (x + 1) * step; i++) {
          const over = (Math.min(j + 1, (y + 1) * step) - Math.max(j, y * step)) * (Math.min(i + 1, (x + 1) * step) - Math.max(i, x * step));
          const at = (j * width + i) * 4, a = over * rgba[at + 3];
          all += over;
          solid += a;
          for (let k = 0; k < 3; k++) sum[k] += a * rgba[at + k];
        }
      const to = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) out[to + k] = solid ? Math.round(sum[k] / solid) : 0;
      out[to + 3] = Math.round(solid / all);
    }
  return out;
}

/** A picture as an icon's bitmap: a header, its rows from the bottom up as blue, green, red, alpha, and which are see-through. */
function bitmap(rgba: Uint8Array, size: number): Uint8Array {
  const maskRow = Math.ceil(size / 32) * 4, out = new Uint8Array(40 + size * size * 4 + size * maskRow), v = new DataView(out.buffer);
  v.setUint32(0, 40, true);
  v.setInt32(4, size, true);
  v.setInt32(8, size * 2, true); // (the picture and the mask, one above the other)
  v.setUint16(12, 1, true);
  v.setUint16(14, 32, true);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = rgba.subarray((y * size + x) * 4), up = size - 1 - y;
      out.set([b, g, r, a], 40 + (up * size + x) * 4);
      if (!a) out[40 + size * size * 4 + up * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
    }
  return out;
}

/** The logo (a square PNG) as an .ico file, at every size (the largest kept as a PNG, as Windows has them). */
export function windowsIcon(logo: Uint8Array): Uint8Array {
  const picture = decodePng(logo);
  const images = SIZES.map((size) => ((px) => (size === 256 ? encodePng(px, size, size, 4) : bitmap(px, size)))(shrink(picture, size)));
  const head = new Uint8Array(6 + 16 * SIZES.length), v = new DataView(head.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, SIZES.length, true);
  let from = head.length;
  images.forEach((image, k) => {
    const at = 6 + 16 * k;
    v.setUint8(at, SIZES[k] % 256);
    v.setUint8(at + 1, SIZES[k] % 256);
    v.setUint16(at + 4, 1, true);
    v.setUint16(at + 6, 32, true);
    v.setUint32(at + 8, image.length, true);
    v.setUint32(at + 12, from, true);
    from += image.length;
  });
  const out = new Uint8Array(from);
  let at = 0;
  for (const part of [head, ...images]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

if (process.argv[1]?.endsWith("windowsIcon.ts")) writeFileSync(process.argv[3], windowsIcon(readFileSync(process.argv[2])));
