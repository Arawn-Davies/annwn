import * as THREE from "three";

type Kind = "wood" | "clay" | "glass";
const colours = { wood: 0x965d31, clay: 0xb25732, glass: 0xbadce6 };
type Chip = {
  kind: Kind;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number; life: number; yaw: number; settled: boolean;
};

// A single dynamic batch. Recycle the oldest fragments even during chained explosions.
export function fragments(add: (o: THREE.Object3D) => void, ground: (x: number, z: number) => number,
  lightweight: boolean) {
  const limit = lightweight ? 24 : 96;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), limit);
  mesh.name = "impact fragments";
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.userData.cullRadius = 1e9;
  add(mesh);
  const pivot = new THREE.Object3D();
  const colour = new THREE.Color();
  const chips: Chip[] = [];
  function burst(kind: Kind, x: number, y: number, z: number) {
    const count = lightweight ? 5 : 10;
    for (let i = 0; i < count; i++) {
      const yaw = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 3;
      if (chips.length === limit) chips.shift();
      chips.push({ kind, x, y, z, yaw, settled: false,
        vx: speed * Math.cos(yaw), vz: speed * Math.sin(yaw), vy: Math.random() * 4,
        size: (0.6 + Math.random() * 0.6) * (kind === "glass" ? 0.055 : 0.11),
        life: 4 });
    }
  }
  function update(dt: number) {
    if (!chips.length) return;
    mesh.count = 0;
    for (const c of chips) {
      c.life -= dt;
      if (c.life <= 0) continue;
      if (!c.settled) {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.vy -= 9.81 * dt;
        c.y += c.vy * dt;
        const floor = ground(c.x, c.z) + c.size * 0.2;
        if (c.y <= floor && c.vy < 0) {
          c.y = floor;
          c.settled = c.vy > -2;
          c.vy *= -0.32;
          c.vx *= 0.55;
          c.vz *= 0.55;
        }
      }
      const size = c.size * Math.min(1, c.life * 4);
      pivot.position.set(c.x, c.y, c.z);
      pivot.rotation.set(c.settled ? 0 : c.life * 8, c.yaw, 0);
      pivot.scale.set(size * (c.kind === "wood" ? 5 : 1), size * 0.4, size);
      pivot.updateMatrix();
      chips[mesh.count] = c;
      mesh.setMatrixAt(mesh.count, pivot.matrix);
      mesh.setColorAt(mesh.count++, colour.setHex(colours[c.kind]));
    }
    chips.length = mesh.count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  return { burst, update };
}
