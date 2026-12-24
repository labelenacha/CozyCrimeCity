import * as THREE from 'three';
import type { BodyZone } from '../data/combat';
import { toonMaterial } from './materials';

/** Trozos en que se puede cortar un personaje: las zonas de bala más la cabeza sin el pedazo de cráneo. */
export type PartId = BodyZone | 'head';
export const PART_IDS: readonly PartId[] = ['torso', 'arm_l', 'arm_r', 'leg_l', 'leg_r', 'head', 'skull'];

export const FLESH_COLOR = '#8f1016';
const FLESH_GEO = new THREE.SphereGeometry(1, 10, 8);

/** Pedazo suelto listo para salir volando; el origen de `object` está en su centro. */
export interface BodyPiece {
  readonly object: THREE.Object3D;
  /** Semiejes de su caja, ya escalados (m). */
  readonly half: THREE.Vector3;
}

/** Tapón de carne en el corte. */
interface Stump {
  /** Hueso que queda en el cuerpo y transformación del tapón respecto de él. */
  readonly bone: string;
  readonly local: THREE.Matrix4;
  /** En reposo, normalizado a 1 m de alto. */
  readonly centre: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly radii: THREE.Vector3;
}

interface Part {
  readonly index: number[];
  readonly geometry: THREE.BufferGeometry;
  readonly stump: Stump | null;
}

const STUMP_BONE: Partial<Record<PartId, string>> = {
  arm_l: 'spine', arm_r: 'spine', leg_l: 'hips', leg_r: 'hips', head: 'neck', skull: 'head',
};

function partOfBone(name: string): PartId {
  if (name === 'head' || name.startsWith('ear')) return 'head';
  const side = name.endsWith('_l') ? 'l' : 'r';
  if (/^(upper_arm|forearm|hand)_/.test(name)) return `arm_${side}`;
  if (/^(thigh|shin|foot)_/.test(name)) return `leg_${side}`;
  return 'torso';
}

/**
 * Modelo cortado en partes a partir de los pesos del esqueleto: cada triángulo va a la zona de su
 * hueso dominante. Se calcula una vez por especie, con la plantilla en pose de reposo.
 */
export class BodyModel {
  readonly parts = new Map<PartId, Part>();
  private readonly source: THREE.SkinnedMesh;
  private readonly normScale: number;
  private readonly vertexBone: string[] = [];
  private readonly without = new Map<string, THREE.BufferGeometry>();

  constructor(scene: THREE.Object3D, normScale: number) {
    this.normScale = normScale;
    let found: THREE.SkinnedMesh | undefined;
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) found ??= o;
    });
    if (!found?.geometry.index) throw new Error('BodyModel: el modelo no tiene malla con esqueleto indexada');
    const mesh = (this.source = found);
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const skinIndex = geo.getAttribute('skinIndex');
    const skinWeight = geo.getAttribute('skinWeight');
    const n = pos.count;

    // Malla en reposo, en el espacio del personaje (pies en el origen, 1 m de alto).
    const restPos = new Float32Array(n * 3);
    const restNrm = new Float32Array(n * 3);
    const normalMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const v = new THREE.Vector3();
    const vertexPart: PartId[] = [];
    for (let i = 0; i < n; i++) {
      mesh.applyBoneTransform(i, v.fromBufferAttribute(pos, i)).applyMatrix4(mesh.matrixWorld).multiplyScalar(normScale);
      v.toArray(restPos, i * 3);
      v.fromBufferAttribute(nrm, i).applyMatrix3(normalMat).normalize().toArray(restNrm, i * 3);
      let k = 0;
      for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, k)) k = j;
      const bone = mesh.skeleton.bones[skinIndex.getComponent(i, k)]!.name;
      this.vertexBone.push(bone);
      vertexPart.push(partOfBone(bone));
    }
    const rest = new THREE.BufferGeometry();
    rest.setAttribute('position', new THREE.BufferAttribute(restPos, 3));
    rest.setAttribute('normal', new THREE.BufferAttribute(restNrm, 3));
    const uv = geo.getAttribute('uv');
    if (uv) rest.setAttribute('uv', uv);

    // Elipsoide medio de la cabeza: a diferencia de la caja, no lo inflan cuernos ni hocicos.
    const headVerts = this.vertexBone.flatMap((b, i) => (b === 'head' ? [new THREE.Vector3().fromArray(restPos, i * 3)] : []));
    const headC = headVerts.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(headVerts.length || 1);
    const headH = new THREE.Vector3();
    for (const p of headVerts) headH.add(v.set(Math.abs(p.x - headC.x), Math.abs(p.y - headC.y), Math.abs(p.z - headC.z)));
    // En una esfera, el desvío medio por eje es la mitad del radio.
    headH.multiplyScalar(2 / (headVerts.length || 1));

    const index = new Map<PartId, number[]>(PART_IDS.map((id) => [id, []]));
    const rings = new Map<PartId, Set<number>>(PART_IDS.map((id) => [id, new Set()]));
    for (let t = 0; t < geo.index!.count; t += 3) {
      const tri = [geo.index!.getX(t), geo.index!.getX(t + 1), geo.index!.getX(t + 2)] as const;
      const [a, b, c] = tri.map((i) => vertexPart[i]!) as [PartId, PartId, PartId];
      let part = b === c ? b : a;
      if (a !== b || b !== c) for (const id of new Set([a, b, c])) for (const i of tri) rings.get(id)!.add(i);
      if (part === 'head') {
        const cx = tri.reduce((s, i) => s + restPos[i * 3]!, 0) / 3 - headC.x;
        const cy = tri.reduce((s, i) => s + restPos[i * 3 + 1]!, 0) / 3 - headC.y;
        // Corte en diagonal: el cuarto superior de un lado, con su oreja.
        if (cx > -headH.x * 0.1 && (cx / headH.x) * 0.6 + (cy / headH.y) * 0.8 > 0.42) part = 'skull';
      }
      index.get(part)!.push(...tri);
    }

    for (const id of PART_IDS) {
      const idx = index.get(id)!;
      const g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(rest.attributes)) g.setAttribute(name, attr);
      g.setIndex(idx);
      // La caja solo cuenta sus propios triángulos (los atributos son de todo el cuerpo).
      const box = new THREE.Box3();
      for (const i of idx) box.expandByPoint(v.fromArray(restPos, i * 3));
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      this.parts.set(id, { index: idx, geometry: g, stump: this.makeStump(id, rings.get(id)!, restPos, box.getCenter(new THREE.Vector3()), headC, headH) });
    }
  }

  private makeStump(id: PartId, ring: Set<number>, restPos: Float32Array, partC: THREE.Vector3, headC: THREE.Vector3, headH: THREE.Vector3): Stump | null {
    const boneName = STUMP_BONE[id];
    const bone = this.source.skeleton.bones.find((b) => b.name === boneName);
    if (!boneName || !bone) return null;
    const centre = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const radii = new THREE.Vector3();
    if (id === 'skull') {
      centre.copy(headC);
      radii.copy(headH).multiplyScalar(0.78);
    } else {
      if (ring.size === 0) return null;
      const v = new THREE.Vector3();
      for (const i of ring) centre.add(v.fromArray(restPos, i * 3));
      centre.divideScalar(ring.size);
      // Disco del grosor del corte, aplastado a lo largo del miembro.
      const axis = partC.clone().sub(centre).normalize();
      let r = 0;
      for (const i of ring) r += v.fromArray(restPos, i * 3).sub(centre).projectOnPlane(axis).length();
      r = (r / ring.size) * 0.9;
      quat.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, axis);
      radii.set(r, r * 0.45, r);
    }
    const k = 1 / this.normScale;
    const local = new THREE.Matrix4()
      .compose(centre.clone().multiplyScalar(k), quat, radii.clone().multiplyScalar(k))
      .premultiply(bone.matrixWorld.clone().invert());
    return { bone: boneName, local, centre, quat, radii };
  }

  /** Malla con esqueleto sin las partes perdidas (se comparte entre todos los que perdieron lo mismo). */
  geometryWithout(lost: ReadonlySet<BodyZone>): THREE.BufferGeometry {
    if (lost.size === 0) return this.source.geometry;
    const key = [...lost].sort().join();
    let g = this.without.get(key);
    if (!g) {
      g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(this.source.geometry.attributes)) g.setAttribute(name, attr);
      g.setIndex(PART_IDS.filter((id) => !(lost as ReadonlySet<PartId>).has(id)).flatMap((id) => this.parts.get(id)!.index));
      this.without.set(key, g);
    }
    return g;
  }

  /** Lugar de una marca de bala en la piel de `zone`, respecto de su hueso; `null` si no hay dónde. */
  placeMark(zone: BodyZone, angle: number, seed: number, size: number): { bone: string; local: THREE.Matrix4 } | null {
    const { index, geometry } = this.parts.get(zone)!;
    if (index.length === 0) return null;
    const pos = geometry.getAttribute('position');
    const nrm = geometry.getAttribute('normal');
    const from = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const v = new THREE.Vector3();
    // De unos cuantos puntos al azar, el que mejor mira hacia quien disparó.
    let best = index[0]!;
    let bestDot = -Infinity;
    for (let i = 0; i < 14; i++) {
      const c = index[Math.floor((((seed + i * 0.618034) * 7.13) % 1) * index.length)]!;
      const d = v.fromBufferAttribute(nrm, c).dot(from);
      if (d > bestDot) {
        bestDot = d;
        best = c;
      }
    }
    const name = this.vertexBone[best]!;
    const bone = this.source.skeleton.bones.find((b) => b.name === name)!;
    const k = 1 / this.normScale;
    const normal = new THREE.Vector3().fromBufferAttribute(nrm, best);
    const quat = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), seed * Math.PI * 2));
    const local = new THREE.Matrix4()
      .compose(v.fromBufferAttribute(pos, best).addScaledVector(normal, 0.016).multiplyScalar(k), quat, new THREE.Vector3().setScalar(size * k))
      .premultiply(bone.matrixWorld.clone().invert());
    return { bone: name, local };
  }

  /** Parte suelta con su textura, contorno y carne en los cortes, colocada según `matrix` (la del cuerpo). */
  piece(id: PartId, material: THREE.Material, outline: THREE.Material, matrix: THREE.Matrix4): BodyPiece {
    const part = this.parts.get(id)!;
    if (id === 'skull') {
      // La carne del cráneo es del tamaño de la cabeza: el pedazo suelto lleva solo un poco por dentro.
      const box = part.geometry.boundingBox!;
      const radii = box.getSize(new THREE.Vector3()).multiplyScalar(0.36);
      const centre = box.getCenter(new THREE.Vector3()).lerp(part.stump!.centre, 0.12);
      return makePiece(part.geometry, material, outline, matrix, [{ centre, quat: part.stump!.quat, radii }]);
    }
    const stumps = id === 'torso' ? PART_IDS.filter((p) => p !== 'skull').map((p) => this.parts.get(p)!.stump) : [part.stump];
    if (id === 'head') stumps.push(this.parts.get('skull')!.stump);
    return makePiece(part.geometry, material, outline, matrix, stumps.filter((s) => s !== null));
  }
}

/** Arma un pedazo suelto con cualquier geometría, centrado en su caja. */
export function makePiece(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  outline: THREE.Material | null,
  matrix: THREE.Matrix4,
  stumps: readonly Pick<Stump, 'centre' | 'quat' | 'radii'>[] = [],
): BodyPiece {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const centre = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const object = new THREE.Group();
  matrix.decompose(object.position, object.quaternion, object.scale);
  const half = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(0.5).multiply(object.scale);
  object.position.copy(centre).applyMatrix4(matrix);
  for (const mat of outline ? [material, outline] : [material]) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.copy(centre).negate();
    object.add(mesh);
  }
  for (const s of stumps) {
    const flesh = new THREE.Mesh(FLESH_GEO, toonMaterial(FLESH_COLOR));
    flesh.position.copy(s.centre).sub(centre);
    flesh.quaternion.copy(s.quat);
    flesh.scale.copy(s.radii);
    object.add(flesh);
  }
  return { object, half };
}

interface FlyingPiece extends BodyPiece {
  readonly velocity: THREE.Vector3;
  readonly spinAxis: THREE.Vector3;
  spin: number;
  age: number;
  groundY: number;
  bled: boolean;
  readonly scale: THREE.Vector3;
}

const PIECE_LIFE = 45;
const PIECE_FADE = 0.6;
const MAX_PIECES = 24;

/** Pedazos de cuerpo que vuelan, rebotan, ruedan y quedan tirados sangrando. */
export class FlyingPieces {
  readonly root = new THREE.Group();
  private readonly pieces: FlyingPiece[] = [];
  private readonly dq = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly flat = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();

  /** `onLand`: primera vez que toca el piso; `onTrail`: gotea mientras vuela. */
  constructor(
    private readonly ground: (x: number, y: number, z: number) => number | null,
    private readonly onLand: (x: number, y: number, z: number, size: number) => void,
    private readonly onTrail: (x: number, y: number, z: number, dirX: number, dirZ: number) => void,
  ) {}

  get count(): number {
    return this.pieces.length;
  }

  fling(piece: BodyPiece, groundY: number, vx: number, vy: number, vz: number): void {
    if (this.pieces.length >= MAX_PIECES) this.root.remove(this.pieces.shift()!.object);
    this.root.add(piece.object);
    this.pieces.push({
      ...piece,
      velocity: new THREE.Vector3(vx, vy, vz),
      spinAxis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
      spin: 5 + Math.random() * 9,
      age: 0,
      groundY,
      bled: false,
      scale: piece.object.scale.clone(),
    });
    const { x, y, z } = piece.object.position;
    const len = Math.hypot(vx, vz) || 1;
    this.onTrail(x, y, z, vx / len, vz / len);
  }

  update(dt: number): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i]!;
      p.age += dt;
      const left = PIECE_LIFE - p.age;
      if (left <= 0) {
        this.root.remove(p.object);
        this.pieces.splice(i, 1);
        continue;
      }
      const o = p.object;
      if (left < PIECE_FADE) o.scale.copy(p.scale).multiplyScalar(Math.max(0.01, left / PIECE_FADE));
      // Quieto en el piso: nada que simular.
      if (p.bled && p.age > 6) continue;

      p.velocity.y -= 18 * dt;
      const nx = o.position.x + p.velocity.x * dt;
      const nz = o.position.z + p.velocity.z * dt;
      const g = this.ground(nx, p.groundY, nz);
      if (g === null) {
        // Contra un muro: rebota hacia atrás.
        p.velocity.x *= -0.35;
        p.velocity.z *= -0.35;
      } else {
        p.groundY = g;
        o.position.x = nx;
        o.position.z = nz;
      }
      o.position.y += p.velocity.y * dt;
      o.quaternion.premultiply(this.dq.setFromAxisAngle(p.spinAxis, p.spin * dt));

      // Alto real de la caja según cómo está girada, para apoyar sin hundirse.
      const e = this.m.makeRotationFromQuaternion(o.quaternion).elements;
      const reach = (Math.abs(e[1]!) * p.half.x + Math.abs(e[5]!) * p.half.y + Math.abs(e[9]!) * p.half.z) * 0.85;
      if (o.position.y > p.groundY + reach) continue;
      o.position.y = p.groundY + reach;
      if (!p.bled) {
        p.bled = true;
        this.onLand(o.position.x, p.groundY, o.position.z, 0.35 + Math.max(p.half.x, p.half.y, p.half.z) * 0.9);
      }
      if (p.velocity.y < -1.5) {
        p.velocity.y *= -0.32;
        p.velocity.x *= 0.65;
        p.velocity.z *= 0.65;
        p.spin *= 0.55;
        continue;
      }
      p.velocity.y = 0;
      const drag = Math.exp(-5 * dt);
      p.velocity.x *= drag;
      p.velocity.z *= drag;
      p.spin *= Math.exp(-9 * dt);
      // Se acuesta sobre su lado más largo en vez de quedar parado de punta.
      const h = p.half;
      this.axis.set(h.x >= h.y && h.x >= h.z ? 1 : 0, h.y > h.x && h.y >= h.z ? 1 : 0, h.z > h.x && h.z > h.y ? 1 : 0).applyQuaternion(o.quaternion);
      this.flat.set(this.axis.x + 1e-3, 0, this.axis.z).normalize().lerp(this.axis, Math.exp(-7 * dt)).normalize();
      o.quaternion.premultiply(this.dq.setFromUnitVectors(this.axis, this.flat)).normalize();
    }
  }
}
