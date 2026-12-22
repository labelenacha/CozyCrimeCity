import * as THREE from 'three';
import { toonGradient } from './materials';
import { PALETTE } from './palette';

/** Onomatopeyas disponibles y su color de relleno (pastel, con borde marrón). */
const WORDS = {
  poc: { text: '¡poc!', fill: '#ffe29a' },
  bonk: { text: '¡bonk!', fill: '#f2b5a7' },
  bump: { text: '¡bump!', fill: '#a9d6e5' },
  splat: { text: '¡splat!', fill: '#f28482' },
  crac: { text: '¡crac!', fill: '#ff758f' },
  puff: { text: '¡puff!', fill: '#fff6ea' },
  ay: { text: '¡ay!', fill: '#d9c8f0' },
  click: { text: '¡clic!', fill: '#ece0cc' },
  alto: { text: '¡alto!', fill: '#bcd0f2' },
  boom: { text: '¡bum!', fill: '#ff9b54' },
  kaboom: { text: '¡KABOOM!', fill: '#ff5a36' },
  exec: { text: '¡ZAS!', fill: '#ff4f9a' },
  ko: { text: '¡K.O.!', fill: '#7ce8ff' },
} as const;
export type EffectWord = keyof typeof WORDS;

const OUTLINE = '#6b4a3a';
const FONT = "800 72px ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', system-ui, sans-serif";

type Kind = 'word' | 'star' | 'dust' | 'puff' | 'blood' | 'flash' | 'spark' | 'smoke' | 'fire' | 'mushroom';

/** Tonos carmesí/rojo oscuro de sangre estilizada. */
const BLOOD_COLORS = ['#c41e24', '#9e1218', '#dc2626', '#7f0e14'];

interface Particle {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  kind: Kind;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  size: number;
}

interface BloodPool {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  targetSize: number;
}

interface SoundRing {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxRadius: number;
}

/** Pedacito 3D que sale volando al despedazar un NPC a alta velocidad (InstancedMesh, 1 draw call). */
interface GibPiece {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  groundY: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  color: THREE.Color;
}

/**
 * Efectos visuales de combate (H5/H6): onomatopeyas de golpes, estrellitas, polvo, *puff*,
 * fogonazos del rifle, chispas en metal/muro, salpicaduras direccionales de **sangre**, charcos
 * de sangre en el suelo y pedacitos 3D al despedazar un NPC. Todo sale de pools fijos.
 */
export class CozyEffects {
  readonly root = new THREE.Group();
  private readonly pool: Particle[] = [];
  private readonly pools: BloodPool[] = [];
  private readonly rings: SoundRing[] = [];
  private readonly gibs: GibPiece[] = [];
  private readonly gibMesh: THREE.InstancedMesh;
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly words = new Map<EffectWord, THREE.Texture>();
  private readonly starTex: THREE.Texture;
  private readonly cloudTex: THREE.Texture;
  private readonly bloodDropTex: THREE.Texture;
  private readonly bloodPoolTex: THREE.Texture;
  private readonly flashTex: THREE.Texture;

  constructor(capacity = 380, poolCapacity = 64, gibCapacity = 320) {
    this.root.name = 'cozy_effects';
    this.starTex = canvasTexture(64, 64, drawStar);
    this.cloudTex = canvasTexture(64, 64, drawCloud);
    this.bloodDropTex = canvasTexture(64, 64, drawBloodDrop);
    this.bloodPoolTex = canvasTexture(128, 128, drawBloodPool);
    this.flashTex = canvasTexture(64, 64, drawMuzzleFlash);

    for (let i = 0; i < capacity; i++) {
      const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 10;
      this.root.add(sprite);
      this.pool.push({ sprite, material, kind: 'star', age: 0, life: 0, vx: 0, vy: 0, vz: 0, spin: 0, size: 1 });
    }

    const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < poolCapacity; i++) {
      const material = new THREE.MeshBasicMaterial({
        map: this.bloodPoolTex,
        color: '#9e1218',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const mesh = new THREE.Mesh(poolGeo, material);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.root.add(mesh);
      this.pools.push({ mesh, material, age: 0, life: 0, targetSize: 0.6 });
    }

    const ringGeo = new THREE.RingGeometry(0.92, 1, 32).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: '#00e5ff',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.rings.push({ mesh, material, age: 0, life: 0.45, maxRadius: 8 });
    }

    const gibGeo = new THREE.DodecahedronGeometry(0.085, 0);
    const gibMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: toonGradient() });
    this.gibMesh = new THREE.InstancedMesh(gibGeo, gibMat, gibCapacity);
    this.gibMesh.name = 'fx_gibs';
    this.gibMesh.frustumCulled = false;
    this.gibMesh.castShadow = false;
    this.gibMesh.receiveShadow = true;
    this.gibMesh.count = 0;
    this.root.add(this.gibMesh);
    for (let i = 0; i < gibCapacity; i++) {
      this.gibs.push({
        active: false,
        age: 0,
        life: 1,
        x: 0,
        y: 0,
        z: 0,
        groundY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        color: new THREE.Color('#c41e24'),
      });
    }
  }

  /** Efectos activos (para pruebas y el panel de depuración). */
  get active(): number {
    let n = 0;
    for (const p of this.pool) if (p.sprite.visible) n++;
    for (const b of this.pools) if (b.mesh.visible) n++;
    for (const g of this.gibs) if (g.active) n++;
    return n;
  }

  /** Onomatopeya que salta sobre el punto (x, y, z). */
  word(w: EffectWord, x: number, y: number, z: number): void {
    const p = this.take('word');
    if (!p) return;
    p.material.map = this.wordTexture(w);
    p.material.depthTest = false; // siempre legible, aunque quede detrás de un techo
    this.launch(p, x + (Math.random() - 0.5) * 0.3, y, z, 0, 1.1, 0, 0.8, 1.3);
  }

  /** Estrellitas que saltan en abanico. */
  stars(x: number, y: number, z: number, n = 5): void {
    for (let i = 0; i < n; i++) {
      const p = this.take('star');
      if (!p) return;
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      p.material.map = this.starTex;
      p.material.depthTest = true;
      this.launch(p, x, y, z, Math.cos(a) * 1.8, 2.2 + Math.random(), Math.sin(a) * 1.8, 0.6, 0.28);
      p.spin = (Math.random() - 0.5) * 12;
    }
  }

  /** Nubecitas de polvo a ras del suelo. */
  dust(x: number, y: number, z: number): void {
    for (let i = 0; i < 5; i++) {
      const p = this.take('dust');
      if (!p) return;
      const a = (i / 5) * Math.PI * 2;
      p.material.map = this.cloudTex;
      p.material.color.set(PALETTE.path);
      p.material.depthTest = true;
      this.launch(p, x, y + 0.1, z, Math.cos(a) * 1.2, 0.4, Math.sin(a) * 1.2, 0.5, 0.35);
    }
  }

  /** *Puff* de nube rosada: el peatón desaparece adentro. */
  puff(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const p = this.take('puff');
      if (!p) return;
      const a = (i / 8) * Math.PI * 2;
      p.material.map = this.cloudTex;
      p.material.color.set(i % 2 ? '#fff6ea' : '#f7d9e3');
      p.material.depthTest = true;
      this.launch(p, x, y + 0.4, z, Math.cos(a) * 1.4, 0.6 + Math.random() * 0.6, Math.sin(a) * 1.4, 0.55, 0.55);
    }
    this.word('puff', x, y + 1.1, z);
  }

  /** Fogonazo luminoso + humito breve en la boca del rifle al disparar. */
  muzzleFlash(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const f = this.take('flash');
    if (f) {
      f.material.map = this.flashTex;
      f.material.color.set('#fff0a8');
      f.material.depthTest = true;
      this.launch(f, x, y, z, dirX * 1.2, 0.1, dirZ * 1.2, 0.08, 0.44);
      f.material.rotation = Math.random() * Math.PI * 2;
    }
    const smoke = this.take('dust');
    if (smoke) {
      smoke.material.map = this.cloudTex;
      smoke.material.color.set('#d8d3ce');
      smoke.material.depthTest = true;
      this.launch(smoke, x, y + 0.03, z, dirX * 1.5 + (Math.random() - 0.5) * 0.5, 0.6, dirZ * 1.5 + (Math.random() - 0.5) * 0.5, 0.28, 0.22);
    }
  }

  /** Fogonazo delantero + chorro de humo trasero (backblast) al disparar la bazuca. */
  rocketBackblast(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    this.muzzleFlash(x, y, z, dirX, dirZ);
    const bx = x - dirX * 1.1;
    const bz = z - dirZ * 1.1;
    for (let i = 0; i < 6; i++) {
      const p = this.take('puff');
      if (!p) break;
      const spread = (Math.random() - 0.5) * 0.9;
      p.material.map = this.cloudTex;
      p.material.color.set(i < 2 ? '#ffae52' : '#cfc9c4');
      p.material.depthTest = true;
      this.launch(
        p,
        bx,
        y + (Math.random() - 0.5) * 0.12,
        bz,
        -dirX * (2.2 + Math.random() * 1.6) + spread,
        0.5 + Math.random() * 0.7,
        -dirZ * (2.2 + Math.random() * 1.6) + spread,
        0.45 + Math.random() * 0.2,
        0.38 + Math.random() * 0.22,
      );
    }
  }

  /** Explosión estilizada del cohete de la bazuca: bola de fuego, humo, chispas y "¡bum!". */
  explosion(x: number, y: number, z: number): void {
    const core = this.take('flash');
    if (core) {
      core.material.map = this.flashTex;
      core.material.color.set('#fff3a8');
      core.material.depthTest = true;
      this.launch(core, x, y + 0.15, z, 0, 0.3, 0, 0.24, 1.9);
      core.material.rotation = Math.random() * Math.PI * 2;
    }
    const fireColors = ['#ff6b2b', '#ff9d3b', '#ffd166', '#5e5854', '#8a827d'];
    for (let i = 0; i < 14; i++) {
      const p = this.take('puff');
      if (!p) break;
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 1.6 + Math.random() * 3.4;
      p.material.map = this.cloudTex;
      p.material.color.set(fireColors[i % fireColors.length]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + Math.cos(a) * 0.2,
        y + 0.1 + Math.random() * 0.3,
        z + Math.sin(a) * 0.2,
        Math.cos(a) * spd,
        1.2 + Math.random() * 2.4,
        Math.sin(a) * spd,
        0.55 + Math.random() * 0.35,
        0.75 + Math.random() * 0.55,
      );
    }
    this.spark(x, y + 0.2, z);
    this.word('boom', x, y + 1.5, z);
  }

  /** Onda acústica expansiva al disparar un arma ruidosa (muestra el alcance del cebo sonoro). */
  soundWave(x: number, groundY: number, z: number, radius: number, color = '#00e5ff', life = 0.48): void {
    const r = this.rings.find((o) => !o.mesh.visible) ?? this.rings[0];
    if (!r) return;
    r.age = 0;
    r.life = life;
    r.maxRadius = Math.min(radius, 18);
    r.mesh.position.set(x, groundY + 0.06, z);
    r.mesh.scale.setScalar(0.5);
    r.material.color.set(color);
    r.material.opacity = 0.55;
    r.mesh.visible = true;
  }

  /** Humo que sube desde el motor de un vehículo dañado (claro al inicio, gris oscuro cuando empeora). */
  engineSmoke(x: number, y: number, z: number, heavy: boolean): void {
    const colors = heavy ? ['#524c49', '#6e6763', '#3b3634'] : ['#d6d1cc', '#beb8b2', '#e5e0db'];
    const count = heavy ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const p = this.take('smoke');
      if (!p) break;
      p.material.map = this.cloudTex;
      p.material.color.set(colors[Math.floor(Math.random() * colors.length)]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + (Math.random() - 0.5) * 0.32,
        y + Math.random() * 0.14,
        z + (Math.random() - 0.5) * 0.32,
        (Math.random() - 0.5) * 0.55,
        (heavy ? 1.5 : 1.15) + Math.random() * 0.65,
        (Math.random() - 0.5) * 0.55,
        (heavy ? 0.95 : 0.78) + Math.random() * 0.3,
        (heavy ? 0.46 : 0.32) + Math.random() * 0.18,
      );
    }
  }

  /** Humo rojo y llamas saliendo del motor cuando el vehículo está ardiendo a punto de explotar. */
  engineFire(x: number, y: number, z: number, urgency = 0.5): void {
    const redSmokeColors = ['#c9382a', '#a62620', '#d9482e', '#6e2320'];
    const flameColors = ['#ff3b1f', '#ff6a22', '#ffae34', '#ffe066'];

    // Humo rojo espeso subiendo del motor.
    const smokeCount = urgency > 0.6 ? 2 : 1;
    for (let i = 0; i < smokeCount; i++) {
      const s = this.take('smoke');
      if (!s) break;
      s.material.map = this.cloudTex;
      s.material.color.set(redSmokeColors[Math.floor(Math.random() * redSmokeColors.length)]!);
      s.material.depthTest = true;
      this.launch(
        s,
        x + (Math.random() - 0.5) * 0.42,
        y + 0.12 + Math.random() * 0.18,
        z + (Math.random() - 0.5) * 0.42,
        (Math.random() - 0.5) * 0.75,
        2.0 + Math.random() * 0.9 + urgency * 0.6,
        (Math.random() - 0.5) * 0.75,
        0.9 + Math.random() * 0.3,
        0.52 + urgency * 0.28 + Math.random() * 0.2,
      );
    }

    // Llamas vivas saliendo del capó.
    const flameCount = urgency > 0.5 ? 2 : 1;
    for (let i = 0; i < flameCount; i++) {
      const f = this.take('fire');
      if (!f) break;
      f.material.map = this.cloudTex;
      f.material.color.set(flameColors[Math.floor(Math.random() * flameColors.length)]!);
      f.material.depthTest = true;
      this.launch(
        f,
        x + (Math.random() - 0.5) * 0.34,
        y + 0.05 + Math.random() * 0.14,
        z + (Math.random() - 0.5) * 0.34,
        (Math.random() - 0.5) * 0.5,
        1.5 + Math.random() * 0.9 + urgency * 0.7,
        (Math.random() - 0.5) * 0.5,
        0.34 + Math.random() * 0.16,
        0.42 + urgency * 0.24 + Math.random() * 0.16,
      );
    }

    if (Math.random() < 0.35 + urgency * 0.45) {
      const sp = this.take('spark');
      if (sp) {
        const a = Math.random() * Math.PI * 2;
        const spd = 1.4 + Math.random() * 2.2;
        sp.material.map = this.flashTex;
        sp.material.color.set(Math.random() < 0.5 ? '#ffe680' : '#ff6b2b');
        sp.material.depthTest = true;
        this.launch(sp, x, y + 0.15, z, Math.cos(a) * spd, 2.2 + Math.random() * 1.8, Math.sin(a) * spd, 0.28, 0.18);
      }
    }
  }

  /**
   * Gran explosión en forma de hongo (tallo de fuego/humo + copa ancha expansiva + onda de choque
   * + escombros 3D volando) cuando explota un vehículo.
   */
  mushroomExplosion(x: number, y: number, z: number): void {
    // 1. Destello central cegador.
    const core = this.take('flash');
    if (core) {
      core.material.map = this.flashTex;
      core.material.color.set('#fff6c4');
      core.material.depthTest = true;
      this.launch(core, x, y + 0.6, z, 0, 0.5, 0, 0.34, 4.2);
      core.material.rotation = Math.random() * Math.PI * 2;
    }

    // 2. Onda expansiva en el suelo.
    this.soundWave(x, Math.max(0, y - 0.3), z, 12.5, '#ff6b2b', 0.62);

    // 3. Falda de polvo y fuego a ras del suelo.
    const skirtColors = ['#ff7a2e', '#d94826', '#7a706b', '#524b47'];
    for (let i = 0; i < 14; i++) {
      const p = this.take('puff');
      if (!p) break;
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.2;
      const spd = 4.2 + Math.random() * 3.8;
      p.material.map = this.cloudTex;
      p.material.color.set(skirtColors[i % skirtColors.length]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + Math.cos(a) * 0.5,
        y + 0.25 + Math.random() * 0.35,
        z + Math.sin(a) * 0.5,
        Math.cos(a) * spd,
        0.55 + Math.random() * 0.8,
        Math.sin(a) * spd,
        0.95 + Math.random() * 0.4,
        1.15 + Math.random() * 0.65,
      );
    }

    // 4. Tallo ascendente del hongo (columna vertical de fuego y humo oscuro).
    const stemColors = ['#ff5a26', '#e63928', '#ff9e3b', '#5c524e', '#3e3836'];
    for (let i = 0; i < 12; i++) {
      const p = this.take('mushroom');
      if (!p) break;
      const a = (i / 12) * Math.PI * 2;
      const r = 0.25 + Math.random() * 0.55;
      p.material.map = this.cloudTex;
      p.material.color.set(stemColors[i % stemColors.length]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + Math.cos(a) * r,
        y + 0.3 + (i / 12) * 1.4,
        z + Math.sin(a) * r,
        Math.cos(a) * 0.7,
        2.6 + (i / 12) * 3.4 + Math.random() * 0.8,
        Math.sin(a) * 0.7,
        1.35 + Math.random() * 0.45,
        1.05 + Math.random() * 0.5,
      );
    }

    // 5. Copa del hongo (gran domo/anillo de fuego rojo-naranja y humo denso arriba).
    const capColors = ['#ff3b1f', '#ff6b2b', '#ff9d3b', '#ffd166', '#c42b23', '#4d4542'];
    for (let i = 0; i < 24; i++) {
      const p = this.take('mushroom');
      if (!p) break;
      const a = (i / 24) * Math.PI * 2 + Math.random() * 0.25;
      const ring = i < 16 ? 2.8 + Math.random() * 2.2 : 0.7 + Math.random() * 1.3;
      const lift = i < 16 ? 4.8 + Math.random() * 2.0 : 6.4 + Math.random() * 2.2;
      p.material.map = this.cloudTex;
      p.material.color.set(capColors[i % capColors.length]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + Math.cos(a) * 0.65,
        y + 1.5 + Math.random() * 0.9,
        z + Math.sin(a) * 0.65,
        Math.cos(a) * ring,
        lift,
        Math.sin(a) * ring,
        1.55 + Math.random() * 0.55,
        1.45 + Math.random() * 0.85,
      );
    }

    // 6. Escombros 3D chamuscados y brasas volando en todas direcciones.
    const debrisPalette = ['#2f2b2a', '#4a4340', '#ff6a22', '#ff3b1f', '#ffd166', '#615955'];
    for (let i = 0; i < 36; i++) {
      const g = this.takeGib();
      if (!g) break;
      const a = Math.random() * Math.PI * 2;
      const radial = 3.2 + Math.random() * 8.5;
      g.active = true;
      g.age = 0;
      g.life = 3.2 + Math.random() * 2.6;
      g.x = x + (Math.random() - 0.5) * 1.1;
      g.y = y + 0.3 + Math.random() * 0.8;
      g.z = z + (Math.random() - 0.5) * 1.1;
      g.groundY = Math.max(0, y - 0.45);
      g.vx = Math.cos(a) * radial;
      g.vy = 5.5 + Math.random() * 9.5;
      g.vz = Math.sin(a) * radial;
      g.rx = Math.random() * Math.PI * 2;
      g.ry = Math.random() * Math.PI * 2;
      g.rz = Math.random() * Math.PI * 2;
      g.vrx = (Math.random() - 0.5) * 20;
      g.vry = (Math.random() - 0.5) * 20;
      g.vrz = (Math.random() - 0.5) * 20;
      const base = 0.65 + Math.random() * 1.3;
      g.sx = base * (0.7 + Math.random() * 0.8);
      g.sy = base * (0.35 + Math.random() * 0.55);
      g.sz = base * (0.7 + Math.random() * 0.8);
      g.color.set(debrisPalette[i % debrisPalette.length]!);
    }

    this.spark(x, y + 0.6, z);
    this.word('kaboom', x, y + 2.6, z);
  }

  /** Chispas al impactar una bala contra un muro o un auto. */
  spark(x: number, y: number, z: number): void {
    for (let i = 0; i < 5; i++) {
      const p = this.take('spark');
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 2.4;
      p.material.map = this.flashTex;
      p.material.color.set(i % 2 ? '#ffe680' : '#ff9d42');
      p.material.depthTest = true;
      this.launch(p, x, y, z, Math.cos(a) * spd, 1.2 + Math.random() * 1.6, Math.sin(a) * spd, 0.22, 0.16);
    }
  }

  /** Salpicadura direccional de sangre cuando una bala impacta a un NPC. */
  bloodBurst(x: number, y: number, z: number, dirX = 0, dirZ = 0, intensity = 1): void {
    const count = Math.round(11 * intensity);
    const hasDir = Math.hypot(dirX, dirZ) > 0.1;
    for (let i = 0; i < count; i++) {
      const p = this.take('blood');
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const spread = 0.8 + Math.random() * 1.9 * intensity;
      const push = hasDir ? 1.5 + Math.random() * 2.4 * intensity : 0;
      p.material.map = this.bloodDropTex;
      p.material.color.set(BLOOD_COLORS[i % BLOOD_COLORS.length]!);
      p.material.depthTest = true;
      this.launch(
        p,
        x + (Math.random() - 0.5) * 0.16,
        y + (Math.random() - 0.5) * 0.18,
        z + (Math.random() - 0.5) * 0.16,
        dirX * push + Math.cos(a) * spread,
        1.1 + Math.random() * 2.1 * intensity,
        dirZ * push + Math.sin(a) * spread,
        0.48 + Math.random() * 0.25,
        0.13 + Math.random() * 0.12 * intensity,
      );
      p.spin = (Math.random() - 0.5) * 10;
    }
  }

  /** Mancha/charco de sangre persistente sobre el suelo (crece al aparecer y se desvanece lento). */
  bloodPool(x: number, groundY: number, z: number, size = 0.65): void {
    let pick: BloodPool | null = null;
    for (const b of this.pools) {
      if (!b.mesh.visible) {
        pick = b;
        break;
      }
      if (!pick || b.age / b.life > pick.age / pick.life) pick = b;
    }
    if (!pick) return;
    pick.age = 0;
    pick.life = 15;
    pick.targetSize = size * (0.88 + Math.random() * 0.28);
    pick.mesh.position.set(x + (Math.random() - 0.5) * 0.25, groundY + 0.025, z + (Math.random() - 0.5) * 0.25);
    pick.mesh.rotation.y = Math.random() * Math.PI * 2;
    pick.mesh.scale.setScalar(pick.targetSize * 0.35);
    pick.material.color.set(BLOOD_COLORS[Math.floor(Math.random() * 2)]!);
    pick.material.opacity = 0.9;
    pick.mesh.visible = true;
  }

  /** Pequeño goteo de sangre que deja un NPC herido al cojear o sangrar en el suelo. */
  bloodDrip(x: number, groundY: number, z: number): void {
    for (let i = 0; i < 3; i++) {
      const p = this.take('blood');
      if (!p) break;
      const a = Math.random() * Math.PI * 2;
      p.material.map = this.bloodDropTex;
      p.material.color.set(BLOOD_COLORS[i % BLOOD_COLORS.length]!);
      p.material.depthTest = true;
      this.launch(p, x, groundY + 0.35, z, Math.cos(a) * 0.45, 0.35 + Math.random() * 0.3, Math.sin(a) * 0.45, 0.36, 0.11);
    }
    this.bloodPool(x, groundY, z, 0.32);
  }

  /** Aplastamiento por vehículo a velocidad media: salpicadura, charco grande de sangre, polvo y "¡splat!". */
  squash(x: number, groundY: number, z: number, dirX = 0, dirZ = 0): void {
    this.bloodBurst(x, groundY + 0.25, z, dirX, dirZ, 1.4);
    this.bloodPool(x, groundY, z, 1.3);
    this.dust(x, groundY, z);
    this.word('splat', x, groundY + 1.15, z);
  }

  /**
   * Impacto de alta velocidad: destruye y despedaza al NPC en decenas de pedacitos 3D que salen
   * volando con el impulso del vehículo, rebotan en la calle y dejan salpicaduras de sangre.
   */
  shatter(x: number, groundY: number, z: number, dirX = 0, dirZ = 0, furColor = '#f2a699'): void {
    const palette = [furColor, furColor, '#c41e24', '#9e1218', '#7f0e14', '#dc2626', '#f4e1d2'];
    const count = 88;
    const hasDir = Math.hypot(dirX, dirZ) > 0.1;
    for (let i = 0; i < count; i++) {
      const g = this.takeGib();
      if (!g) break;
      const a = Math.random() * Math.PI * 2;
      const radial = 1.6 + Math.random() * 5.2;
      const forward = hasDir ? 3.0 + Math.random() * 6.5 : 0;
      g.active = true;
      g.age = 0;
      g.life = 4.5 + Math.random() * 3.0;
      g.x = x + (Math.random() - 0.5) * 0.42;
      g.y = groundY + 0.15 + Math.random() * 0.72;
      g.z = z + (Math.random() - 0.5) * 0.42;
      g.groundY = groundY;
      g.vx = dirX * forward + Math.cos(a) * radial;
      g.vy = 2.6 + Math.random() * 6.2;
      g.vz = dirZ * forward + Math.sin(a) * radial;
      g.rx = Math.random() * Math.PI * 2;
      g.ry = Math.random() * Math.PI * 2;
      g.rz = Math.random() * Math.PI * 2;
      g.vrx = (Math.random() - 0.5) * 18;
      g.vry = (Math.random() - 0.5) * 18;
      g.vrz = (Math.random() - 0.5) * 18;
      const base = 0.38 + Math.random() * 0.95;
      g.sx = base * (0.7 + Math.random() * 0.65);
      g.sy = base * (0.6 + Math.random() * 0.65);
      g.sz = base * (0.7 + Math.random() * 0.65);
      g.color.set(palette[i % palette.length]!);
    }
    this.bloodBurst(x, groundY + 0.5, z, dirX, dirZ, 2.3);
    for (let i = 0; i < 4; i++) {
      const dist = i * 0.65;
      this.bloodPool(x + dirX * dist, groundY, z + dirZ * dist, 1.15 - i * 0.15);
    }
    this.word('crac', x, groundY + 1.5, z);
  }

  /** Nubecitas grises de enojo que suben (conductor asustado). */
  anger(x: number, y: number, z: number): void {
    for (let i = 0; i < 3; i++) {
      const p = this.take('puff');
      if (!p) return;
      p.material.map = this.cloudTex;
      p.material.color.set('#b9b2ae');
      p.material.depthTest = true;
      this.launch(p, x + (i - 1) * 0.3, y, z, (i - 1) * 0.4, 1.2, 0, 0.7, 0.35);
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.sprite.visible) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.sprite.visible = false;
        continue;
      }
      const s = p.sprite;
      s.position.x += p.vx * dt;
      s.position.y += p.vy * dt;
      s.position.z += p.vz * dt;
      let scale = p.size;
      switch (p.kind) {
        case 'word':
          scale *= t < 0.15 ? 0.5 + (t / 0.15) * 0.65 : 1.15 - Math.min(0.15, (t - 0.15) * 0.6);
          p.vy *= Math.exp(-3 * dt);
          p.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
          s.scale.set(scale, scale * 0.5, 1);
          continue;
        case 'blood':
          p.vx *= Math.exp(-2.2 * dt);
          p.vz *= Math.exp(-2.2 * dt);
          p.vy -= 12 * dt;
          p.material.rotation += p.spin * dt;
          scale *= 1 - t * 0.35;
          p.material.opacity = t < 0.65 ? 0.95 : (1 - (t - 0.65) / 0.35) * 0.95;
          break;
        case 'flash':
          scale *= 1.15 - t * 0.5;
          p.material.opacity = 1 - t;
          break;
        case 'spark':
          p.vx *= Math.exp(-3 * dt);
          p.vz *= Math.exp(-3 * dt);
          p.vy -= 10 * dt;
          scale *= 1 - t * 0.5;
          p.material.opacity = 1 - t;
          break;
        case 'star':
          p.vy -= 9 * dt;
          p.material.rotation += p.spin * dt;
          p.material.opacity = 1 - t * t;
          break;
        case 'dust':
        case 'puff':
          p.vx *= Math.exp(-4 * dt);
          p.vz *= Math.exp(-4 * dt);
          p.vy *= Math.exp(-3 * dt);
          scale *= 0.6 + t * 0.9;
          p.material.opacity = (1 - t) * 0.9;
          break;
        case 'smoke':
          p.vx *= Math.exp(-1.8 * dt);
          p.vz *= Math.exp(-1.8 * dt);
          p.vy *= Math.exp(-0.7 * dt);
          scale *= 0.65 + t * 1.45;
          p.material.opacity = t < 0.15 ? (t / 0.15) * 0.82 : (1 - (t - 0.15) / 0.85) * 0.82;
          break;
        case 'fire':
          p.vx *= Math.exp(-3 * dt);
          p.vz *= Math.exp(-3 * dt);
          p.vy *= Math.exp(-1.1 * dt);
          scale *= 1.1 - t * 0.65;
          p.material.opacity = (1 - t * t) * 0.95;
          break;
        case 'mushroom':
          p.vx *= Math.exp(-1.9 * dt);
          p.vz *= Math.exp(-1.9 * dt);
          p.vy *= Math.exp(-1.85 * dt);
          scale *= 0.55 + Math.pow(t, 0.55) * 1.65;
          p.material.opacity = t < 0.12 ? (t / 0.12) * 0.94 : (1 - (t - 0.12) / 0.88) * 0.94;
          break;
      }
      s.scale.set(scale, scale, 1);
    }

    for (const b of this.pools) {
      if (!b.mesh.visible) continue;
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) {
        b.mesh.visible = false;
        continue;
      }
      const grow = Math.min(1, b.age / 0.35);
      b.mesh.scale.setScalar(b.targetSize * (0.35 + 0.65 * grow));
      b.material.opacity = t < 0.7 ? 0.88 : (1 - (t - 0.7) / 0.3) * 0.88;
    }

    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const t = r.age / r.life;
      if (t >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const ease = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(0.5 + (r.maxRadius - 0.5) * ease);
      r.material.opacity = (1 - t) * 0.4;
    }

    let gibCount = 0;
    for (const g of this.gibs) {
      if (!g.active) continue;
      g.age += dt;
      const t = g.age / g.life;
      if (t >= 1) {
        g.active = false;
        continue;
      }
      g.vy -= 20 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      const floor = g.groundY + 0.04 * g.sy;
      if (g.y <= floor) {
        g.y = floor;
        if (Math.abs(g.vy) > 1.0) {
          g.vy = -g.vy * 0.32;
          g.vx *= 0.62;
          g.vz *= 0.62;
          g.vrx *= 0.6;
          g.vry *= 0.6;
          g.vrz *= 0.6;
        } else {
          g.vy = 0;
          const drag = Math.exp(-8 * dt);
          g.vx *= drag;
          g.vz *= drag;
          g.vrx *= drag;
          g.vry *= drag;
          g.vrz *= drag;
        }
      }
      g.rx += g.vrx * dt;
      g.ry += g.vry * dt;
      g.rz += g.vrz * dt;
      const shrink = t < 0.8 ? 1 : Math.max(0.01, (1 - t) / 0.2);
      this.tmpPos.set(g.x, g.y, g.z);
      this.tmpQuat.setFromEuler(this.tmpEuler.set(g.rx, g.ry, g.rz));
      this.tmpScale.set(g.sx * shrink, g.sy * shrink, g.sz * shrink);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.gibMesh.setMatrixAt(gibCount, this.tmpMat);
      this.gibMesh.setColorAt(gibCount, g.color);
      gibCount++;
    }
    this.gibMesh.count = gibCount;
    this.gibMesh.instanceMatrix.needsUpdate = true;
    if (this.gibMesh.instanceColor) this.gibMesh.instanceColor.needsUpdate = true;
  }

  private takeGib(): GibPiece | null {
    let pick: GibPiece | null = null;
    for (const g of this.gibs) {
      if (!g.active) return g;
      if (!pick || g.age / g.life > pick.age / pick.life) pick = g;
    }
    return pick;
  }

  private take(kind: Kind): Particle | null {
    let pick: Particle | null = null;
    for (const p of this.pool) {
      if (!p.sprite.visible) {
        pick = p;
        break;
      }
      if (!pick || p.age / p.life > pick.age / pick.life) pick = p;
    }
    if (!pick) return null;
    pick.kind = kind;
    pick.material.color.set('#ffffff');
    pick.material.rotation = 0;
    pick.material.opacity = 1;
    pick.spin = 0;
    return pick;
  }

  private launch(p: Particle, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    p.sprite.position.set(x, y, z);
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.sprite.scale.set(size, p.kind === 'word' ? size * 0.5 : size, 1);
    p.material.needsUpdate = true;
    p.sprite.visible = true;
  }

  private wordTexture(w: EffectWord): THREE.Texture {
    let tex = this.words.get(w);
    if (!tex) {
      const { text, fill } = WORDS[w];
      tex = canvasTexture(256, 128, (ctx) => {
        ctx.font = FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 14;
        ctx.strokeStyle = OUTLINE;
        ctx.strokeText(text, 128, 66);
        ctx.fillStyle = fill;
        ctx.fillText(text, 128, 66);
      });
      this.words.set(w, tex);
    }
    return tex;
  }
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Estrellita amarilla redondeada con borde marrón. */
function drawStar(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 12 : 27;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.fillStyle = PALETTE.lampLight;
  ctx.fill();
}

/** Nubecita blanca suave (se tiñe con el color del material). */
function drawCloud(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.fill();
}

/** Gota de sangre estilizada (blanca para teñirse en varios tonos carmesí). */
function drawBloodDrop(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(32, 35, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(18, 28);
  ctx.quadraticCurveTo(32, 4, 46, 28);
  ctx.fill();
}

/** Charco orgánico de sangre en el suelo con gotitas satélites. */
function drawBloodPool(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ffffff';
  const blobs: [number, number, number][] = [
    [64, 64, 34],
    [48, 54, 20],
    [82, 58, 22],
    [56, 82, 18],
    [78, 78, 16],
    [32, 72, 9],
    [98, 48, 8],
    [70, 30, 7],
    [95, 86, 6],
  ];
  for (const [cx, cy, r] of blobs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Destello en estrella para fogonazo del rifle y chispas. */
function drawMuzzleFlash(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const r = i % 2 ? 9 : 29;
    const a = (i * Math.PI) / 6;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}
