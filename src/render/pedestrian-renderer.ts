import * as THREE from 'three';
import { KO } from '../data/combat';
import type { EarShape } from '../data/npcs';
import { WEAPONS } from '../data/weapons';
import { POLICE } from '../data/wanted';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOP_TIME, type PedAnim, type Pedestrian, type PedestrianSystem } from '../systems/pedestrians';
import { blobTexture } from './blob-shadow';
import { toonGradient, toonMaterial } from './materials';
import { PALETTE } from './palette';

const EYE_COLOR = '#4e4441';
const BIRD_COLOR = '#ffe29a';
/** Pajaritos que giran sobre la cabeza de un peatón mareado o K.O. */
const BIRDS = 3;

/**
 * Dibuja a todos los peatones con una `InstancedMesh` por parte del cuerpo (cuerpo, cabeza,
 * hocico, ojos, orejas por forma, brazos, piernas y sombra): ~10 draw calls para toda la
 * población. Las extremidades se animan componiendo matrices por instancia.
 */
export class PedestrianRenderer {
  readonly root = new THREE.Group();
  private readonly parts: Record<string, THREE.InstancedMesh> = {};
  private readonly tmpRoot = new THREE.Matrix4();
  private readonly tmpLocal = new THREE.Matrix4();
  private readonly tmpOut = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly counts: Record<string, number> = {};

  constructor(private readonly capacity: number) {
    const white = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: toonGradient() });
    const limb = new THREE.CapsuleGeometry(0.055, 0.14, 4, 8).translate(0, -0.11, 0);
    this.add('body', new THREE.SphereGeometry(0.21, 12, 10), white, 1);
    this.add('head', new THREE.SphereGeometry(0.23, 14, 12), white, 1);
    this.add('snout', new THREE.SphereGeometry(0.07, 10, 8), toonMaterial(PALETTE.trim), 1);
    this.add('eyes', new THREE.SphereGeometry(0.028, 8, 6), toonMaterial(EYE_COLOR), 2);
    this.add('ear_round', new THREE.SphereGeometry(0.08, 10, 8), white, 2);
    this.add('ear_long', new THREE.CapsuleGeometry(0.05, 0.2, 4, 8).translate(0, 0.14, 0), white, 2);
    this.add('ear_pointy', new THREE.ConeGeometry(0.075, 0.17, 8).translate(0, 0.07, 0), white, 2);
    this.add('arms', limb, white, 2);
    this.add('legs', limb, white, 2);
    // Gorrita de los perritos policía (H7): copa achatada + visera al frente.
    const cap = mergeGeometries([
      new THREE.CylinderGeometry(0.17, 0.2, 0.12, 14).translate(0, 0.06, 0),
      new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.9).translate(0, 0.0, 0.04),
    ]);
    if (cap) this.add('cap', cap, toonMaterial(POLICE.capColor), 1);
    this.add('birds', new THREE.SphereGeometry(0.05, 8, 6).scale(1, 0.8, 1.3), toonMaterial(BIRD_COLOR), BIRDS);
    // Burbuja del lanzaburbujas (H6): esfera celeste translúcida alrededor del peatón.
    const bubble = this.add(
      'bubble',
      new THREE.SphereGeometry(0.62, 18, 14),
      new THREE.MeshToonMaterial({
        color: WEAPONS.bubble.color,
        gradientMap: toonGradient(),
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      }),
      1,
    );
    bubble.renderOrder = 2;
    bubble.receiveShadow = false;

    const shadowMat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const shadow = this.add('shadow', new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMat, 1);
    shadow.renderOrder = 1;
    shadow.castShadow = false;
    shadow.receiveShadow = false;
  }

  private add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, perPed: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.capacity * perPed);
    mesh.name = `ped_${name}`;
    // Las instancias se mueven por toda la ciudad: el bounding de la geometría no sirve para culling.
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    this.parts[name] = mesh;
    this.root.add(mesh);
    return mesh;
  }

  /** Cantidad de `InstancedMesh` (≈ draw calls de los peatones). */
  get meshCount(): number {
    return Object.keys(this.parts).length;
  }

  sync(system: PedestrianSystem, viewCenter: { x: number; z: number }, viewRadius: number): void {
    for (const k of Object.keys(this.parts)) this.counts[k] = 0;
    for (const p of system.peds) {
      if (Math.hypot(p.x - viewCenter.x, p.z - viewCenter.z) > viewRadius) continue;
      this.drawPed(p, system.anim(p));
    }
    for (const [k, mesh] of Object.entries(this.parts)) {
      mesh.count = this.counts[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private drawPed(p: Pedestrian, anim: PedAnim): void {
    const t = p.animTime;
    const size = p.species.size;
    const speed = Math.hypot(p.vx, p.vz);
    let bob = 0;
    let lean = 0;
    let armL = 0;
    let armR = 0;
    // Giro lateral de los brazos (Z): negativo abre el izquierdo, positivo abre el derecho.
    let armSideL = -0.12;
    let armSideR = 0.12;
    let legL = 0;
    let legR = 0;
    let headTilt = 0;
    let jitter = 0;
    /** Giro lateral del cuerpo (Z) y alto extra para no hundirse al estar acostado. */
    let roll = 0;
    let lift = 0;
    let scale = 1;
    let birds = false;
    let bubble = false;

    switch (anim) {
      case 'walk':
      case 'run': {
        const run = anim === 'run';
        const w = Math.sin(t * (run ? 16 : 10) * Math.max(0.6, speed / 1.2) ** 0.3);
        const amp = run ? 0.9 : 0.55;
        legL = w * amp;
        legR = -w * amp;
        armL = -w * amp * 0.8;
        armR = w * amp * 0.8;
        bob = Math.abs(w) * (run ? 0.06 : 0.035);
        lean = run ? 0.18 : 0.04;
        break;
      }
      case 'sit':
        legL = legR = -1.45;
        armL = armR = -0.3;
        break;
      case 'wave': {
        const w = Math.sin(t * 11);
        armSideR = 2.6 + w * 0.35;
        bob = Math.abs(Math.sin(t * 5)) * 0.03;
        headTilt = 0.15;
        break;
      }
      case 'scared': {
        armSideL = -2.5 - Math.sin(t * 30) * 0.2;
        armSideR = 2.5 + Math.sin(t * 30) * 0.2;
        jitter = Math.sin(t * 45) * 0.025;
        if (p.reaction === 'hop') bob = Math.sin((1 - p.reactTimer / HOP_TIME) * Math.PI) * 0.45;
        break;
      }
      case 'chat': {
        const w = Math.sin(t * 6);
        armR = -0.6 + w * 0.4;
        armSideR = 0.35;
        headTilt = Math.sin(t * 3) * 0.12;
        bob = Math.abs(Math.sin(t * 3)) * 0.02;
        break;
      }
      case 'look':
        headTilt = -0.1;
        armSideL = -0.5;
        armSideR = 0.5;
        break;
      case 'dizzy':
        roll = Math.sin(t * 6) * 0.16;
        headTilt = Math.sin(t * 6 + 1) * 0.2;
        armSideL = -0.6 + Math.sin(t * 6) * 0.2;
        armSideR = 0.6 + Math.sin(t * 6) * 0.2;
        birds = true;
        break;
      case 'knocked':
        // Acostado boca arriba, brazos y piernas abiertos: tierno, nunca inmóvil del todo.
        lean = -Math.PI / 2;
        lift = 0.2;
        armSideL = -1.3;
        armSideR = 1.3;
        legL = 0.25 + Math.sin(t * 4) * 0.08;
        legR = 0.25 - Math.sin(t * 4) * 0.08;
        birds = true;
        if (p.reaction === 'poof') scale = Math.max(0.05, p.reactTimer / KO.poofTime);
        break;
      case 'bubbled':
        // Flota envuelto: gira despacito con los bracitos arriba y patalea.
        bubble = true;
        roll = Math.sin(t * 2.2) * 0.25;
        lean = Math.sin(t * 1.7) * 0.15;
        armSideL = -2.4;
        armSideR = 2.4;
        legL = Math.sin(t * 9) * 0.35;
        legR = -Math.sin(t * 9) * 0.35;
        break;
      case 'airborne':
        lean = t * 11;
        armSideL = -2.3;
        armSideR = 2.3;
        legL = 0.6;
        legR = -0.6;
        break;
      case 'getup': {
        const k = 1 - Math.max(0, p.reactTimer) / KO.getupTime;
        lean = -Math.PI / 2 * (1 - k);
        lift = 0.2 * (1 - k);
        armL = armR = -0.8 * (1 - k);
        break;
      }
      default:
        bob = Math.sin(t * 2.5) * 0.012 + 0.012;
    }

    if (p.reaction === 'shove') {
      // Empujón con las dos manitos al frente.
      armL = armR = -1.45;
      armSideL = -0.05;
      armSideR = 0.05;
      lean = 0.15;
    }

    this.q.setFromEuler(this.e.set(lean, p.facing, roll, 'YXZ'));
    this.v.set(p.x + jitter, p.y + bob + lift * size, p.z);
    this.s.setScalar(size * scale);
    this.tmpRoot.compose(this.v, this.q, this.s);

    this.color.set(p.color);
    this.put('body', 0, 0.42, 0, 0, 0, 0, 1, 1.15, 0.9, true);
    this.put('head', 0, 0.76, 0.02, headTilt, 0, 0, 1, 1, 1, true);
    this.put('snout', 0, 0.71 - headTilt * 0.1, 0.22, 0, 0, 0, 1.2, 0.85, 0.8, false);
    for (const side of [-1, 1]) this.put('eyes', side * 0.08, 0.78, 0.22, 0, 0, 0, 1, 1, 1, false);

    const ear: EarShape = p.species.ears;
    const es = p.species.earScale;
    for (const side of [-1, 1]) {
      if (ear === 'round') this.put('ear_round', side * 0.15, 0.95, 0, 0, 0, 0, es, es, es * 0.7, true);
      else if (ear === 'long') this.put('ear_long', side * 0.08, 0.93, -0.02, -0.1, 0, -side * 0.18, es, es, es, true);
      else this.put('ear_pointy', side * 0.13, 0.94, 0, 0, 0, -side * 0.3, es, es, es * 0.6, true);
    }

    if (p.role === 'police' && this.parts.cap) this.put('cap', 0, 0.94, 0.01, -0.12 + headTilt, 0, 0, 1, 1, 1, false);

    this.put('arms', -0.24, 0.55, 0, armL, 0, armSideL, 1, 1, 1, true);
    this.put('arms', 0.24, 0.55, 0, armR, 0, armSideR, 1, 1, 1, true);
    this.put('legs', -0.1, 0.25, 0, legL, 0, 0, 1, 1, 1, true);
    this.put('legs', 0.1, 0.25, 0, legR, 0, 0, 1, 1, 1, true);

    if (birds) this.drawBirds(t, size * scale);
    if (bubble) {
      const wobble = 1 + Math.sin(t * 7) * 0.04;
      this.put('bubble', 0, 0.5, 0, 0, 0, 0, wobble, 1 / wobble, wobble, false);
    }

    // Sombra en el suelo (no sigue el salto ni el vuelo: se achica un poco).
    const sh = this.parts.shadow!;
    const airborne = p.reaction === 'airborne' || p.reaction === 'bubbled';
    const height = airborne ? Math.max(0, p.y - p.groundY) : bob;
    const k = (1 / (1 + height * 2)) * scale;
    const groundY = airborne ? p.groundY : p.activity === 'sit' ? p.y - 0.3 : p.y;
    this.v.set(p.x, groundY + 0.02, p.z);
    this.q.identity();
    this.s.set(0.62 * size * k, 1, 0.5 * size * k);
    this.tmpOut.compose(this.v, this.q, this.s);
    sh.setMatrixAt(this.counts.shadow!++, this.tmpOut);
  }

  /** Pajaritos girando en ronda sobre la cabeza (en el plano horizontal, aunque esté acostado). */
  private drawBirds(t: number, size: number): void {
    const mesh = this.parts.birds!;
    // Cabeza en coordenadas del mundo.
    this.v.set(0, 0.76, 0).applyMatrix4(this.tmpRoot);
    const cx = this.v.x;
    const cy = this.v.y + 0.3 * size;
    const cz = this.v.z;
    for (let i = 0; i < BIRDS; i++) {
      const a = t * 4 + (i * Math.PI * 2) / BIRDS;
      this.v.set(cx + Math.cos(a) * 0.26 * size, cy + Math.sin(t * 8 + i) * 0.03, cz + Math.sin(a) * 0.26 * size);
      this.q.setFromEuler(this.e.set(0, -a, 0));
      this.s.setScalar(size);
      this.tmpOut.compose(this.v, this.q, this.s);
      mesh.setMatrixAt(this.counts.birds!++, this.tmpOut);
    }
  }

  /** Agrega una instancia de la parte con transformación local (relativa a la raíz del peatón). */
  private put(
    name: string,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
    fur: boolean,
  ): void {
    const mesh = this.parts[name]!;
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    this.v.set(x, y, z);
    this.s.set(sx, sy, sz);
    this.tmpLocal.compose(this.v, this.q, this.s);
    this.tmpOut.multiplyMatrices(this.tmpRoot, this.tmpLocal);
    const i = this.counts[name]!++;
    mesh.setMatrixAt(i, this.tmpOut);
    if (fur) mesh.setColorAt(i, this.color);
  }
}
