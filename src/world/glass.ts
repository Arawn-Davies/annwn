import * as THREE from "three";

/**
 * Window glass with a room behind it. Few of a town's buildings have their furnished rooms built (those nearest
 * you), and clear glass on the rest showed them hollow, with the sky in at the back. So the glass works out, for
 * each pixel, what you'd see of a room behind it as you look in from where you stand: its walls, floor, ceiling,
 * furniture and curtains. After dark some are lit and some aren't.
 *
 * Each vertex carries its place in its window (the `pane` attribute; in a native pack, its colour's four bytes):
 * metres along from the window's middle, metres above the floor, the building's own number, and the window's width.
 */
export const paneOf = (along: number, up: number, id: number, width: number): [number, number, number, number] => [along / 8 + 0.5, up / 3, paneSeed(id), Math.min(1, width / 4)];
/** A building's number from 0 to 1, by its id. */
export const paneSeed = (id: number): number => ((Math.imul(id | 0, 0x9e3779b1) >>> 8) & 0xffff) / 65535;

export const MAX_PANES = 16;
export const damagedPanes = new Float32Array(MAX_PANES*8);

/** GLSL ES 3, both games'. `p`: the glass's place; `N`: its way out; `eye`: from the eye to it. */
export const GLASS_GLSL = `
uniform vec4 uPaneHits[${MAX_PANES*2}];
bool paneGone = false; // (set by fracture: its glass is out here, and what's left is the room behind)
float paneHash(float n) { return fract(sin(n) * 43758.5453); }
// A radial fracture with irregular spokes and short connecting cracks.
// Only damaged windows pay for the fracture pattern. From: from the eye to the glass, exact however far out on the map.
float fracture(vec3 from, vec3 eye) {
  for (int i=0;i<${MAX_PANES*2};i+=2) {
    vec4 a=uPaneHits[i];
    if (a.w==0.0) break;
    vec3 d=from-(a.xyz-eye);
    if (dot(d,d)>36.0) continue;
    vec4 b=uPaneHits[i+1];
    float along=dot(d.xz,b.xy);
    if (abs(d.y)>b.z+0.02 || abs(along)>abs(a.w)+0.02 || abs(dot(d.xz,vec2(b.y,-b.x)))>0.66) continue;
    vec2 p=vec2(along-b.w,d.y);
    float r=length(p);
    float angle=atan(p.y,p.x+0.00001);
    if (a.w<0.0) {
      // shot out: jagged teeth of it left standing in the frame, their edges catching the light
      float side=abs(a.w)-abs(along), end=b.z-abs(d.y), edge=min(side,end);
      float s=side<end ? d.y*5.0+(along<0.0 ? 40.0 : 80.0) : along*5.0+(d.y<0.0 ? 120.0 : 160.0);
      float tooth=floor(s)+floor(fract(a.x)*64.0)+floor(fract(a.z)*64.0)*7.0, t=fract(s), tip=0.2+0.6*paneHash(tooth);
      float deep=min(0.04+0.34*paneHash(tooth+0.37), 0.4*min(abs(a.w),b.z));
      float reach=0.012+deep*(t<tip ? t/tip : (1.0-t)/(1.0-tip));
      if (edge>reach) { paneGone = true; return 0.0; }
      return 0.12+0.88*smoothstep(0.016,0.004,reach-edge);
    }
    float twist=angle*1.91+0.07*sin(31.0*r+angle*3.0);
    float spoke=abs(fract(twist)-0.5)*r*0.52;
    float ring=abs(fract(r*7.0+0.24*sin(angle*5.0))-0.5)/7.0;
    float line=min(spoke,ring+step(0.44,paneHash(floor(twist)))*0.1);
    return (1.0-smoothstep(0.001,0.008,line))*(1.0-smoothstep(0.24,0.88,r));
  }
  return 0.0;
}
// the colour of what's behind the glass (rgb), and how brightly lit it is after dark (a)
vec4 roomBehind(vec3 p, vec3 N, vec3 eye, vec4 pane) {
  // (which way's along the pane; one lying flat, a rooflight's, has any)
  vec3 T = abs(N.y) > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(N.z, 0.0, -N.x));
  float along = (pane.x - 0.5) * 8.0, up = pane.y * 3.0, w = pane.w * 4.0;
  // which window this is: its middle's place along the wall, and its floor
  float middle = floor(dot(p, T) - along + 0.5), storey = floor(p.y - up + 0.5);
  float home = pane.z * 311.0;
  float s = paneHash(home + middle * 0.731 + storey * 3.17);
  float s2 = paneHash(s * 91.7 + 1.3), s3 = paneHash(s * 47.3 + 7.7);
  vec3 d = normalize(vec3(dot(eye, T), eye.y, -dot(eye, N)));
  d.z = max(d.z, 0.02);
  vec3 o = vec3(along + (s - 0.5) * 0.9, up, 0.0);
  float half_ = max(1.7, w * 0.5 + 0.7), deep = 3.2 + 1.4 * s2, high = 2.42;
  float tx = ((d.x > 0.0 ? half_ : -half_) - o.x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x);
  float ty = ((d.y > 0.0 ? high : 0.0) - o.y) / (abs(d.y) < 1e-4 ? 1e-4 : d.y);
  float tz = deep / d.z;
  vec3 paper = mix(mix(vec3(0.62, 0.57, 0.47), vec3(0.50, 0.53, 0.50), step(0.5, s2)), vec3(0.60, 0.50, 0.42), step(0.8, s3));
  vec3 col;
  float t;
  if (tz < tx && tz < ty) {
    t = tz;
    vec2 q = (o + d * t).xy;
    col = paper * 0.8;
    float door = step(abs(q.x - half_ * (s3 - 0.5)), 0.42) * step(q.y, 2.0);
    col = mix(col, vec3(0.42, 0.36, 0.28), door);
    float frame = step(abs(q.x + half_ * 0.55 * sign(s3 - 0.5)), 0.42) * step(abs(q.y - 1.55), 0.3);
    col = mix(col, vec3(0.16, 0.20, 0.22) + 0.25 * s, frame);
  } else if (tx < ty) {
    t = tx;
    col = paper * 0.62;
    vec3 q = o + d * t;
    float shelf = step(abs(q.z - 2.0), 0.6) * step(q.y, 1.9);
    col = mix(col, vec3(0.25, 0.18, 0.12) * (0.7 + 0.6 * step(0.5, fract(q.y * 2.6))), shelf);
  } else {
    t = ty;
    col = d.y > 0.0 ? vec3(0.66, 0.65, 0.61) : mix(vec3(0.24, 0.18, 0.13), vec3(0.20, 0.21, 0.24), step(0.5, s3));
  }
  // a sofa or a table, part way back
  float zs = 1.1 + 0.9 * s3, ts = zs / d.z;
  if (ts < t) {
    vec3 q = o + d * ts;
    float top = 0.72 + 0.16 * s2;
    if (q.y < top && abs(q.x - (s2 - 0.5) * 1.2) < 0.85) {
      col = mix(vec3(0.30, 0.13, 0.11), mix(vec3(0.15, 0.20, 0.26), vec3(0.30, 0.27, 0.22), step(0.6, s)), step(0.3, s)) * (0.6 + 0.5 * q.y);
      t = ts;
    }
  }
  float back = clamp((d * t).z / deep, 0.0, 1.0);
  col *= mix(0.85, 0.20, sqrt(back)); // (daylight falls off from the window)
  // the curtains, close behind the glass; a blind, or nets
  vec2 c = vec2(along, up) + d.xy / d.z * 0.09;
  float edge = w * 0.5 * (0.52 + 0.26 * s2);
  vec3 cloth = mix(mix(vec3(0.58, 0.52, 0.43), vec3(0.30, 0.34, 0.40), step(0.45, s3)), vec3(0.42, 0.17, 0.15), step(0.86, s3));
  float fold = 0.72 + 0.28 * sin(c.x * 46.0 + s * 6.0);
  float drawn = w < 2.0 && s < 0.72 ? step(edge, abs(c.x)) : 0.0;
  col = mix(col, cloth * fold * 0.62, drawn);
  if (s > 0.72 && s < 0.86 && w < 2.0) col = mix(col, vec3(0.62, 0.60, 0.55) * 0.75, step(1.95 - 0.5 * s3, c.y));
  if (s > 0.9 && w < 2.0) col = mix(col, vec3(0.70, 0.70, 0.68) * (0.8 + 0.2 * fold), 0.62);
  float lit = step(0.52, paneHash(home + storey * 1.7 + floor(middle / 4.0) * 2.3)) * (0.55 + 0.45 * s2);
  return vec4(col, lit);
}
`;

/** Which buildings have their rooms built (paneSeed of each): their glass is clear, close to. The rest: -1. */
const MOST_FURNISHED = 24;
const furnished = { value: new Array<number>(MOST_FURNISHED).fill(-1) };
export function setFurnished(ids: Iterable<number>): void {
  furnished.value.fill(-1);
  let k = 0;
  for (const id of ids) if (k < MOST_FURNISHED) furnished.value[k++] = paneSeed(id);
}

/** The web game's window glass. `clear`..`opaque`: how far off a furnished room's glass turns from clear to its own. */
export function glassMaterial(clear: number, opaque: number, nearOpacity: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0, transparent: true, depthWrite: false });
  m.name = "glass"; // (its look, for the native bake: materials.ts)
  m.customProgramCacheKey = () => "glass-with-rooms";
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPaneHits = { value: damagedPanes };
    shader.uniforms.furnished = furnished;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 pane;\nvarying vec4 vPane;\nvarying vec3 vPanePos;\nvarying vec3 vPaneNormal;\nvarying vec3 vPaneEye;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPane = pane;\nvPanePos = position;\nvPaneNormal = normal;\nvPaneEye = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float furnished[${MOST_FURNISHED}];\nvarying vec4 vPane;\nvarying vec3 vPanePos;\nvarying vec3 vPaneNormal;\nvarying vec3 vPaneEye;\nvec4 room;\n${GLASS_GLSL}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nroom = roomBehind(vPanePos, normalize(vPaneNormal), vPaneEye, vPane);\nfloat struck = fracture(vPaneEye, cameraPosition);\ndiffuseColor.rgb = room.rgb * (paneGone ? 0.35 : 0.62) + vec3(0.68,0.79,0.85) * struck;\nif (paneGone && !gl_FrontFacing) discard;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= room.a * (0.25 + 1.6 * room.rgb);")
      // (two faces of glass, or four: twice the mirror one surface is)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\nmaterial.specularColor = vec3(paneGone ? 0.0 : 0.09);\nmaterial.specularColorBlended = material.specularColor;")
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        float glassDistance = length(vViewPosition);
        float open = 0.0;
        for (int k = 0; k < ${MOST_FURNISHED}; k++) if (abs(furnished[k] - vPane.z) < 0.000004) open = 1.0;
        // (broken: a real room's seen as it is; any other is still the one drawn here, or you'd look right through the house)
        gl_FragColor.a = mix(1.0, paneGone ? 0.0 : ${nearOpacity.toFixed(2)}, open * (1.0 - smoothstep(${clear.toFixed(1)}, ${opaque.toFixed(1)}, glassDistance)));`,
      );
  };
  return m;
}
