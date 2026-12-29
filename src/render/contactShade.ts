import * as T from "three";

/** Analytic contact shade for the two foreground subjects. No shadow map pass
 * or texture upload. The same local coordinates drive the native fragment shader. */
export const CONTACT_GLSL = `
float contactOpacity(vec2 p) {
  vec2 q = p * p;
  float r = dot(q, q);
  return (1.0 - smoothstep(0.11, 1.0, r)) * (1.0 - 0.36 * min(1.0, dot(q,q*0.85)));
}
`;

const SOLE=.1, STRIDE=.35; // metres: how far your feet reach round you, and how far ahead a kerb's stepped up for

export function contactShade(parent:{ add:(o:T.Object3D)=>unknown }, vehicle:boolean) {
  const material = new T.MeshBasicMaterial({
    color:0x0c1016, transparent:true, depthWrite:false, polygonOffset:true,
    polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  });
  material.userData.detailKind=8;
  material.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 vFootprint;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\n vFootprint=position.xz;");
    shader.fragmentShader="varying vec2 vFootprint;\n"+CONTACT_GLSL+shader.fragmentShader.replace(
      "#include <color_fragment>", "#include <color_fragment>\n diffuseColor.a*=contactOpacity(vFootprint);");
  };
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2).rotateX(-Math.PI/2),material);
  mesh.name=vehicle?"carContact":"footContact";
  mesh.renderOrder=-1;
  mesh.visible=false;
  parent.add(mesh);
  // (how far it's put up now, and where: up a kerb over a step or two, not all at once)
  let raised:number|undefined, lastX=0, lastZ=0;
  /** `lift`: how far over the ground (at a height) what's drawn underfoot is (underfoot.ts). Feet are never below it:
   * on top of the highest of what's under them, and started up a kerb a step before it. */
  return (subject:T.Object3D, floor:(x:number,z:number,y?:number)=>number, enabled:boolean, lift?:(x:number,z:number,floor:number)=>number, scale?:T.Vector3)=>{
    mesh.visible=false;
    if(!enabled || !subject.visible) { raised=undefined; return; }
    const {x,y,z}=subject.position;
    const ground=floor(x,z,y);
    const height=Math.max(0,y-ground);
    if(!Number.isFinite(ground) || ground>y+.32 || height>1.4) { raised=undefined; return; }
    // Only adjust the visual root. Physics and save positions stay in terrain space.
    const at=(dx:number,dz:number)=>{
      const there=dx || dz ? floor(x+dx,z+dz,y) : ground;
      return lift && Number.isFinite(there) ? lift(x+dx,z+dz,there) : 0;
    };
    const gone=Math.hypot(x-lastX,z-lastZ), most=.01+.8*gone;
    const under=vehicle ? at(0,0) : Math.max(at(0,0),at(SOLE,0),at(-SOLE,0),at(0,SOLE),at(0,-SOLE));
    const wanted=!vehicle && gone>1e-4 && gone<1 ? Math.max(under,at((x-lastX)/gone*STRIDE,(z-lastZ)/gone*STRIDE)) : under;
    const eased=raised===undefined ? wanted : Math.min(raised+most,Math.max(raised-most,wanted));
    const offset=vehicle ? eased : Math.max(under,eased);
    raised=offset; lastX=x; lastZ=z;
    subject.position.y+=offset*Math.max(0,1-height/.5);
    material.opacity=(vehicle ? .67 : .49)*Math.max(0,1-height/1.4);
    mesh.position.set(x,ground+offset+.036,z);
    if(vehicle) {
      mesh.rotation.copy(subject.rotation);
      mesh.scale.set(1.13*(scale?.x??1),1,2.34*(scale?.z??1));
    } else {
      mesh.rotation.y=subject.rotation.y;
      mesh.scale.set(.42,1,.5);
    }
    mesh.visible=true;
  };
}
