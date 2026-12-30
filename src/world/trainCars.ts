import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAR_LENGTH, CEILING, INNER_HALF_WIDTH, SEAT_HEIGHT, seatsIn } from "./carriage";
import { inColour } from "../render/oneShape";
import { type Car, PAINT, type Paint, type Stock } from "./rollingStock";
import { steamEngineBit } from "./steamEngine";

/**
 * One car of a train (rollingStock.ts), its front along -Z: its body's section (straight sides, a curved roof)
 * along its length, the stripe, the window band (`trainWindows`: lit after dark), two doors a side, the
 * underframe and two bogies on their wheels; on one with a cab, a nose sloping back to the cab's screen, with its lights.
 *
 * Every train of a kind's the same, so each sort of car is made once and the rest are copies sharing its shapes and paint
 * (the lamps go on in all of them together): made again for each train, a morning's timetable held the native game up a
 * second. And each is drawn as one shape in its own colours, but for what lights up and what's seen through: seventeen
 * draws a car were most of what a train standing beside you cost.
 */
export function buildCar(car: Car, stock: Stock = "unit"): THREE.Group {
  const mould = mouldOf(car, stock, Infinity)!, made = mould.clone();
  made.userData.mould = mould;
  return made;
}

/** The mould for a sort of car, made in no more than `ms` at a time (none until it's done). */
function mouldOf(car: Car, stock: Stock, ms: number): THREE.Group | undefined {
  const key = `${stock}:${car.kind}:${!!car.turned}`, mould = moulds.get(key);
  if (mould) return mould;
  let making = begun.get(key);
  if (!making) begun.set(key, (making = car.kind === "engine" ? steamEngineBit() : inOneBit(carParts(car.kind === "cab", PAINT[stock], !!car.turned))));
  const from = Date.now();
  for (;;) {
    const bit = making.next();
    if (bit.done) {
      begun.delete(key);
      moulds.set(key, bit.value);
      return bit.value;
    }
    if (Date.now() - from >= ms) return undefined;
  }
}
const moulds = new Map<string, THREE.Group>(), begun = new Map<string, Generator<void, THREE.Group>>();

/** Milliseconds spent on moulds at a time, and the least there is from one lot to the next (so once a frame). */
const MOULDING = 8, MOULDING_GAP = 10;
let moulded = 0;
/** What `buildCar` makes put into `car`, still empty: once its mould's done, a few milliseconds of it a frame. (A line's
 * trains were all made as the first was sent out: ten sorts of car, 300 ms stood still on a PC and seconds on a console.) */
export function fillCar(car: THREE.Group, of: Car, stock: Stock = "unit"): void {
  if (!moulds.has(`${stock}:${of.kind}:${!!of.turned}`)) {
    if (Date.now() - moulded < MOULDING_GAP) return;
    const made = mouldOf(of, stock, MOULDING);
    moulded = Date.now();
    if (!made) return;
  }
  const made = buildCar(of, stock);
  car.add(...made.children);
  car.name = made.name;
  Object.assign(car.userData, made.userData, { cullRadius: undefined }); // (as long as it is now: port.ts)
}
/** The car of a two-car diesel unit: its front one, or a coach like it. */
export const buildTrainCar = (front: boolean): THREE.Group => buildCar({ kind: front ? "cab" : "coach", length: CAR_LENGTH });

const APART = new Set(["trainWindows", "trainWindowsInside", "ceilingLights", "headlights"]);
let coat: THREE.MeshStandardMaterial | undefined;
/** All of `parts` as one shape in its own colours, but those lit or seen through. */
export function inOne(parts: THREE.Group): THREE.Group {
  const making = inOneBit(parts);
  for (;;) {
    const bit = making.next();
    if (bit.done) return bit.value;
  }
}
function* inOneBit(parts: THREE.Group): Generator<void, THREE.Group> {
  yield;
  parts.updateMatrixWorld(true);
  const out = new THREE.Group(), some = new Map<string, { of: THREE.Material; shapes: THREE.BufferGeometry[] }>();
  const take = (m: THREE.Mesh, name: string, coloured: boolean) => {
    const list = some.get(name) ?? { of: m.material as THREE.Material, shapes: [] };
    list.shapes.push(inColour(m, coloured));
    some.set(name, list);
  };
  const all: THREE.Mesh[] = [];
  parts.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh);
  });
  for (const m of all) {
    const apart = APART.has(m.name) ? m.name : APART.has(m.parent?.name ?? "") ? m.parent!.name : undefined;
    take(m, apart ?? "car", !apart);
    yield;
  }
  coat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
  for (const [name, { of, shapes }] of some) {
    const m = new THREE.Mesh(mergeGeometries(shapes)!, name === "car" ? coat : of);
    m.name = name;
    m.castShadow = true;
    out.add(m);
    for (const g of shapes) g.dispose();
    yield;
  }
  return out;
}

/** The windows and the lights inside `car` (and every one like it), on with the street lamps. */
export function lightCar(car: THREE.Group, on: boolean): void {
  const mould = car.userData.mould as THREE.Group | undefined;
  if (!mould || mould.userData.lit === on) return;
  mould.userData.lit = on;
  const w = (car.getObjectByName("trainWindows") as THREE.Mesh | undefined)?.material as THREE.MeshStandardMaterial | undefined;
  if (w) {
    w.emissive.setHex(on ? 0xffe0a0 : 0x000000);
    w.emissiveIntensity = on ? 0.6 : 0;
  }
  // (the lights inside: their colour too, which the native renderer draws)
  const l = (car.getObjectByName("ceilingLights") as THREE.Mesh | undefined)?.material as THREE.MeshStandardMaterial | undefined;
  l?.emissive.setHex(on ? 0xfff2d0 : 0x000000);
  l?.color.setHex(on ? 0xfffaf0 : 0xd8d4c8);
}

/** A carriage in its parts, each named. `tail`: its lamps red, at the back of the train. */
export function carParts(front: boolean, paint: Paint = PAINT.unit, tail = false): THREE.Group {
  const g = new THREE.Group();
  const len = CAR_LENGTH - 0.6, W = 2.8, FLOOR = 1.0, TOP = 3.85;
  const grey = new THREE.MeshStandardMaterial({ color: paint.body, roughness: 0.4, metalness: 0.3 });
  const red = new THREE.MeshStandardMaterial({ color: paint.stripe, roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.1, metalness: 0.5, emissive: 0x000000 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x6a6e73, roughness: 0.4, metalness: 0.7 });
  const yellow = new THREE.MeshStandardMaterial({ color: paint.nose, roughness: 0.5 });
  const lamp = new THREE.MeshStandardMaterial(tail ? { color: 0xd02018, emissive: 0x701008 } : { color: 0xfff6dc, emissive: 0x605a40 });
  const doorM = new THREE.MeshStandardMaterial({ color: paint.doors, roughness: 0.5 });
  const named = <T extends THREE.Object3D>(o: T, name: string) => ((o.name = name), o);
  // the body's section (x across, y up): its outline at each end
  const section = new THREE.Shape();
  section.moveTo(-W / 2 + 0.05, FLOOR);
  section.lineTo(W / 2 - 0.05, FLOOR);
  section.lineTo(W / 2, 3.0);
  section.quadraticCurveTo(W / 2 - 0.1, TOP - 0.05, 0, TOP);
  section.quadraticCurveTo(-W / 2 + 0.1, TOP - 0.05, -W / 2, 3.0);
  section.closePath();
  const noseLen = front ? paint.noseLen : 0;
  // the body, hollow (you ride inside it): the sides below the windows, the roof over them, the pillars between,
  // and an end wall at each end with a doorway through; the stripe and the window band on each side
  const zA = -len / 2 + noseLen, zB = len / 2, bodyLen = zB - zA, zMid = (zA + zB) / 2;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const shell: THREE.BufferGeometry[] = [];
  const BAND_LO = 2.1, BAND_HI = 2.9, SIDE = W / 2 - 0.05;
  for (const s of [-1, 1]) shell.push(box(0.08, BAND_LO - FLOOR, bodyLen, s * SIDE, (FLOOR + BAND_LO) / 2, zMid));
  // (the roof: the section's top as a thin shell, its outer curve out and its inner one back)
  const T = 0.08;
  const roof = new THREE.Shape();
  roof.moveTo(W / 2 - 0.05, BAND_HI);
  roof.lineTo(W / 2, 3.0);
  roof.quadraticCurveTo(W / 2 - 0.1, TOP - 0.05, 0, TOP);
  roof.quadraticCurveTo(-W / 2 + 0.1, TOP - 0.05, -W / 2, 3.0);
  roof.lineTo(-W / 2 + 0.05, BAND_HI);
  roof.lineTo(-W / 2 + 0.05 + T, BAND_HI);
  roof.lineTo(-W / 2 + T, 3.0);
  roof.quadraticCurveTo(-W / 2 + 0.1 + T, TOP - 0.05 - T, 0, TOP - T);
  roof.quadraticCurveTo(W / 2 - 0.1 - T, TOP - 0.05 - T, W / 2 - T, 3.0);
  roof.lineTo(W / 2 - 0.05 - T, BAND_HI);
  roof.closePath();
  const top = new THREE.Mesh(new THREE.ExtrudeGeometry(roof, { depth: bodyLen, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, zA), new THREE.MeshStandardMaterial({ color: paint.roof, roughness: 0.6, metalness: 0.2 }));
  g.add(named(top, "roof"));
  // (the pillars between the windows, at the ends of each bay, and solid where the glass stops short of the ends)
  const glassLen = len - 4;
  const pillarZ = new Set<number>();
  for (const st of seatsIn(front)) pillarZ.add(Math.round((st.z - st.facing * 0.45) * 100) / 100);
  for (const z of pillarZ) for (const s of [-1, 1]) shell.push(box(0.08, BAND_HI - BAND_LO, 0.12, s * SIDE, (BAND_LO + BAND_HI) / 2, z));
  for (const [a, b] of [[zA, noseLen / 2 - glassLen / 2], [noseLen / 2 + glassLen / 2, zB]])
    if (b > a) for (const s of [-1, 1]) shell.push(box(0.08, BAND_HI - BAND_LO, b - a, s * SIDE, (BAND_LO + BAND_HI) / 2, (a + b) / 2));
  // (each end: the section, with a doorway through it)
  const end = new THREE.Shape(section.getPoints(6));
  const doorway = new THREE.Path();
  doorway.moveTo(-0.45, FLOOR);
  doorway.lineTo(-0.45, FLOOR + 2.0);
  doorway.lineTo(0.45, FLOOR + 2.0);
  doorway.lineTo(0.45, FLOOR);
  end.holes.push(doorway);
  for (const z of [zA + 0.03, zB - 0.03]) shell.push(new THREE.ExtrudeGeometry(end, { depth: 0.06, bevelEnabled: false }).translate(0, 0, z - 0.03));
  const bodyG = mergeGeometries(shell.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.deleteAttribute("uv"); return g; }))!;
  bodyG.computeVertexNormals();
  g.add(named(new THREE.Mesh(bodyG, grey), "body"));
  const stripe = new THREE.Mesh(mergeGeometries([-1, 1].map((s) => box(0.04, paint.line?.[0] ?? 0.35, bodyLen, s * (SIDE + 0.05), paint.line?.[1] ?? 1.45, zMid)))!, red);
  // (its own glass, see-through: lit after dark, which the doors' panes and the cab's screen aren't)
  // (each pane one-sided, twice: its outside face lit after dark, as the whole band was; its inside one plain glass,
  // so from your seat you see out, not into a lit amber sheet)
  const pane = (s: number, out: boolean) =>
    new THREE.PlaneGeometry(glassLen, BAND_HI - BAND_LO)
      .rotateY(s * (out ? 1 : -1) * (Math.PI / 2))
      .translate(s * (SIDE + (out ? 0.015 : -0.015)), (BAND_LO + BAND_HI) / 2, noseLen / 2);
  const glassLook = { color: 0x2a3a48, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.35, depthWrite: false };
  const windows = named(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => pane(s, true)))!, new THREE.MeshStandardMaterial(glassLook)), "trainWindows");
  const inside = named(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => pane(s, false)))!, new THREE.MeshStandardMaterial(glassLook)), "trainWindowsInside");
  g.add(stripe, windows, inside);
  // inside: the floor, the lining, the seats in their bays, the racks over the windows, the lights down the middle
  const interior = named(new THREE.Group(), "interior");
  const lining = new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.8 });
  const floorM = new THREE.MeshStandardMaterial({ color: 0x3c4652, roughness: 0.9 });
  const moquette = new THREE.MeshStandardMaterial({ color: paint.seats, roughness: 0.95 });
  const inLen = bodyLen - 0.12, inZ = zMid;
  interior.add(named(new THREE.Mesh(box(INNER_HALF_WIDTH * 2, 0.05, inLen, 0, FLOOR + 0.025, inZ), floorM), "carFloor"));
  const liningG = [box(INNER_HALF_WIDTH * 2, 0.03, inLen, 0, CEILING + 0.015, inZ)];
  for (const s of [-1, 1]) liningG.push(box(0.02, BAND_LO - FLOOR, inLen, s * (INNER_HALF_WIDTH + 0.01), (FLOOR + BAND_LO) / 2, inZ));
  interior.add(named(new THREE.Mesh(mergeGeometries(liningG)!, lining), "lining"));
  const seatG: THREE.BufferGeometry[] = [];
  for (const st of seatsIn(front)) {
    seatG.push(box(0.42, SEAT_HEIGHT - FLOOR, 0.45, st.x, (FLOOR + SEAT_HEIGHT) / 2, st.z));
    seatG.push(box(0.42, 0.65, 0.1, st.x, SEAT_HEIGHT + 0.325, st.z - st.facing * 0.25));
  }
  interior.add(named(new THREE.Mesh(mergeGeometries(seatG)!, moquette), "seats"));
  const racks = mergeGeometries([-1, 1].map((s) => box(0.3, 0.03, glassLen, s * (INNER_HALF_WIDTH - 0.15), BAND_HI + 0.05, noseLen / 2)))!;
  interior.add(named(new THREE.Mesh(racks, steel), "racks"));
  const ceilingLights = named(new THREE.Mesh(box(0.25, 0.02, inLen - 1, 0, CEILING - 0.01, inZ), new THREE.MeshStandardMaterial({ color: 0xd8d4c8, emissive: 0x000000 })), "ceilingLights");
  interior.add(ceilingLights);
  g.add(interior);
  // two doors a side, a quarter of the way in from each end
  const doors = named(new THREE.Group(), "doors");
  for (const s of [-1, 1]) {
    for (const z of [-len / 4, len / 4]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.1, 1.3), doorM);
      d.position.set(s * (W / 2 + 0.03), FLOOR + 1.1, z + noseLen / 2);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 0.9), glass);
      pane.position.set(s * (W / 2 + 0.04), FLOOR + 1.55, z + noseLen / 2);
      doors.add(d, pane);
    }
  }
  g.add(doors);
  // the underframe and the bogies, each on four wheels
  const under = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, len - 6), dark);
  under.position.y = 0.75;
  g.add(under);
  const bogies = named(new THREE.Group(), "bogies");
  const wheelG = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14).rotateZ(Math.PI / 2);
  for (const bz of [-len / 2 + 3.2, len / 2 - 3.2]) {
    const frame = new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(2.2, 0.35, 2.9),
      ...[-1, 1].flatMap(side => [-1.05, 1.05].map(z =>
        new THREE.CylinderGeometry(0.145, 0.145, 0.25, 10).rotateZ(Math.PI / 2).translate(side * 1.06, -0.18, z))),
    ]), dark);
    frame.position.set(0, 0.6, bz);
    bogies.add(frame);
    for (const az of [-1.05, 1.05]) {
      for (const s of [-1, 1]) {
        const w = named(new THREE.Mesh(wheelG, steel), "wheel");
        w.position.set(s * 0.72, 0.42, bz + az);
        bogies.add(w);
      }
    }
  }
  g.add(bogies);
  if (front) {
    // the nose: from the floor sloping back to the roof, yellow; the cab's screen in it, the lights below
    const nose = new THREE.Shape();
    nose.moveTo(0, FLOOR);
    nose.lineTo(noseLen, FLOOR);
    nose.lineTo(noseLen, TOP - 0.1);
    if (noseLen > 2) {
      // (a long one, sloped back from low down)
      nose.lineTo(noseLen * 0.55, 3.35);
      nose.lineTo(noseLen * 0.16, 2.3);
      nose.lineTo(0, 1.7);
    } else {
      nose.lineTo(0.5, 3.1);
      nose.lineTo(0, 2.0);
    }
    nose.closePath();
    const noseG = new THREE.ExtrudeGeometry(nose, { depth: W - 0.1, bevelEnabled: false });
    noseG.rotateY(-Math.PI / 2); // (its x along -z, extruded across)
    noseG.translate((W - 0.1) / 2, 0, -len / 2);
    noseG.computeVertexNormals();
    const noseMesh = new THREE.Mesh(noseG, yellow);
    noseMesh.name = "nose";
    g.add(noseMesh);
    const screen = named(new THREE.Mesh(new THREE.BoxGeometry(W - 0.5, 0.9, 0.05), glass), "cabScreen");
    if (noseLen > 2) {
      screen.position.set(0, 2.82, -len / 2 + noseLen * 0.355 - 0.03);
      screen.rotation.x = Math.atan2(noseLen * 0.39, 1.05);
    } else {
      screen.position.set(0, 2.65, -len / 2 + 0.28);
      screen.rotation.x = 0.55;
    }
    g.add(screen);
    const heads = named(new THREE.Group(), "headlights");
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.2, 0.05), lamp);
      h.position.set(s * 0.9, 1.55, -len / 2 - 0.01);
      heads.add(h);
    }
    g.add(heads);
  }
  g.traverse((o) => (o.castShadow = true));
  return g;
}
