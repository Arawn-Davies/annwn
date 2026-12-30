import * as THREE from "three";
import { expect, test } from "vitest";
import { placeShown } from "./placeShown";

test("what's shown is where three.js has it; what's hidden, and all that hangs from it, isn't gone through", () => {
  const build = () => {
    const root = new THREE.Group(), arm = new THREE.Group(), hand = new THREE.Mesh(), gone = new THREE.Group(), under = new THREE.Mesh();
    root.position.set(3, 1, -4);
    root.rotation.set(0.1, 2, 0);
    arm.position.set(0, 1.2, 0);
    arm.rotation.x = 0.7;
    arm.scale.setScalar(1.1);
    hand.position.z = 0.5;
    root.add(arm.add(hand), gone.add(under));
    gone.visible = false;
    return { root, arm, hand, gone, under };
  };
  const a = build(), b = build();
  a.root.updateMatrixWorld(true);
  placeShown(b.root);
  for (const k of ["root", "arm", "hand"] as const) expect(b[k].matrixWorld.elements).toEqual(a[k].matrixWorld.elements);
  expect(b.under.matrixWorld.equals(new THREE.Matrix4())).toBe(true);
  // moved again, and the hidden shown: all of it's right the next time
  for (const o of [a, b]) (o.root.position.x = 9), (o.gone.visible = true), (o.under.position.y = 2);
  a.root.updateMatrixWorld(true);
  placeShown(b.root);
  for (const k of ["root", "arm", "hand", "gone", "under"] as const) expect(b[k].matrixWorld.elements).toEqual(a[k].matrixWorld.elements);
});
