// A file added to a zip, nothing else in it touched: how a friend's copy of the Mac app gets their key.
import { crc32 } from "node:zlib";

const END = 0x06054b50, ENTRY = 0x02014b50, LOCAL = 0x04034b50;

/** Where the list of what's in a zip is, and how many are. */
function listed(zip: Buffer): { end: number; from: number; size: number; count: number } {
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--)
    if (zip.readUInt32LE(at) === END) return { end: at, count: zip.readUInt16LE(at + 10), size: zip.readUInt32LE(at + 12), from: zip.readUInt32LE(at + 16) };
  throw new Error("that isn't a zip");
}

/** The names of what's in it. */
export function namesIn(zip: Buffer): string[] {
  const { from, count } = listed(zip), out: string[] = [];
  for (let k = 0, at = from; k < count; k++) {
    if (zip.readUInt32LE(at) !== ENTRY) throw new Error("that zip's list is damaged");
    const name = zip.readUInt16LE(at + 28);
    out.push(zip.toString("utf8", at + 46, at + 46 + name));
    at += 46 + name + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return out;
}

/** The zip with a small file more in it (kept as it is, not squeezed). */
export function zipWith(zip: Buffer, name: string, body: Buffer): Buffer {
  const { end, from, size, count } = listed(zip), called = Buffer.from(name);
  if (namesIn(zip).includes(name)) throw new Error(`that zip has a ${name} already`);
  // (what's the same in the file's own header and in the list: version, flags, not squeezed, a time, its sum, sizes, its name's length)
  const same = Buffer.alloc(26);
  same.writeUInt16LE(20, 0);
  same.writeUInt16LE(0x800, 2);  // (its name's in UTF-8)
  same.writeUInt16LE(0x5a21, 8);  // (1 January 2025: a zip's dates)
  same.writeUInt32LE(crc32(body), 10);
  same.writeUInt32LE(body.length, 14);
  same.writeUInt32LE(body.length, 18);
  same.writeUInt16LE(called.length, 22);
  const local = Buffer.alloc(4), entry = Buffer.alloc(6), rest = Buffer.alloc(14);
  local.writeUInt32LE(LOCAL);
  entry.writeUInt32LE(ENTRY);
  entry.writeUInt16LE((3 << 8) | 20, 4);  // (made on Unix, so it has permissions:)
  rest.writeUInt32LE((0o100644 << 16) >>> 0, 6);
  rest.writeUInt32LE(from, 10);
  const added = Buffer.concat([local, same, called, body]), last = Buffer.from(zip.subarray(end));
  last.writeUInt16LE(count + 1, 8);
  last.writeUInt16LE(count + 1, 10);
  last.writeUInt32LE(size + entry.length + same.length + rest.length + called.length, 12);
  last.writeUInt32LE(from + added.length, 16);
  return Buffer.concat([zip.subarray(0, from), added, zip.subarray(from, from + size), entry, same, rest, called, last]);
}
