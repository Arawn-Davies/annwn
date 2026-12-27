import { expect, test } from "vitest";
import * as T from "three";
import { WEAPONS } from "../combat/weapons";
import { buildWeaponMesh } from "../combat/weaponMesh";
import { defaults } from "./appearance";
import { dressFigures } from "./avatar";
import { buildHumanFigure } from "./human";
import { bodyPoints, type Point } from "./testPoints";

type Figure = ReturnType<typeof buildHumanFigure>;
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Little"] as const;

/** How far each point is from the nearest of a gun's faces, and whether it's behind it (less than nothing). */
function gaps(f: Figure, gun: T.Object3D, points: Point[]): number[] {
  f.group.updateMatrixWorld(true);
  const into = f.group.matrixWorld.clone().invert(), tri: T.Triangle[] = [], all: T.Triangle[] = [], round = new T.Box3().setFromPoints(points.map((p) => new T.Vector3(p.x, p.y, p.z))).expandByScalar(0.03), box = new T.Box3();
  gun.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const p = (o.geometry as T.BufferGeometry).getAttribute("position"), m = into.clone().multiply(o.matrixWorld);
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(p, i + k).applyMatrix4(m));
      all.push(new T.Triangle(a, b, c));
      if (box.setFromPoints([a, b, c]).intersectsBox(round)) tri.push(all[all.length - 1]);
    }
  });
  const near = new T.Vector3(), at = new T.Vector3(), way = new T.Vector3(), hit = new T.Vector3();
  // (inside if, whichever way you look out of it, you see the backs of more faces than fronts)
  const rays = [[0.31, 0.83, 0.46], [-0.72, 0.21, -0.66], [0.58, -0.61, -0.54], [-0.36, -0.88, 0.31], [0.93, 0.17, -0.32], [-0.22, 0.41, 0.88], [0.14, -0.35, 0.93]].map((d) => new T.Ray(new T.Vector3(), new T.Vector3(...d).normalize()));
  const inside = () => rays.every((ray) => {
    ray.origin.copy(at);
    let backs = 0;
    for (const t of all) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) backs += t.getNormal(way).dot(ray.direction) > 0 ? 1 : -1;
    return backs > 0;
  });
  return points.map((p) => {
    at.set(p.x, p.y, p.z);
    let least = Infinity;
    for (const t of tri) least = Math.min(least, t.closestPointToPoint(at, near).distanceTo(at));
    return least < 0.03 && inside() ? -least : least;
  });
}
const some = (points: Point[], bone: RegExp, most = 260) => { const all = points.filter((p) => bone.test(p.bone)), step = Math.max(1, Math.floor(all.length / most)); return all.filter((_, i) => i % step === 0); };

for (const sex of ["Male", "Female"] as const) test(`${sex}: every weapon's held, the palm against it and the fingers closed round it`, () => {
  const f = buildHumanFigure(4242, true, true);
  dressFigures({ ...defaults, sex }, f.group);
  for (const { id, slot } of WEAPONS) {
    if (id === "fists") continue;
    const gun = buildWeaponMesh(id)!, two = gun.userData.other !== undefined;
    f.hold(gun, slot !== "melee");
    for (const aiming of two ? [true, false] : [true]) {
      f.animate(0, 0, aiming);
      const points = bodyPoints(f.group, ["bodySkin"]);
      for (const side of two ? ["right", "left"] : ["right"]) {
        const what = `${id}, ${side}, ${aiming ? "aimed" : "carried"}`;
        const palm = gaps(f, gun, some(points, new RegExp(`^${side}Hand$`)));
        expect(Math.min(...palm.map(Math.abs)), `${what}: palm`).toBeLessThan(0.006);
        expect(Math.min(...palm), `${what}: into the palm`).toBeGreaterThan(-0.014);
        for (const finger of ["Middle", "Ring", "Little"]) {
          const g = gaps(f, gun, some(points, new RegExp(`^${side}${finger}`), 160));
          expect(Math.min(...g.map(Math.abs)), `${what}: ${finger}`).toBeLessThan(0.012);
          expect(Math.min(...g), `${what}: into the ${finger}`).toBeGreaterThan(-0.012);
        }
      }
    }
  }
}, 120_000);

test("a finger's on the trigger, and it's the first", () => {
  const f = buildHumanFigure(4242, true, true);
  dressFigures(defaults, f.group);
  for (const { id, slot } of WEAPONS) {
    const gun = buildWeaponMesh(id);
    if (!gun?.userData.grip?.trigger) continue;
    f.hold(gun, slot !== "melee");
    f.animate(0, 0, true);
    const tip = bodyPoints(f.group, ["bodySkin"]).filter((p) => p.bone === "rightIndex3");
    f.group.updateMatrixWorld(true);
    const at = f.group.worldToLocal(gun.localToWorld(new T.Vector3(...(gun.userData.grip.trigger as [number, number, number]))));
    expect(Math.min(...tip.map((p) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z))), id).toBeLessThan(0.011);
  }
});

test("a wrist's never bent further than one goes", () => {
  const f = buildHumanFigure(4242, true, true);
  dressFigures(defaults, f.group);
  for (const { id, slot } of WEAPONS) {
    const gun = buildWeaponMesh(id);
    if (!gun) continue;
    f.hold(gun, slot !== "melee");
    for (const [aiming, pitch] of [[true, 0], [true, 0.5], [true, -0.5], [false, 0]] as const) {
      f.animate(0, pitch, aiming);
      for (const side of ["right", "left"]) {
        const wrist = f.group.getObjectByName(`${side}Wrist`)!, along = new T.Vector3(0, -1, 0);
        expect(along.clone().applyQuaternion(wrist.quaternion).angleTo(along), `${id} ${side} ${aiming} ${pitch}`).toBeLessThan(1.36);
      }
    }
  }
});

test("with nothing in them the hands hang loose: fingers together and a little curled", () => {
  const f = buildHumanFigure(4242, true, true);
  dressFigures(defaults, f.group);
  f.animate(0);
  const points = bodyPoints(f.group, ["bodySkin"]);
  for (const side of ["right", "left"]) {
    const tips = FINGERS.slice(1).map((n) => { const p = points.filter((q) => q.bone === `${side}${n}3`); expect(p.length, n).toBeGreaterThan(20); return new T.Vector3(p.reduce((s, q) => s + q.x, 0) / p.length, p.reduce((s, q) => s + q.y, 0) / p.length, p.reduce((s, q) => s + q.z, 0) / p.length); });
    expect(tips[0].distanceTo(tips[3]), side).toBeLessThan(0.085); // (it was 0.12, spread like a star)
    // curled in towards the thigh
    const knuckles = points.filter((q) => q.bone === `${side}Middle1`), in1 = (x: number) => (side === "right" ? -x : x);
    expect(in1(tips[1].x) - in1(knuckles.reduce((s, q) => s + q.x, 0) / knuckles.length), side).toBeGreaterThan(0.012);
  }
});

test("stood still with a gun in both hands, nothing's worked out again", () => {
  const f = buildHumanFigure(4242, true, true);
  dressFigures(defaults, f.group);
  f.hold(buildWeaponMesh("assault_rifle"), true);
  const bent = (f.group.getObjectByName("bodySkin") as T.SkinnedMesh).userData.bent as { version: number };
  const frame = (pitch: number) => { f.animate(0, pitch, true); (f.group.userData.bend as () => void)(); return bent.version; };
  frame(0.1);
  const was = frame(0.1);
  expect(frame(0.1)).toBe(was);
  expect(frame(0.2)).toBeGreaterThan(was);
});

test("carrying a long gun, the elbow hangs: it isn't held out to the side", () => {
  const f = buildHumanFigure(4242, true, true), at = (k: number) => (f.group.userData.joints as T.Object3D[])[k].getWorldPosition(new T.Vector3());
  dressFigures(defaults, f.group);
  for (const id of ["assault_rifle", "shotgun", "sniper", "smg", "rocket_launcher"]) {
    f.hold(buildWeaponMesh(id), true);
    f.animate(0, 0, false);
    f.group.updateMatrixWorld(true);
    expect(at(2).y - at(3).y, id).toBeGreaterThan(0.12);
  }
});
