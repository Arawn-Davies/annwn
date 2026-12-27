import * as T from "three";
import portraits from "./portraits.json";
import { type Job, finish } from "../shared/slices";

// The QuickJS host has no browser atob. Decode only the selected appearance,
// then reuse the immutable source data for the editor and weather changes.
const cache = new Map<string, T.BufferGeometry>();
/** Base64's bytes. */
export const bytesOf = (encoded: string): Uint8Array => finish(bytesJob(encoded));
function* bytesJob(encoded: string): Job<Uint8Array> {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const sextets = new Uint8Array(128);
  for (let i=0; i<alphabet.length; i++) sextets[alphabet.charCodeAt(i)] = i;
  const bytes = new Uint8Array(Math.floor(encoded.replace(/=+$/, "").length * 3 / 4));
  let value = 0, bits = 0, n = 0;
  for (let i = 0; i < encoded.length && n < bytes.length; i++) {
    value = (value << 6) | sextets[encoded.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) bytes[n++] = value >> (bits -= 8);
    if (i % 65536 === 65535) yield;
  }
  return bytes;
}
function* unpackJob(encoded: string): Job<T.BufferGeometry> {
  const bytes = yield* bytesJob(encoded);
  yield;
  const data = new DataView(bytes.buffer);
  const count = data.getUint16(0, true);
  const position = new Float32Array(3 * count), rgb = new Float32Array(3 * count);
  // Divide out the original base complexion in linear light, retaining
  // lip colour, creases, fingernails and the relief around the eyes.
  const reference = [228, 181, 154];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      position[3*i+j] = data.getInt16(2+9*i+2*j, true) / 20000;
      rgb[3*i+j] = Math.pow(data.getUint8(8+9*i+j) / reference[j], 2.2);
    }
    if (i % 4096 === 4095) yield;
  }
  yield;
  const start = 2 + 9 * count;
  const index = new Uint16Array((bytes.length - start) / 2);
  for (let i = 0; i < index.length; i++) index[i] = data.getUint16(start+2*i, true);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(position, 3));
  g.setAttribute("color", new T.BufferAttribute(rgb, 3));
  g.setIndex(new T.BufferAttribute(index, 1));
  g.setAttribute("normal", new T.BufferAttribute(new Float32Array(3 * count), 3));
  yield;
  yield* facingJob(g);
  return g;
}

/** `g`'s normals, the same as three's computeVertexNormals gives an indexed mesh, a piece at a time (slices.ts). */
export function* facingJob(g: T.BufferGeometry): Job {
  const p = g.attributes.position.array, n = g.attributes.normal.array, index = g.index!.array;
  n.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    if (i % 24576 === 24573) yield;
    const a = 3 * index[i], b = 3 * index[i + 1], c = 3 * index[i + 2];
    const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2], vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z; n[b] += x; n[b + 1] += y; n[b + 2] += z; n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  yield;
  for (let i = 0; i < n.length; i += 3) {
    const by = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1);
    n[i] *= by; n[i + 1] *= by; n[i + 2] *= by;
  }
  g.attributes.normal.needsUpdate = true;
}

/** What portraitMesh copies from, unpacked the first time it's wanted. */
export function* sourceJob(female: boolean, part: "head" | "hand"): Job<T.BufferGeometry> {
  const key = (female ? "female" : "male") + part;
  const source = cache.get(key) ?? (yield* unpackJob(portraits[female ? "female" : "male"][part]));
  cache.set(key, source);
  return source;
}

/** Adapted HM08 meshes and diffuse samples. See LICENSES/MakeHuman.md. */
export function portraitMesh(female: boolean, part: "head" | "hand", skin: number, side = 1) {
  const source = finish(sourceJob(female, part));
  const mesh = source.clone(), c = new T.Color(skin);
  const rgb = mesh.attributes.color;
  for (let i=0; i<rgb.count; i++)
    rgb.setXYZ(i, rgb.getX(i)*c.r, rgb.getY(i)*c.g, rgb.getZ(i)*c.b);
  if (side < 0) mesh.scale(-1, 1, 1);
  // The hand's stored inside out, so it's the unmirrored one that's turned round.
  if ((side < 0) !== (part === "hand")) {
    const idx = mesh.index!.array;
    for (let i=0; i<idx.length; i+=3) {
      const v = idx[i]; idx[i] = idx[i+1]; idx[i+1] = v;
    }
    mesh.computeVertexNormals();
  }
  return mesh;
}
