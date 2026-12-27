import { test, expect } from "vitest";
import * as T from "three";
import { contactShade } from "./contactShade";
import { buildRoadIndex } from "../world/roadIndex";
import { ROAD_LIFT } from "../world/roads";
import { surfaceLift } from "../world/underfoot";
import { meshShape } from "../shared/port";

test("contact shade follows the rendered carriageway and fades away in flight",()=>{
  const root=new T.Group(), subject=new T.Group();
  const update=contactShade(root,true);
  const index=buildRoadIndex([{id:"1",kind:"residential",width:6,points:[0,-10,0,10]}],32);
  const roads=(x:number,z:number)=>surfaceLift(x,z,index,()=>false,()=>3);
  const mesh=root.children[0] as T.Mesh;
  subject.position.set(0,3,0);
  update(subject,()=>3,true,roads);
  expect(subject.position.y).toBeCloseTo(3+ROAD_LIFT);
  expect(mesh.position.y).toBeCloseTo(3+ROAD_LIFT+.036);
  expect(meshShape(mesh).detailKind).toBe(8);
  subject.position.set(4,3,0);
  update(subject,()=>3,true,roads);
  expect(subject.position.y).toBe(3);
  subject.position.y=10;
  update(subject,()=>3,true,roads);
  expect(mesh.visible).toBe(false);
  expect(subject.position.y).toBe(10);
});

test("up a kerb you're raised over a step or two, on your feet either side of it",()=>{
  const root=new T.Group(), subject=new T.Group(), update=contactShade(root,false), up=(x:number)=>x>1 ? .24 : .15;
  let last=.15;
  for(let x=.5;x<2;x+=.025) {
    subject.position.set(x,3,0);
    update(subject,()=>3,true,up);
    const raised=subject.position.y-3;
    expect(raised).toBeGreaterThanOrEqual(last-1e-9);
    expect(raised-last).toBeLessThan(.04);
    last=raised;
  }
  expect(last).toBeCloseTo(.24);
});
