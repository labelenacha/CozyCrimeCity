import * as THREE from 'three';
import { mulberry32 } from '../world/city/rng';
import { toonGradient } from './materials';

const FRESH = new THREE.Color('#a30d13');
const DRIED = new THREE.Color('#4f0b0c');
const DROP_COLORS = ['#b3121a', '#8f0c12', '#c4161f', '#7a0a10'].map((c) => new THREE.Color(c));

const GRAVITY = 13;
const MAX_POOL = 2.2;
/** Vida de las manchas (s): los charcos quedan un buen rato y se van secando. */
const POOL_LIFE = 120;
const SPLAT_LIFE = 90;

/** Celda del atlas de manchas (2×2). */
type StainKind = 'poolA' | 'poolB' | 'splat' | 'drops';
const CELL: Record<StainKind, readonly [number, number]> = {
  poolA: [0, 0.5],
  poolB: [0.5, 0.5],
  splat: [0, 0],
  drops: [0.5, 0],
};

interface Stain {
  active: boolean;
  pool: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  size: number;
  target: number;
}

interface Droplet {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  groundY: number;
  color: THREE.Color;
}

interface Jet {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  groundY: number;
  age: number;
  life: number;
  power: number;
  pending: number;
}

/** Altura del piso en (x, z) cerca de `y`, o `null` si ahí no se puede manchar (p. ej. dentro de un muro). */
export type GroundProbe = (x: number, y: number, z: number) => number | null;

/**
 * Sangre líquida: chorros de gotas estiradas en 3D que manchan donde caen, salpicaduras en la
 * dirección del tiro y charcos irregulares que se expanden. Todo en dos `InstancedMesh`.
 */
export class Blood {
  readonly root = new THREE.Group();
  /** Lo conecta `main` con la física; sin él, el piso se toma plano. */
  ground: GroundProbe = (_x, y) => y;
  private readonly stains: Stain[] = [];
  private readonly drops: Droplet[] = [];
  private readonly jets: Jet[] = [];
  private readonly stainMesh: THREE.InstancedMesh;
  private readonly stainFx: THREE.InstancedBufferAttribute;
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(stainCapacity = 420, dropCapacity = 420) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // xy: celda del atlas; z: opacidad de la mancha.
    this.stainFx = new THREE.InstancedBufferAttribute(new Float32Array(stainCapacity * 3), 3);
    geo.setAttribute('aFx', this.stainFx);
    const mat = new THREE.MeshBasicMaterial({
      map: stainAtlas(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aFx;\nvarying float vFx;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * 0.5 + aFx.xy;\nvFx = aFx.z;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFx;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFx;');
    };
    this.stainMesh = new THREE.InstancedMesh(geo, mat, stainCapacity);
    this.stainMesh.name = 'fx_blood_stains';
    this.stainMesh.renderOrder = 2;

    this.dropMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 6, 5),
      new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: toonGradient() }),
      dropCapacity,
    );
    this.dropMesh.name = 'fx_blood_drops';
    for (const mesh of [this.stainMesh, this.dropMesh]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.root.add(mesh);
    }
    for (let i = 0; i < stainCapacity; i++) {
      this.stains.push({ active: false, pool: false, age: 0, life: 1, x: 0, y: 0, z: 0, yaw: 0, size: 0, target: 0 });
    }
    for (let i = 0; i < dropCapacity; i++) {
      this.drops.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, groundY: 0, color: DROP_COLORS[0]! });
    }
  }

  get active(): number {
    return this.stains.filter((s) => s.active).length + this.drops.filter((d) => d.active).length;
  }

  /** Impacto: estallido de gotas, un chorro corto y una salpicadura alargada en la dirección del golpe. */
  burst(x: number, y: number, z: number, dirX: number, dirZ: number, intensity: number): void {
    const hasDir = Math.hypot(dirX, dirZ) > 0.1;
    const groundY = this.ground(x, y - 0.4, z) ?? y - 0.5;
    const n = Math.round(16 * intensity);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = (0.3 + Math.random() * 1.3) * (hasDir ? 1 : 1.6);
      const push = hasDir ? 1 + Math.random() * 3.6 * Math.min(1.6, intensity) : 0;
      this.drop(x, y, z, dirX * push + Math.cos(a) * spread, 0.8 + Math.random() * 2.6, dirZ * push + Math.sin(a) * spread, groundY);
    }
    if (!hasDir) return;
    this.jet(x, y, z, dirX, dirZ, 0.25 + 0.25 * intensity, 0.8 + 0.25 * intensity);
    const reach = 0.75 + 0.35 * intensity;
    this.stain('splat', x + dirX * reach * 0.7, groundY, z + dirZ * reach * 0.7, reach * 1.5, Math.atan2(-dirZ, dirX));
  }

  /** Chorro a presión que late (herida abierta o miembro arrancado). */
  jet(x: number, y: number, z: number, dirX: number, dirZ: number, life: number, power = 1): void {
    if (this.jets.length >= 24) this.jets.shift();
    const groundY = this.ground(x, y - 0.4, z) ?? y - 0.5;
    this.jets.push({ x, y, z, dirX, dirZ, groundY, age: 0, life, power, pending: 0 });
  }

  /** Charco que se expande despacio; si ya hay uno ahí, lo alimenta en vez de apilar otro. */
  pool(x: number, y: number, z: number, size: number): void {
    const near = this.poolNear(x, y, z);
    if (near) {
      near.target = Math.min(MAX_POOL, near.target + size * 0.35);
      near.age = Math.min(near.age, 4);
      return;
    }
    this.stain(Math.random() < 0.5 ? 'poolA' : 'poolB', x, y, z, size * (1.3 + Math.random() * 0.3), Math.random() * Math.PI * 2);
  }

  /** Goteo de un herido: agranda el charco si está quieto o deja un rastro si camina. */
  drip(x: number, y: number, z: number): void {
    for (let i = 0; i < 4; i++) {
      this.drop(x, y + 0.4, z, (Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.5, (Math.random() - 0.5) * 0.9, y);
    }
    if (this.poolNear(x, y, z)) this.pool(x, y, z, 0.16);
    else this.stain('drops', x, y, z, 0.45 + Math.random() * 0.25, Math.random() * Math.PI * 2);
  }

  update(dt: number): void {
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i]!;
      j.age += dt;
      if (j.age >= j.life) {
        this.jets.splice(i, 1);
        continue;
      }
      // Late como un corazón y pierde presión.
      const force = j.power * (1 - (j.age / j.life) * 0.6) * (0.55 + 0.45 * Math.abs(Math.sin(j.age * 11)));
      j.pending += 110 * dt;
      for (; j.pending >= 1; j.pending--) {
        const speed = force * (2.2 + Math.random() * 0.7);
        this.drop(
          j.x, j.y, j.z,
          j.dirX * speed + (Math.random() - 0.5) * 0.5,
          force * 2.3 + (Math.random() - 0.5) * 0.5,
          j.dirZ * speed + (Math.random() - 0.5) * 0.5,
          j.groundY,
        );
      }
    }
    this.updateDrops(dt);
    this.updateStains(dt);
  }

  private updateDrops(dt: number): void {
    let n = 0;
    for (const d of this.drops) {
      if (!d.active) continue;
      d.vy -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y <= d.groundY) {
        d.active = false;
        if (Math.random() < 0.22) {
          const y = this.ground(d.x, d.groundY, d.z);
          if (y !== null) this.stain('drops', d.x, y, d.z, 0.18 + Math.random() * 0.3, Math.random() * Math.PI * 2);
        }
        continue;
      }
      // Estirada en la dirección en que vuela, como un hilo de líquido.
      const speed = Math.hypot(d.vx, d.vy, d.vz);
      this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.dir.set(d.vx, d.vy, d.vz).divideScalar(speed || 1));
      this.m.compose(this.p.set(d.x, d.y, d.z), this.q, this.s.set(d.size, d.size * (1 + speed * 0.75), d.size));
      this.dropMesh.setMatrixAt(n, this.m);
      this.dropMesh.setColorAt(n, d.color);
      n++;
    }
    this.dropMesh.count = n;
    this.dropMesh.visible = n > 0;
    if (n === 0) return;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;
  }

  private updateStains(dt: number): void {
    let last = -1;
    this.stains.forEach((s, i) => {
      if (!s.active) return;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.stainMesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        return;
      }
      last = i;
      s.size += (s.target - s.size) * (1 - Math.exp(-(s.pool ? 1.1 : 18) * dt));
      const t = s.age / s.life;
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw);
      this.m.compose(this.p.set(s.x, s.y + 0.025, s.z), this.q, this.s.set(s.size, 1, s.size));
      this.stainMesh.setMatrixAt(i, this.m);
      this.stainMesh.setColorAt(i, this.c.lerpColors(FRESH, DRIED, Math.min(1, t * 1.5)));
      this.stainFx.setZ(i, t < 0.8 ? 0.95 : (0.95 * (1 - t)) / 0.2);
    });
    this.stainMesh.count = last + 1;
    this.stainMesh.visible = last >= 0;
    if (last < 0) return;
    this.stainMesh.instanceMatrix.needsUpdate = true;
    this.stainFx.needsUpdate = true;
    if (this.stainMesh.instanceColor) this.stainMesh.instanceColor.needsUpdate = true;
  }

  private poolNear(x: number, y: number, z: number): Stain | undefined {
    return this.stains.find(
      (s) => s.active && s.pool && s.age < s.life * 0.8 && Math.abs(s.y - y) < 0.1 && Math.hypot(s.x - x, s.z - z) < Math.max(0.35, s.target * 0.4),
    );
  }

  private stain(kind: StainKind, x: number, y: number, z: number, size: number, yaw: number): void {
    // Libre o, si no hay, la más gastada (las gotas chicas antes que los charcos).
    let i = this.stains.findIndex((s) => !s.active);
    if (i < 0) {
      const wear = (s: Stain) => s.age / s.life - (s.pool ? 1 : 0);
      i = this.stains.reduce((best, s, k) => (wear(s) > wear(this.stains[best]!) ? k : best), 0);
    }
    const pool = kind === 'poolA' || kind === 'poolB';
    Object.assign(this.stains[i]!, {
      active: true, pool, age: 0, life: pool ? POOL_LIFE : SPLAT_LIFE, x, y, z, yaw, size: size * (pool ? 0.25 : 0.5), target: size,
    });
    this.stainFx.setXY(i, ...CELL[kind]);
  }

  private drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, groundY: number): void {
    const d = this.drops.find((o) => !o.active);
    if (!d) return;
    const size = 0.022 + Math.random() ** 2 * 0.045;
    const color = DROP_COLORS[Math.floor(Math.random() * DROP_COLORS.length)]!;
    Object.assign(d, { active: true, x, y, z, vx, vy, vz, size, groundY, color });
  }
}

/** Atlas 2×2 con dos charcos irregulares, una salpicadura direccional (hacia +X) y gotas sueltas. */
function stainAtlas(): THREE.Texture {
  const N = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N * 2;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(77);
  const cell = (cx: number, cy: number, draw: () => void) => {
    ctx.save();
    ctx.translate(cx * N + N / 2, cy * N + N / 2);
    draw();
    ctx.restore();
  };
  cell(0, 0, () => drawPuddle(ctx, rng, 1));
  cell(1, 0, () => drawPuddle(ctx, rng, 0.72));
  cell(0, 1, () => drawSplat(ctx, rng));
  cell(1, 1, () => drawDrops(ctx, rng));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Contorno cerrado y suave con bultos irregulares. */
function blobPath(ctx: CanvasRenderingContext2D, rng: () => number, cx: number, cy: number, rx: number, ry: number, rough: number): void {
  const waves = [2, 3, 4, 5, 7, 9].map((k) => ({ k, a: (rough * (0.5 + rng() * 0.5)) / Math.sqrt(k), f: rng() * Math.PI * 2 }));
  ctx.beginPath();
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    const r = 1 + waves.reduce((s, w) => s + w.a * Math.sin(w.k * t + w.f), 0);
    ctx.lineTo(cx + Math.cos(t) * rx * r, cy + Math.sin(t) * ry * r);
  }
  ctx.closePath();
}

/** Charco: cuerpo deforme, lóbulos desparejos, borde oscuro. */
function drawPuddle(ctx: CanvasRenderingContext2D, rng: () => number, squash: number): void {
  ctx.fillStyle = '#d2d2d2';
  blobPath(ctx, rng, 0, 0, 66, 66 * squash, 0.24);
  ctx.fill();
  // Lóbulos anchos y desparejos que se funden con el cuerpo, y alguna gota suelta alrededor.
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2;
    const d = 40 + rng() * 34;
    blobPath(ctx, rng, Math.cos(a) * d, Math.sin(a) * d * squash, 20 + rng() * 22, 16 + rng() * 16, 0.2);
    ctx.fill();
  }
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const d = 92 + rng() * 20;
    blobPath(ctx, rng, Math.cos(a) * d, Math.sin(a) * d * squash, 3 + rng() * 8, 3 + rng() * 5, 0.2);
    ctx.fill();
  }
  // Centro más claro (líquido espeso).
  ctx.globalCompositeOperation = 'source-atop';
  const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 105);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.15)');
  g.addColorStop(1, 'rgba(60,60,60,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(-126, -126, 252, 252);
  ctx.globalCompositeOperation = 'source-over';
}

/** Salpicadura: gotas alargadas que se abren en abanico hacia +X. */
function drawSplat(ctx: CanvasRenderingContext2D, rng: () => number): void {
  ctx.fillStyle = '#e4e4e4';
  blobPath(ctx, rng, -88, 0, 24, 17, 0.3);
  ctx.fill();
  for (let i = 0; i < 46; i++) {
    const d = rng() ** 0.8;
    const a = (rng() - 0.5) * 0.95;
    const x = -92 + Math.cos(a) * d * 200;
    const y = Math.sin(a) * d * 200;
    const len = 5 + rng() * 21 * (1.15 - d);
    ctx.save();
    ctx.translate(Math.min(104, x), Math.max(-104, Math.min(104, y)));
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, 0, len, 1.6 + rng() * 4.5 * (1.2 - d), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawDrops(ctx: CanvasRenderingContext2D, rng: () => number): void {
  ctx.fillStyle = '#e4e4e4';
  blobPath(ctx, rng, -8, 6, 40, 27, 0.3);
  ctx.fill();
  for (let i = 0; i < 12; i++) {
    const a = rng() * Math.PI * 2;
    const d = 42 + rng() * 58;
    const r = 3 + rng() * 9;
    blobPath(ctx, rng, Math.cos(a) * d, Math.sin(a) * d, r * (1 + rng() * 0.8), r, 0.22);
    ctx.fill();
  }
}
