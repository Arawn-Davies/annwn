import { expect, test } from "vitest";
import { withApron } from "./apron";
import { HIP } from "./body";
import { lookOf, staffLook } from "./looks";

test("an apron hangs down the front of whoever's wearing it, clear of them, facing out", () => {
  for (const n of [0, 1]) {
    const { who } = lookOf(staffLook("pub", n)), g = withApron(undefined, who, 0x202020);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect(min.y).toBeLessThan(HIP - 0.4);
    expect(max.y).toBeGreaterThan(HIP + 0.5);
    expect(max.z).toBeLessThan(-0.04);
    const facing = g.attributes.normal;
    let ahead = 0;
    for (let i = 0; i < facing.count; i++) if (facing.getZ(i) < 0) ahead++;
    expect(ahead / facing.count).toBeGreaterThan(0.95);
  }
}, 60000);
