import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { KO, RUN_OVER, WOUND, type BodyZone } from '../data/combat';
import { ALL_SPECIES, type EarShape } from '../data/npcs';
import { POLICE } from '../data/wanted';
import type { WeaponId } from '../data/weapons';
import { VOLLEY_HOP_TIME } from '../systems/beach-volleyball';
import { HOP_TIME, isOneLegged, TOWEL_HEIGHT, type PedAnim, type Pedestrian, type PedestrianSystem } from '../systems/pedestrians';
import { BodyModel, FLESH_COLOR, makePiece, PART_IDS, type BodyPiece, type PartId } from './body-parts';
import { blobTexture } from './blob-shadow';
import { applyDrivingPose, buildDriverRig, raiseArms, type CatModel, type DriverRig, type DrivingPoseInput } from './cat-model';
import { toonGradient, toonMaterial } from './materials';
import { PALETTE } from './palette';

const EYE_COLOR = '#4e4441';
const BIRD_COLOR = '#ffe29a';
/** Contorno marrón compartido con el gato protagonista (casco invertido). */
const OUTLINE_COLOR = '#502817';
const OUTLINE_WIDTH = 0.011;
/** Pajaritos que giran sobre la cabeza de un peatón mareado o K.O. */
const BIRDS = 3;
/** Lado de la marca de bala (m). */
const BULLET_MARK_SIZE = 0.15;

interface SpeciesTemplate {
  readonly scene: THREE.Group;
  readonly clips: readonly THREE.AnimationClip[];
  readonly normScale: number;
  readonly body: BodyModel;
}

interface PedVisual {
  readonly speciesId: string;
  readonly group: THREE.Group;
  readonly mixer: THREE.AnimationMixer;
  readonly actions: Map<string, THREE.AnimationAction>;
  readonly material: THREE.MeshToonMaterial | null;
  readonly weaponMesh: THREE.Object3D | null;
  currentClip: string | null;
  /** Malla y contorno, a los que se les quitan las partes perdidas. */
  readonly meshes: readonly THREE.SkinnedMesh[];
  readonly bones: ReadonlyMap<string, THREE.Object3D>;
  /** Esqueleto de la pose sentada, solo si está manejando. */
  rig: DriverRig | null;
  /** Animación limpia de cada hueso, sin las poses que se suman encima. */
  readonly cleanPose: Map<THREE.Object3D, THREE.Quaternion>;
  /** Marcas de bala ya ubicadas (mismo orden que `bulletMarks`). */
  readonly marks: ReturnType<BodyModel['placeMark']>[];
}

/** Heridas visibles de un cuerpo. */
export type Wounds = Pick<Pedestrian, 'lost' | 'bulletMarks'>;

/** Gatito de un jugador en línea, para dibujarle heridas y barra de vida como a un NPC. */
export interface PlayerCat {
  readonly model: CatModel;
  readonly wounds: Wounds;
  readonly hp: number;
  readonly maxHp: number;
}

/** NPC al volante: se dibuja sentado en `seat`, con la orientación del vehículo. */
export interface SeatedDriver {
  readonly ped: Pedestrian;
  readonly seat: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly pose: DrivingPoseInput;
}

function createOutlineMaterial(width: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;');
  };
  return mat;
}

function mapClip(anim: PedAnim): string {
  switch (anim) {
    case 'walk':
      return 'walk';
    case 'run':
    case 'burning':
      return 'run';
    case 'airborne':
    case 'hood':
      return 'fall';
    default:
      return 'idle';
  }
}

/**
 * Dibuja a los peatones y pingüinos policía usando sus modelos 3D `.glb` bípedos (toon + contorno
 * invertido, mismo estilo que el gato protagonista) con respaldo greybox instanciado mientras cargan.
 * Pajaritos de mareo, burbujas y sombras siguen usando `InstancedMesh`.
 */
export class PedestrianRenderer {
  readonly root = new THREE.Group();
  private readonly modelsRoot = new THREE.Group();
  private readonly parts: Record<string, THREE.InstancedMesh> = {};
  private readonly templates = new Map<string, SpeciesTemplate>();
  private readonly visuals = new Map<string, PedVisual>();
  private readonly activeIds = new Set<string>();
  private readonly outlineMat = createOutlineMaterial(OUTLINE_WIDTH);
  private readonly tmpRoot = new THREE.Matrix4();
  private readonly tmpLocal = new THREE.Matrix4();
  private readonly tmpOut = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly counts: Record<string, number> = {};
  private readonly weaponModels: Partial<Record<WeaponId, THREE.Object3D>>;

  constructor(
    private readonly capacity: number,
    baseUrl = '/',
    weaponModels: Partial<Record<WeaponId, THREE.Object3D>> = {},
  ) {
    this.weaponModels = weaponModels;
    this.root.add(this.modelsRoot);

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
    const cap = mergeGeometries([
      new THREE.CylinderGeometry(0.17, 0.2, 0.12, 14).translate(0, 0.06, 0),
      new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.9).translate(0, 0.0, 0.04),
    ]);
    if (cap) this.add('cap', cap, toonMaterial(POLICE.capColor), 1);
    this.add('birds', new THREE.SphereGeometry(0.05, 8, 6).scale(1, 0.8, 1.3), toonMaterial(BIRD_COLOR), BIRDS);
    // Manchas de sangre estilizadas sobre el cuerpo de NPCs heridos o derribados.
    const woundMark = this.add('wound_mark', new THREE.SphereGeometry(0.09, 10, 8).scale(1.1, 0.85, 0.25), toonMaterial('#b3171d'), 2);
    woundMark.renderOrder = 3;
    // Agujeros de bala pegados a la piel y tapones de carne donde se arrancó una parte.
    const holeMat = new THREE.MeshBasicMaterial({
      map: bulletHoleTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.add('bullet_hole', new THREE.PlaneGeometry(1, 1), holeMat, 4).renderOrder = 3;
    this.add('stump', new THREE.SphereGeometry(1, 10, 8), toonMaterial(FLESH_COLOR), 2);
    // Barra de vida compacta sobre NPCs heridos en pie (fondo oscuro + relleno rojo).
    const hpBg = this.add('hp_bg', new THREE.BoxGeometry(0.46, 0.065, 0.025), new THREE.MeshBasicMaterial({ color: '#3b2420' }), 1);
    hpBg.renderOrder = 8;
    const hpFill = this.add('hp_fill', new THREE.BoxGeometry(0.42, 0.04, 0.03), new THREE.MeshBasicMaterial({ color: '#dc2626' }), 1);
    hpFill.renderOrder = 9;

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

    this.preloadModels(baseUrl);
  }

  private preloadModels(baseUrl: string): void {
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const loader = new GLTFLoader();
    for (const sp of ALL_SPECIES) {
      if (!sp.model) continue;
      loader
        .loadAsync(base + sp.model)
        .then((gltf) => {
          const box = new THREE.Box3().setFromObject(gltf.scene);
          const rawH = Math.max(box.getSize(new THREE.Vector3()).y, 1e-4);
          const normScale = 1.0 / rawH;
          let mat: THREE.MeshToonMaterial | null = null;
          gltf.scene.traverse((o) => {
            if (!(o instanceof THREE.Mesh)) return;
            const old = o.material as THREE.MeshStandardMaterial;
            if (!mat) {
              const map = old.map;
              if (map) map.colorSpace = THREE.SRGBColorSpace;
              mat = new THREE.MeshToonMaterial({ map, gradientMap: toonGradient() });
            }
            o.material = mat;
            if ((old as THREE.Material) !== mat) old.dispose();
            o.castShadow = false;
            o.receiveShadow = true;
          });
          this.templates.set(sp.id, { scene: gltf.scene, clips: gltf.animations, normScale, body: new BodyModel(gltf.scene, normScale) });
        })
        .catch((err) => {
          console.warn(`PedestrianRenderer: no se pudo cargar ${sp.id} (${String(err)}); se usa greybox.`);
        });
    }
  }

  private getOrCreateVisual(p: Pedestrian, tpl: SpeciesTemplate, driving = false): PedVisual {
    const existing = this.visuals.get(p.id);
    if (existing && existing.speciesId === p.species.id && (existing.rig !== null) === driving) return existing;
    if (existing) {
      existing.material?.dispose();
      this.modelsRoot.remove(existing.group);
      this.visuals.delete(p.id);
    }

    const cloned = SkeletonUtils.clone(tpl.scene) as THREE.Group;
    cloned.scale.setScalar(tpl.normScale);

    // Casco invertido para contorno marrón + copia ligera de material para tintes de herida/daño.
    const skinned: THREE.SkinnedMesh[] = [];
    let visMat: THREE.MeshToonMaterial | null = null;
    cloned.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshToonMaterial) {
        if (!visMat) visMat = o.material.clone();
        o.material = visMat;
      }
      if (o instanceof THREE.SkinnedMesh) skinned.push(o);
    });
    const hulls: THREE.SkinnedMesh[] = [];
    for (const mesh of skinned) {
      const hull = new THREE.SkinnedMesh(mesh.geometry, this.outlineMat);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.name = `${mesh.name}_outline`;
      mesh.parent?.add(hull);
      hulls.push(hull);
    }
    const bones = new Map<string, THREE.Object3D>();
    cloned.traverse((o) => {
      if (o instanceof THREE.Bone) bones.set(o.name, o);
    });

    const group = new THREE.Group();
    group.add(cloned);
    let weaponMesh: THREE.Object3D | null = null;
    if (p.weapon) {
      const wtpl = this.weaponModels[p.weapon];
      if (wtpl) {
        weaponMesh = wtpl.clone(true);
        weaponMesh.scale.setScalar(0.85);
        weaponMesh.position.set(0.24, 0.54, 0.24);
        group.add(weaponMesh);
      }
    }
    this.modelsRoot.add(group);

    const mixer = new THREE.AnimationMixer(cloned);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of tpl.clips) {
      actions.set(clip.name, mixer.clipAction(clip));
    }
    const vis: PedVisual = {
      speciesId: p.species.id,
      group,
      mixer,
      actions,
      material: visMat,
      weaponMesh,
      currentClip: null,
      meshes: [...skinned, ...hulls],
      bones,
      rig: driving ? buildDriverRig(group, cloned) : null,
      cleanPose: new Map([...bones.values()].map((b) => [b, b.quaternion.clone()])),
      marks: [],
    };
    this.visuals.set(p.id, vis);
    return vis;
  }

  /**
   * Partes sueltas del peatón en su pose actual, para que salgan volando. Sin `ids`, el cuerpo entero
   * (menos lo que ya había perdido).
   */
  pieces(p: Pedestrian, ids?: readonly BodyZone[]): BodyPiece[] {
    const wanted: readonly PartId[] = ids ?? PART_IDS.filter((id) => id === 'head' || !p.lost.has(id));
    const vis = this.visuals.get(p.id);
    const tpl = this.templates.get(p.species.id);
    const matrix = new THREE.Matrix4();
    if (vis) matrix.compose(vis.group.position, vis.group.quaternion, vis.group.scale);
    else matrix.compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.facing, 0)), new THREE.Vector3().setScalar(p.species.size));
    if (tpl) {
      let material: THREE.Material | undefined;
      tpl.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) material ??= o.material as THREE.Material;
      });
      // Entero, el cráneo sale pegado a la cabeza como un segundo pedazo de la misma explosión.
      return wanted.map((id) => tpl.body.piece(id, material!, this.outlineMat, matrix));
    }
    // Greybox: las mismas piezas instanciadas, sueltas.
    const at: Partial<Record<PartId, readonly [string, number, number]>> = {
      torso: ['body', 0, 0.42], head: ['head', 0, 0.76], arm_l: ['arms', 0.24, 0.55], arm_r: ['arms', -0.24, 0.55], leg_l: ['legs', 0.1, 0.25], leg_r: ['legs', -0.1, 0.25],
    };
    return wanted.flatMap((id) => {
      const spot = at[id];
      if (!spot) return [];
      const m = matrix.clone().multiply(new THREE.Matrix4().makeTranslation(spot[1], spot[2], 0));
      return [makePiece(this.parts[spot[0]]!.geometry, toonMaterial(p.color), null, m)];
    });
  }

  private add(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, perPed: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.capacity * perPed);
    mesh.name = `ped_${name}`;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    this.parts[name] = mesh;
    this.root.add(mesh);
    return mesh;
  }

  /** Cantidad de mallas activas aproximadas (para el panel F3). */
  get meshCount(): number {
    return Object.keys(this.parts).length + this.visuals.size;
  }

  sync(
    system: PedestrianSystem,
    drivers: readonly SeatedDriver[],
    viewCenter: { x: number; z: number },
    viewRadius: number,
    dt = 1 / 60,
  ): void {
    for (const k of Object.keys(this.parts)) this.counts[k] = 0;
    this.activeIds.clear();
    const stepDt = Math.min(Math.max(dt, 0), 0.1);

    const effectiveRadius = Math.min(viewRadius, 16);
    for (const p of system.peds) {
      if (Math.hypot(p.x - viewCenter.x, p.z - viewCenter.z) > effectiveRadius) continue;
      this.activeIds.add(p.id);
      this.drawPed(p, system.anim(p), stepDt);
    }

    for (const d of drivers) {
      if (Math.hypot(d.seat.x - viewCenter.x, d.seat.z - viewCenter.z) > effectiveRadius) continue;
      this.activeIds.add(d.ped.id);
      this.drawDriver(d, stepDt);
    }

    // Limpiar instancias de peatones fuera de vista o eliminados.
    for (const [id, vis] of this.visuals) {
      if (!this.activeIds.has(id)) {
        this.modelsRoot.remove(vis.group);
        vis.material?.dispose();
        this.visuals.delete(id);
      }
    }

    this.flush();
  }

  /** Heridas y barras de los jugadores: después de `sync` y con los gatitos ya en su pose del cuadro. */
  drawPlayers(cats: readonly PlayerCat[]): void {
    for (const { model, wounds, hp, maxHp } of cats) {
      const { x, y, z } = model.root.position;
      if (hp > 0 && hp < maxHp) this.drawHpBar({ x, y, z, hp, maxHp }, 1);
      this.drawWounds(wounds, model.wounded, model.body);
    }
    this.flush();
  }

  private flush(): void {
    for (const [k, mesh] of Object.entries(this.parts)) {
      mesh.count = this.counts[k]!;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private drawDriver({ ped, seat, quaternion, pose }: SeatedDriver, dt: number): void {
    const tpl = this.templates.get(ped.species.id);
    if (!tpl) return;
    const vis = this.getOrCreateVisual(ped, tpl, true);
    // Sin la escala de la especie: así las manos llegan justo al volante, como las del gatito.
    vis.group.position.copy(seat);
    vis.group.quaternion.copy(quaternion);
    if (vis.weaponMesh) vis.weaponMesh.visible = false;
    if (!vis.currentClip) {
      vis.actions.get('idle')?.play();
      vis.currentClip = 'idle';
    }
    // La pose se suma sobre la animación: hay que partir siempre de la limpia para que no se acumule.
    for (const [bone, q] of vis.cleanPose) bone.quaternion.copy(q);
    vis.mixer.update(dt);
    for (const [bone, q] of vis.cleanPose) q.copy(bone.quaternion);
    applyDrivingPose(vis.rig!, pose);
    this.drawWounds(ped, vis, tpl.body);
  }

  private drawPed(p: Pedestrian, anim: PedAnim, dt: number): void {
    const t = p.animTime;
    const size = p.species.size;
    const speed = Math.hypot(p.vx, p.vz);
    let bob = 0;
    let lean = 0;
    let armL = 0;
    let armR = 0;
    let armSideL = -0.12;
    let armSideR = 0.12;
    let legL = 0;
    let legR = 0;
    let headTilt = 0;
    let jitter = 0;
    let roll = 0;
    let lift = 0;
    let offX = 0;
    let offZ = 0;
    let scale = 1;
    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;
    let birds = false;

    switch (anim) {
      case 'walk':
      case 'run':
      case 'burning': {
        const run = anim !== 'walk';
        const w = Math.sin(t * (run ? 16 : 10) * Math.max(0.6, speed / 1.2) ** 0.3);
        const amp = run ? 0.9 : 0.55;
        legL = w * amp;
        legR = -w * amp;
        armL = -w * amp * 0.8;
        armR = w * amp * 0.8;
        bob = Math.abs(w) * (run ? 0.06 : 0.035);
        lean = run ? 0.18 : 0.04;
        if (anim === 'burning') {
          armL = armR = 0;
          armSideL = -2.6 + Math.sin(t * 19) * 0.28;
          armSideR = 2.6 + Math.sin(t * 19) * 0.28;
        }
        break;
      }
      case 'sit':
        legL = legR = -1.45;
        armL = armR = -0.3;
        break;
      case 'sunbathe':
        lean = -Math.PI / 2;
        lift = 0.14 + Math.sin(t * 1.8) * 0.01;
        offX = Math.sin(p.facing) * 0.42 * size;
        offZ = Math.cos(p.facing) * 0.42 * size;
        armSideL = -0.38;
        armSideR = 0.38;
        legL = 0.05;
        legR = -0.05;
        break;
      case 'volleyball':
        bob = Math.abs(Math.sin(t * 4.5)) * 0.035;
        armL = armR = -0.55;
        armSideL = -0.25;
        armSideR = 0.25;
        lean = 0.08;
        break;
      case 'volleyball_hit': {
        const u = 1 - Math.max(0, p.volleyHop) / VOLLEY_HOP_TIME;
        bob = Math.sin(u * Math.PI) * 0.38;
        armL = armR = -2.35;
        armSideL = -0.2;
        armSideR = 0.2;
        lean = -0.14;
        break;
      }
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
        lean = -Math.PI / 2;
        lift = 0.2;
        armSideL = -1.3;
        armSideR = 1.3;
        legL = 0.25 + Math.sin(t * 4) * 0.08;
        legR = 0.25 - Math.sin(t * 4) * 0.08;
        birds = true;
        if (p.reaction === 'poof') scale = Math.max(0.05, p.reactTimer / KO.poofTime);
        break;
      case 'wounded_hit':
        lean = -0.35;
        roll = Math.sin(t * 36) * 0.16;
        jitter = Math.sin(t * 50) * 0.03;
        armSideL = -1.6;
        armSideR = 1.6;
        break;
      case 'downed':
        lean = -Math.PI / 2;
        lift = 0.14;
        armSideL = -1.45;
        armSideR = 1.45;
        legL = 0.15;
        legR = -0.1;
        if (p.reactTimer < WOUND.fadeOutTime) scale = Math.max(0.05, p.reactTimer / WOUND.fadeOutTime);
        break;
      case 'airborne':
        lean = t * 11;
        armSideL = -2.3;
        armSideR = 2.3;
        legL = 0.6;
        legR = -0.6;
        break;
      case 'hood':
        lean = -1.25 + Math.sin(t * 14) * 0.12;
        roll = Math.sin(t * 18) * 0.25;
        lift = 0.12;
        armSideL = -2.1 + Math.sin(t * 22) * 0.3;
        armSideR = 2.1 - Math.sin(t * 22) * 0.3;
        legL = 0.55 + Math.sin(t * 20) * 0.3;
        legR = -0.55 - Math.sin(t * 20) * 0.3;
        break;
      case 'squashed':
        lean = -Math.PI / 2;
        lift = 0.03;
        armSideL = -1.7;
        armSideR = 1.7;
        legL = 0.35;
        legR = -0.35;
        scaleX = 1.45;
        scaleY = 1.15;
        scaleZ = 0.07;
        if (p.reactTimer < RUN_OVER.squashedFadeOut) {
          scale = Math.max(0.05, p.reactTimer / RUN_OVER.squashedFadeOut);
        }
        break;
      case 'getup': {
        const k = 1 - Math.max(0, p.reactTimer) / KO.getupTime;
        lean = (-Math.PI / 2) * (1 - k);
        lift = 0.2 * (1 - k);
        armL = armR = -0.8 * (1 - k);
        break;
      }
      default:
        bob = Math.sin(t * 2.5) * 0.012 + 0.012;
    }

    if (p.reaction === 'shove') {
      armL = armR = -1.45;
      armSideL = -0.05;
      armSideR = 0.05;
      lean = 0.15;
    }

    const moving = anim === 'walk' || anim === 'run' || anim === 'burning';
    const hopping = isOneLegged(p) && moving;
    // Cojera visible si el NPC está herido y caminando/huyendo.
    if ((p.wounded || p.burns > 0) && moving && (hopping || anim !== 'burning')) {
      if (hopping) {
        // En una sola pierna: saltitos, con el cuerpo cargado sobre la que le queda.
        bob = Math.abs(Math.sin(t * 7)) * 0.17;
        roll += (p.lost.has('leg_l') ? 1 : -1) * 0.16 + Math.sin(t * 7) * 0.08;
        lean = 0.12 + Math.cos(t * 14) * 0.08;
      } else {
        roll += Math.sin(t * 8) * 0.18 + 0.1;
        lean += 0.18;
        bob *= 0.5;
      }
    }

    const tpl = this.templates.get(p.species.id);
    const useModel = Boolean(tpl);
    // Para el modelo GLB animado, walk/run ya traen su propio rebote en el esqueleto (salvo inclinación por herida).
    const rootBob = useModel && !hopping && moving ? 0 : bob;
    const rootLean = useModel && moving && !p.wounded && p.burns === 0 ? 0 : lean;

    this.q.setFromEuler(this.e.set(rootLean, p.facing, roll, 'YXZ'));
    this.v.set(p.x + jitter + offX, p.y + rootBob + lift * size, p.z + offZ);
    this.s.set(size * scale * scaleX, size * scale * scaleY, size * scale * scaleZ);
    this.tmpRoot.compose(this.v, this.q, this.s);

    if (tpl) {
      const vis = this.getOrCreateVisual(p, tpl);
      vis.group.position.copy(this.v);
      vis.group.quaternion.copy(this.q);
      vis.group.scale.copy(this.s);
      if (vis.weaponMesh) {
        vis.weaponMesh.visible =
          p.weapon !== null &&
          p.hp > 0 &&
          anim !== 'burning' &&
          anim !== 'sunbathe' &&
          anim !== 'volleyball' &&
          anim !== 'volleyball_hit' &&
          p.reaction !== 'downed' &&
          p.reaction !== 'squashed' &&
          p.reaction !== 'shattered' &&
          p.reaction !== 'knocked';
      }
      if (vis.material) {
        if (p.hitFlash > 0.01) {
          vis.material.color.set('#ffffff').lerp(this.color.set('#ef4444'), p.hitFlash * 0.72);
        } else if (p.wounded) {
          const hurt = 1 - p.hp / Math.max(1, p.maxHp);
          vis.material.color.set('#ffffff').lerp(this.color.set('#d97a7a'), 0.18 + hurt * 0.32);
        } else {
          vis.material.color.set('#ffffff');
        }
        // Pelaje chamuscado: queda para siempre.
        if (p.burns > 0) vis.material.color.lerp(this.color.set('#2a1d18'), 0.25 + p.burns * 0.6);
      }

      const desired = mapClip(anim);
      if (vis.currentClip !== desired) {
        const next = vis.actions.get(desired) ?? vis.actions.get('idle');
        if (next) {
          const prev = vis.currentClip ? vis.actions.get(vis.currentClip) : undefined;
          next.reset().setEffectiveWeight(1).play();
          if (prev && prev !== next) prev.crossFadeTo(next, 0.16, false);
          vis.currentClip = desired;
        }
      }
      const active = vis.currentClip ? vis.actions.get(vis.currentClip) : undefined;
      if (active) {
        if (vis.currentClip === 'walk') active.timeScale = THREE.MathUtils.clamp(speed / Math.max(0.5, p.walkSpeed), 0.5, 1.8);
        else if (vis.currentClip === 'run') active.timeScale = THREE.MathUtils.clamp(speed / 3.2, 0.7, 1.6);
        else if (anim === 'sunbathe') active.timeScale = 0.25;
        else active.timeScale = 1;
      }
      // Los brazos en alto se suman sobre la animación: hay que partir siempre de la pose limpia.
      for (const [bone, q] of vis.cleanPose) bone.quaternion.copy(q);
      vis.mixer.update(dt);
      for (const [bone, q] of vis.cleanPose) q.copy(bone.quaternion);
      if (anim === 'burning') raiseArms(vis.group, vis.bones, t);
      this.drawWounds(p, vis, tpl.body);
    } else {
      // Respaldo greybox instanciado mientras cargan los GLB.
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

      // `_l` es la izquierda del personaje: mirando a +Z queda en +X.
      if (!p.lost.has('arm_r')) this.put('arms', -0.24, 0.55, 0, armL, 0, armSideL, 1, 1, 1, true);
      if (!p.lost.has('arm_l')) this.put('arms', 0.24, 0.55, 0, armR, 0, armSideR, 1, 1, 1, true);
      if (!p.lost.has('leg_r')) this.put('legs', -0.1, 0.25, 0, legL, 0, 0, 1, 1, 1, true);
      if (!p.lost.has('leg_l')) this.put('legs', 0.1, 0.25, 0, legR, 0, 0, 1, 1, 1, true);
    }

    if (birds) this.drawBirds(t, size * scale);
    if ((p.wounded || p.burns > 0) && scale > 0.1) {
      const hurt = 1 - p.hp / Math.max(1, p.maxHp);
      const ms = 0.72 + hurt * 0.45;
      // Golpes y atropellos; las balas dejan sus propias marcas.
      const bruised = p.wounded && p.bulletHits === 0;
      if (bruised) this.put('wound_mark', 0.03, 0.44, 0.15, 0, 0, 0.3, ms, ms, ms, false);
      if (bruised && hurt >= 0.5) this.put('wound_mark', -0.05, 0.38, -0.14, 0, 0, -0.4, ms * 0.85, ms * 0.85, ms * 0.85, false);
      if (p.hp > 0 && p.reaction !== 'downed' && p.reaction !== 'squashed') this.drawHpBar(p, size * scale);
    }

    // Sombra en el suelo (no sigue el salto ni el vuelo: se achica un poco).
    const sh = this.parts.shadow!;
    const elevated = p.reaction === 'airborne' || p.reaction === 'hood';
    const height = elevated ? Math.max(0, p.y - p.groundY) : bob;
    const k = (1 / (1 + height * 2)) * scale;
    const groundY = elevated
      ? p.groundY
      : p.activity === 'sit'
        ? p.y - 0.3
        : p.activity === 'sunbathe'
          ? p.y - TOWEL_HEIGHT
          : p.y;
    const flatStretch = p.reaction === 'squashed' ? 1.35 : 1;
    const sunbatheZ = p.activity === 'sunbathe' ? 1.75 : 1;
    this.v.set(p.x, groundY + 0.02, p.z);
    if (p.activity === 'sunbathe') this.q.setFromEuler(this.e.set(0, p.facing, 0));
    else this.q.identity();
    this.s.set(0.62 * size * k * flatStretch, 1, 0.5 * size * k * flatStretch * sunbatheZ);
    this.tmpOut.compose(this.v, this.q, this.s);
    sh.setMatrixAt(this.counts.shadow!++, this.tmpOut);
  }

  /** Quita de la malla lo que perdió y dibuja carne en los cortes y agujeros de bala, siguiendo los huesos. */
  private drawWounds(p: Wounds, vis: Pick<PedVisual, 'group' | 'meshes' | 'bones' | 'marks'>, body: BodyModel): void {
    const geo = body.geometryWithout(p.lost);
    for (const m of vis.meshes) m.geometry = geo;
    vis.marks.length = Math.min(vis.marks.length, p.bulletMarks.length);
    if (p.lost.size + p.bulletMarks.length === 0) return;
    vis.group.updateMatrixWorld(true);
    for (const zone of p.lost) {
      const stump = body.parts.get(zone)!.stump;
      if (stump) this.putOnBone('stump', vis, stump);
    }
    p.bulletMarks.forEach((mark, i) => {
      const spot = (vis.marks[i] ??= body.placeMark(mark.zone, mark.angle, mark.seed, BULLET_MARK_SIZE));
      if (spot && !p.lost.has(mark.zone)) this.putOnBone('bullet_hole', vis, spot);
    });
  }

  private putOnBone(name: string, vis: Pick<PedVisual, 'bones'>, at: { bone: string; local: THREE.Matrix4 }): void {
    const mesh = this.parts[name]!;
    const bone = vis.bones.get(at.bone);
    if (!bone || this.counts[name]! >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(this.counts[name]!++, this.tmpOut.multiplyMatrices(bone.matrixWorld, at.local));
  }

  /** Barra de vida compacta sobre un NPC herido en pie (alineada con la cámara isométrica). */
  private drawHpBar(p: Pick<Pedestrian, 'x' | 'y' | 'z' | 'hp' | 'maxHp'>, size: number): void {
    const ratio = Math.max(0.05, Math.min(1, p.hp / Math.max(1, p.maxHp)));
    const y = p.y + 1.18 * size;
    this.q.setFromEuler(this.e.set(0, Math.PI / 4, 0));
    this.v.set(p.x, y, p.z);
    this.s.setScalar(1);
    this.tmpOut.compose(this.v, this.q, this.s);
    this.parts.hp_bg!.setMatrixAt(this.counts.hp_bg!++, this.tmpOut);

    const shift = -(1 - ratio) * 0.21;
    const dx = Math.cos(Math.PI / 4) * shift;
    const dz = -Math.sin(Math.PI / 4) * shift;
    this.v.set(p.x + dx, y, p.z + dz);
    this.s.set(ratio, 1, 1);
    this.tmpOut.compose(this.v, this.q, this.s);
    this.parts.hp_fill!.setMatrixAt(this.counts.hp_fill!++, this.tmpOut);
  }

  /** Pajaritos girando en ronda sobre la cabeza (en el plano horizontal, aunque esté acostado). */
  private drawBirds(t: number, size: number): void {
    const mesh = this.parts.birds!;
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

/** Orificio oscuro con borde de carne desgarrada y sangre que chorrea. */
function bulletHoleTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const ragged = (r: number, rough: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const k = r * (1 + rough * Math.sin(i * 2.4) * Math.cos(i * 1.3));
      ctx.lineTo(32 + Math.cos(a) * k, 28 + Math.sin(a) * k);
    }
    ctx.fill();
  };
  ctx.fillStyle = '#8f1016';
  for (const [x, w, h] of [[25, 5, 24], [33, 6, 34], [41, 4, 19]] as const) ctx.fillRect(x - w / 2, 28, w, h);
  ragged(20, 0.4, '#a3141a');
  ragged(13, 0.25, '#5c090d');
  ragged(8.5, 0.15, '#160304');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
