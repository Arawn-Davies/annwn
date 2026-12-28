import { expect, test } from "vitest";
import * as T from "three";
import { finish } from "../shared/slices";
import { makeJob, type Made } from "./avatar";
import { pedestrianLook } from "./human";
import { lighterMade } from "./lighter";
import { UNIFORMS, uniformJob, type Service } from "./uniforms";

const SERVICES = Object.keys(UNIFORMS) as Service[];
const triangles = (g: T.BufferGeometry | undefined) => (g?.index?.count ?? 0) / 3;
const most = (g: T.BufferGeometry, k: number) => { let m = -Infinity; for (let i = 0; i < g.attributes.position.count; i++) m = Math.max(m, g.attributes.position.getComponent(i, k)); return m; };

function dress(service: Service, sex: "Male" | "Female"): { plain: Made; made: Made; from: number; head: number } {
  const who = { ...pedestrianLook(sex === "Male" ? 0 : 1), sex, hair: sex === "Male" ? "Fade" : "Bun", ...UNIFORMS[service] } as Parameters<typeof makeJob>[0];
  const plain = lighterMade(finish(makeJob(who, "clear")));
  const from = plain.worn!.sheets.cloth?.attributes.position.count ?? 0, head = plain.head!.attributes.position.count;
  return { plain, made: finish(uniformJob(plain, who, service)), from, head };
}

for (const service of SERVICES) for (const sex of ["Male", "Female"] as const) test(`${service}, ${sex.toLowerCase()}: kit on the body and a hat on the head, for few triangles`, () => {
  const { plain, made, from, head } = dress(service, sex), cloth = made.worn!.sheets.cloth!;
  expect(triangles(cloth) - triangles(plain.worn!.sheets.cloth)).toBeGreaterThan(500);
  expect(triangles(cloth) - triangles(plain.worn!.sheets.cloth) + triangles(made.head) - triangles(plain.head)).toBeLessThan(5500);
  const p = cloth.attributes.position, n = cloth.attributes.normal, bone = cloth.attributes.skinIndex, share = cloth.attributes.skinWeight;
  for (const g of [cloth, made.head!]) for (const a of Object.values(g.attributes)) expect(Array.from(a.array).every(Number.isFinite)).toBe(true);
  for (let i = from; i < p.count; i++) {
    // nothing floating off, nor up past the neck, and every piece on one bone
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    if (Math.abs(at[0]) > 0.36 || at[1] < 0.35 || at[1] > 1.58 || Math.abs(at[2]) > 0.34) throw new Error(`${service}: a piece at ${at}`);
    if (share.getX(i) !== 1 || bone.getX(i) > 24) throw new Error(`${service}: bent by ${bone.getX(i)}, ${share.getX(i)}`);
    if (Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) > 0.01) throw new Error("a normal that isn't one");
  }
  // a hat comes up over the head, and the hair stays under it
  expect(most(made.head!, 1)).toBeGreaterThan(0.25);
  let hat = -Infinity;
  for (let i = head; i < made.head!.attributes.position.count; i++) hat = Math.max(hat, made.head!.attributes.position.getY(i));
  if (made.short) expect(most(made.short, 1) + 0.15).toBeLessThan(hat);
  if (made.lengths) expect(most(made.lengths, 1)).toBeLessThan(hat);
}, 60000);

test("what they wear under it is something clothes are made in", () => {
  for (const service of SERVICES) expect(UNIFORMS[service]).toMatchObject({ shoes: "Boots", outerwear: "None", hat: "None" });
});
