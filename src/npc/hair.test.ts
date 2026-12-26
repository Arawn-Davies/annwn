import { expect, test } from "vitest";
import * as T from "three";
import { defaults } from "./appearance";
import { dressFigures } from "./avatar";
import { buildHumanFigure } from "./human";

test.each(["Swept","Crop"] as const)("%s covers the crown and back of the head", { timeout: 20000 }, hair => {
  const { group } = buildHumanFigure(4242,true,true);
  dressFigures({...defaults,hair},group);
  const head = group.getObjectByName("head") as T.Mesh;
  // Sample in head-local space, including the independently moving crown.
  head.removeFromParent();
  head.updateMatrixWorld(true);
  const crown = head.getObjectByName("crown") as T.Mesh;
  expect(crown?.isMesh).toBe(true);
  const ray = new T.Raycaster();
  const centre = new T.Vector3(0,0.186,-0.031);
  let exposed = 0;
  for (let az=-80;az<=80;az+=5) for(let el=0;el<=90;el+=5) {
    const dir = new T.Vector3().setFromSphericalCoords(1,(90-el)*Math.PI/180,az*Math.PI/180);
    ray.set(centre.clone().add(dir),dir.negate());
    const hit = ray.intersectObject(head,true)[0];
    // Highlights vary with dye and style. The nearest surface must be hair.
    if (hit?.object !== crown) exposed++;
  }
  expect(exposed).toBe(0);
});
