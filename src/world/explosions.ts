import * as THREE from "three";
import { FLAMES, SMOKE, SOFT, fireMaterial, flameShape, setFireTime } from "./fire";

/**
 * Explosions and the fires they leave: a fireball that swells and fades over a second and a half, and
 * smoke rising off each burning wreck (flame at the base, grey above). Shared by the web game and the
 * native ports; a version adds its own light to a blast (the web game's lamp-pool light) through `data`.
 */

const HOT = new THREE.Color(0xfff5bd), FIRE = new THREE.Color(0xff6612), EMBER = new THREE.Color(0x802409);
const SMOKE_GREY = new THREE.Color(0x555555);
// Distort the surface once. The animation only changes transforms and
// material parameters, including when a pooled puff is reused.
export function billow(radius: number, segments: number) {
  const g = new THREE.SphereGeometry(radius,segments,segments/2);
  const p = g.attributes.position;
  const colours = [];
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const noise = Math.sin(6*x+3*z)*Math.cos(7*y-2*x) + 0.55*Math.sin(11*z+8*y+4*x);
    const r = 1+0.21*noise;
    p.setXYZ(i,x*r,y*r,z*r);
    const shade = 0.73+0.17*noise;
    colours.push(shade,shade,shade);
  }
  g.setAttribute("color",new THREE.Float32BufferAttribute(colours,3));
  return g;
}

/** Something burning: until when, and how big it is (1: a car). */
export type Fire = { x: number; y: number; z: number; until: number; size?: number; /** How wide it is for its height (1: a car's). */ wide?: number; /** A burning car's, or on someone who's alight: it goes where they do. */ car?: boolean };

/** Seconds a fireball lasts. */
export const BLAST_LIFE = 1.6;

export function createExplosions<D = undefined>(add: (o: THREE.Object3D) => void, remove: (o: THREE.Object3D) => void, puffs = 150, burning = 80) {
  const blasts: { mesh: THREE.Mesh; born: number; data?: D }[] = [];
  // smoke and dust: every puff in one mesh, the oldest let go for a new one when they're all about
  type Puff = { x: number; y: number; z: number; age: number; life: number; size: number; grow: number; rise: number; light: number; thick: number; hot: number; turn: number };
  const about: Puff[] = [];
  let smoke: THREE.InstancedMesh | undefined, oldest = 0;
  const puff = (p: Puff) => void (about.length < puffs ? about.push(p) : (about[oldest++ % puffs] = p));
  function drift(dt: number) {
    if (!about.length && !smoke?.count) return;
    if (!smoke) {
      smoke = new THREE.InstancedMesh(billow(0.6, 14), fireMaterial(SMOKE), puffs);
      smoke.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(puffs * 3), 3);
      smoke.name = "smoke";
      smoke.frustumCulled = false;
      smoke.userData.cullRadius = 1e9;
      add(smoke);
    }
    const m = smoke.instanceMatrix.array, colour = smoke.instanceColor!.array;
    let n = 0;
    for (const p of about) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const t = Math.min(1, p.age / p.life), size = p.size + p.grow * (1 - Math.exp(-2.5 * t));
      p.y += dt * p.rise * (1 - 0.5 * t);
      p.x += dt * 0.5 * t * p.rise; // (what wind there is)
      p.turn += dt * 0.3;
      const c = Math.cos(p.turn) * size, s = Math.sin(p.turn) * size;
      m.set([c, 0, -s, 0, 0, size * 0.88, 0, 0, s, 0, c, 0, p.x, p.y, p.z, 1], n * 16);
      colour[n * 3] = p.light;
      colour[n * 3 + 1] = p.thick * Math.min(1, t * 9) * (1 - t) ** 1.2;
      colour[n * 3 + 2] = p.hot * Math.max(0, 1 - t * 5);
      n++;
    }
    if (!n) about.length = 0;
    smoke.count = n;
    smoke.instanceMatrix.needsUpdate = smoke.instanceColor!.needsUpdate = true;
  }
  // the flames themselves, all of them in one: the nearest `burning` of what's on fire
  let flames: THREE.InstancedMesh | undefined;
  function burn(at: number, fires: Fire[], eye?: { x: number; z: number }) {
    if (!fires.length && !flames?.count) return;
    if (!flames) {
      flames = new THREE.InstancedMesh(flameShape(), fireMaterial(FLAMES), burning);
      flames.name = "flames";
      flames.frustumCulled = false;
      flames.userData.cullRadius = 1e9;
      add(flames);
    }
    const near = fires.length > burning && eye ? [...fires].sort((a, b) => (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 - (b.x - eye.x) ** 2 - (b.z - eye.z) ** 2) : fires;
    setFireTime(at);
    const m = flames.instanceMatrix.array;
    let n = 0;
    for (const f of near.slice(0, burning)) {
      // (dying down over its last few seconds; the licking about is the shader's: fire.ts)
      const size = (f.size ?? 1) * 1.5 * Math.min(1, (f.until - at) / 6), turn = f.car ? 0 : f.x * 3.7 + f.z * 1.9, across = size * (f.wide ?? 1), c = Math.cos(turn) * across, s = Math.sin(turn) * across;
      m.set([c, 0, -s, 0, 0, size, 0, 0, s, 0, c, 0, f.x, f.y - 0.1, f.z, 1], n++ * 16);
    }
    flames.count = n;
    flames.instanceMatrix.needsUpdate = true;
  }
  return {
    blasts,
    /** A fireball at (x, y, z), `at` seconds. */
    explode(x: number, y: number, z: number, at: number, data?: D) {
      const mesh = new THREE.Mesh(billow(1,32), fireMaterial(SOFT, { color: HOT, opacity: 0.96 }));
      mesh.name = "blast";
      mesh.position.set(x, y + 1, z);
      add(mesh);
      blasts.push({ mesh, born: at, data });
      // and the black smoke it goes up in
      for (let k = 0; k < 7; k++) {
        const a = k * 2.4, r = k ? 1.6 : 0;
        puff({ x: x + Math.cos(a) * r, y: y + 1 + k * 0.4, z: z + Math.sin(a) * r, age: -0.12 * k, life: 5 + (k % 3), size: 2, grow: 5, rise: 2.6 + (k % 4) * 0.5, light: 0.03, thick: 0.75, hot: 0.8, turn: a });
      }
    },
    /** One puff of smoke, just as it's given. */
    puff,
    /** Dust thrown up at `p`, `size` across, gone in `life` seconds. */
    dust(p: { x: number; y: number; z: number }, size: number, life: number) {
      puff({ ...p, age: 0, life: life * (0.8 + Math.random() * 0.4), size: size * 0.7, grow: size * 1.6, rise: 0.5, light: 0.3 + Math.random() * 0.08, thick: 0.62, hot: 0, turn: Math.random() * 6.28 });
    },
    /**
     * Step on `dt` seconds to `at`: the fireballs swell and fade (`each` told each one's age, and when it's
     * gone), and smoke rises off each fire still burning.
     */
    step(dt: number, at: number, fires: Fire[], each?: (data: D | undefined, age: number, gone: boolean) => void, eye?: { x: number; z: number }) {
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i];
        const age = at - b.born;
        const t = THREE.MathUtils.clamp(age/BLAST_LIFE,0,1);
        const size = 1.2 + 5.4*(1-Math.exp(-9*t)) + 2*t;
        b.mesh.scale.set(size,size*(0.76+0.46*t),size);
        b.mesh.position.y += dt*3.1;
        b.mesh.rotation.y = t*0.64;
        const flash = b.mesh.material as THREE.MeshBasicMaterial;
        flash.color.copy(HOT).lerp(FIRE,Math.min(1,t*6)).lerp(EMBER,Math.min(1,t*1.8)).lerp(SMOKE_GREY,t*t);
        flash.opacity = 0.96*(1-t)*(1-t);
        const gone = age > BLAST_LIFE;
        each?.(b.data, age, gone);
        if (gone) {
          remove(b.mesh);
          b.mesh.geometry.dispose();
          (b.mesh.material as THREE.Material).dispose();
          blasts.splice(i, 1);
        }
      }
      for (let i = fires.length - 1; i >= 0; i--) {
        const f = fires[i];
        if (at >= f.until) {
          fires.splice(i, 1);
          continue;
        }
        // (as many puffs as there are to go round)
        if (Math.random() < dt * Math.min(5, (puffs / 5) / fires.length)) {
          const size = f.size ?? 1;
          puff({ x: f.x + (Math.random() - 0.5) * size, y: f.y + size * 1.3, z: f.z + (Math.random() - 0.5) * size, age: 0, life: 4 + Math.random() * 2.5, size: size * 0.7, grow: size * 3.2, rise: 2.6, light: 0.05 + Math.random() * 0.05, thick: 0.6, hot: 0.55, turn: Math.random() * 6.28 });
        }
      }
      burn(at, fires, eye);
      drift(dt);
    },
  };
}
export type Explosions = ReturnType<typeof createExplosions>;
