import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { BodyZone } from '../data/combat';
import type { VehicleKind } from '../data/vehicles';
import { BASIC_WEAPON, type WeaponId } from '../data/weapons';
import type { AnimState } from '../systems/locomotion';
import { BodyModel, type BodyPiece } from './body-parts';
import { toonGradient } from './materials';

/** Contorno marrón del gato (casco invertido), como en la hoja de referencia. */
const OUTLINE_COLOR = '#502817';
/** Grosor del contorno en metros del modelo (antes de normalizar el alto). */
const OUTLINE_WIDTH = 0.011;

/** Modelos cortados en partes, por archivo: todos los que usan el mismo comparten las mallas. */
const bodies = new Map<string, BodyModel>();

interface ArmRig {
  upper: THREE.Object3D;
  forearm: THREE.Object3D;
  hand: THREE.Object3D;
  upperLen: number;
  forearmLen: number;
}

interface LegRig {
  thigh: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
}

export interface DrivingPoseInput {
  readonly kind: VehicleKind;
  /** Giro normalizado en [-1, 1]: +1 izquierda (+yaw), -1 derecha (-yaw). */
  readonly steerNorm: number;
  /** Ángulo real de dirección en radianes (+ izquierda, - derecha). */
  readonly steerAngle: number;
}

export interface DrivingPoseTargets {
  readonly leftHand: { x: number; y: number; z: number };
  readonly rightHand: { x: number; y: number; z: number };
  readonly leftAim: { x: number; y: number; z: number };
  readonly rightAim: { x: number; y: number; z: number };
  readonly spineYaw: number;
  readonly spineRoll: number;
  readonly headYaw: number;
}

interface DrivingPoseConfig {
  readonly mode: 'wheel' | 'handlebars';
  /** Descenso del modelo (m) para que la cadera apoye sobre la superficie del asiento. */
  readonly seatDropY: number;
  readonly hipsPitch: number;
  readonly thighPitch: number;
  readonly legSpread: number;
  readonly shinPitch: number;
  readonly footPitch: number;
  readonly spinePitch: number;
  readonly spineYawMax: number;
  readonly spineRollMax: number;
  readonly headYawMax: number;
  readonly rightElbowPole: readonly [number, number, number];
  readonly leftElbowPole: readonly [number, number, number];
  /** Volante (mode === 'wheel'): centro en espacio local de `cat.root`, radio, inclinación y giro máx. */
  readonly wheelCenter?: readonly [number, number, number];
  readonly wheelRadius?: number;
  readonly wheelTiltRad?: number;
  readonly wheelBaseAngle?: number;
  readonly wheelMaxTurnRad?: number;
  /** Manubrio (mode === 'handlebars'): pivote Z y posición del puño izquierdo relativo al pivote. */
  readonly pivotZ?: number;
  readonly gripFromPivot?: readonly [number, number, number];
}

const DRIVING_POSES: Record<'car_convertible' | 'scooter' | 'moto_sport' | 'moto_cruiser', DrivingPoseConfig> = {
  car_convertible: {
    mode: 'wheel',
    seatDropY: 0.16,
    hipsPitch: -0.06,
    thighPitch: 1.38,
    legSpread: 0.12,
    shinPitch: 1.25,
    footPitch: 0.18,
    spinePitch: 0.16,
    spineYawMax: 0.18,
    spineRollMax: 0.12,
    headYawMax: 0.22,
    rightElbowPole: [-0.34, 0.14, 0.02],
    leftElbowPole: [0.34, 0.14, 0.02],
    // Volante en car_convertible (build_cars.py): (-0.28, 0.815, +0.125), r=0.14, relativo al asiento (-0.28, 0.66, -0.15).
    // Z ligeramente acercado (-0.03 m) para que las patitas (no solo las muñecas) apoyen sobre el aro.
    wheelCenter: [0, 0.16, 0.245],
    wheelRadius: 0.14,
    wheelTiltRad: 0.54,
    wheelBaseAngle: 1.12,
    wheelMaxTurnRad: 1.15,
  },
  scooter: {
    mode: 'handlebars',
    seatDropY: 0.14,
    hipsPitch: -0.04,
    thighPitch: 1.18,
    legSpread: 0.32,
    shinPitch: 1.05,
    footPitch: 0.16,
    spinePitch: 0.22,
    spineYawMax: 0.16,
    spineRollMax: 0.14,
    headYawMax: 0.20,
    rightElbowPole: [-0.34, 0.16, 0.04],
    leftElbowPole: [0.34, 0.16, 0.04],
    pivotZ: 0.74,
    gripFromPivot: [0.27, 0.23, -0.27],
  },
  moto_sport: {
    mode: 'handlebars',
    seatDropY: 0.15,
    hipsPitch: 0.04,
    thighPitch: 1.08,
    legSpread: 0.40,
    shinPitch: 1.18,
    footPitch: 0.20,
    spinePitch: 0.34,
    spineYawMax: 0.14,
    spineRollMax: 0.18,
    headYawMax: 0.18,
    rightElbowPole: [-0.36, 0.14, 0.06],
    leftElbowPole: [0.36, 0.14, 0.06],
    pivotZ: 0.78,
    gripFromPivot: [0.25, 0.12, -0.27],
  },
  moto_cruiser: {
    mode: 'handlebars',
    seatDropY: 0.14,
    hipsPitch: -0.10,
    thighPitch: 1.12,
    legSpread: 0.42,
    shinPitch: 0.92,
    footPitch: 0.14,
    spinePitch: 0.06,
    spineYawMax: 0.16,
    spineRollMax: 0.14,
    headYawMax: 0.20,
    rightElbowPole: [-0.36, 0.22, 0.04],
    leftElbowPole: [0.36, 0.22, 0.04],
    pivotZ: 0.88,
    gripFromPivot: [0.34, 0.42, -0.44],
  },
};

function getDrivingPoseConfig(kind: VehicleKind): DrivingPoseConfig {
  if (kind === 'scooter' || kind === 'moto_sport' || kind === 'moto_cruiser') {
    return DRIVING_POSES[kind];
  }
  if (kind === 'moto_military') return DRIVING_POSES.moto_cruiser;
  if (kind === 'quad') return DRIVING_POSES.scooter;
  return DRIVING_POSES.car_convertible;
}

/**
 * Calcula los objetivos locales (en el espacio de `cat.root`, con +Z frente y +X izquierda)
 * de ambas manitos, orientación de patas e inclinación del torso/cabeza al conducir.
 * Pura y testeable sin WebGL.
 */
export function computeDrivingPoseTargets(
  kind: VehicleKind,
  steerNorm: number,
  steerAngle: number,
): DrivingPoseTargets {
  const pose = getDrivingPoseConfig(kind);
  const s = THREE.MathUtils.clamp(steerNorm, -1, 1);

  if (pose.mode === 'wheel') {
    const [cx, cy, cz] = pose.wheelCenter!;
    const r = pose.wheelRadius!;
    const tilt = pose.wheelTiltRad!;
    const baseA = pose.wheelBaseAngle!;
    const delta = s * pose.wheelMaxTurnRad!;
    const cosTilt = Math.cos(tilt);
    const sinTilt = Math.sin(tilt);

    const pointOnWheel = (angle: number) => ({
      x: cx + r * Math.sin(angle),
      y: cy + r * Math.cos(angle) * cosTilt,
      z: cz + r * Math.cos(angle) * sinTilt,
    });

    const leftHand = pointOnWheel(baseA + delta);
    const rightHand = pointOnWheel(-baseA + delta);
    return {
      leftHand,
      rightHand,
      leftAim: { x: leftHand.x * 0.7, y: leftHand.y, z: leftHand.z + 0.14 },
      rightAim: { x: rightHand.x * 0.7, y: rightHand.y, z: rightHand.z + 0.14 },
      spineYaw: s * pose.spineYawMax,
      spineRoll: -s * pose.spineRollMax,
      headYaw: s * pose.headYawMax,
    };
  }

  // Motocicletas: los puños giran alrededor del eje Y del pivote de dirección (`steerAngle`).
  const pivotZ = pose.pivotZ!;
  const [gx, gy, gz] = pose.gripFromPivot!;
  const cos = Math.cos(steerAngle);
  const sin = Math.sin(steerAngle);

  const rotateGrip = (sideSign: 1 | -1) => {
    const lx = sideSign * gx;
    return {
      x: lx * cos + gz * sin,
      y: gy,
      z: pivotZ + (-lx * sin + gz * cos),
    };
  };

  const leftHand = rotateGrip(1);
  const rightHand = rotateGrip(-1);
  return {
    leftHand,
    rightHand,
    leftAim: { x: leftHand.x, y: leftHand.y - 0.04, z: leftHand.z + 0.16 },
    rightAim: { x: rightHand.x, y: rightHand.y - 0.04, z: rightHand.z + 0.16 },
    spineYaw: s * pose.spineYawMax,
    spineRoll: -s * pose.spineRollMax,
    headYaw: s * pose.headYawMax,
  };
}

interface WeaponPoseConfig {
  /** Posición base del arma en el espacio local de `cat.root` (con el gato mirando a +Z). */
  weaponPos: THREE.Vector3;
  /** Rotación base del arma (Euler XYZ en radianes). */
  weaponRot: THREE.Euler;
  /** Objetivo de la muñeca derecha en el espacio local del arma. */
  rightGripLocal: THREE.Vector3;
  /** Objetivo de la muñeca izquierda en el espacio local del arma (`null` = brazo libre). */
  leftGripLocal: THREE.Vector3 | null;
  /** Dirección hacia la que apuntan las patas (en el espacio local del arma). */
  handAimLocal: THREE.Vector3;
  /** Pole vector del codo derecho en el espacio local de `cat.root`. */
  rightElbowPole: THREE.Vector3;
  /** Pole vector del codo izquierdo en el espacio local de `cat.root`. */
  leftElbowPole: THREE.Vector3;
  /** Giro del torso alrededor de Y (rad, negativo adelanta el hombro izquierdo). */
  spineYaw: number;
  /** Barrido horizontal del tajo, de lado a lado (rad). */
  swing?: number;
  /** Retroceso visual del arma hacia -Z (m). */
  recoilBack: number;
  /** Elevación del cañón durante el retroceso (rad, negativo levanta la punta). */
  recoilPitch: number;
  /** Inclinación del torso hacia atrás durante el retroceso (rad, negativo inclina atrás). */
  spineRecoilPitch: number;
  /** Inclinación de la cadera hacia atrás durante el retroceso (rad, negativo inclina atrás). */
  hipsRecoilPitch: number;
}

const WEAPON_POSES: Record<WeaponId, WeaponPoseConfig> = {
  pistol: {
    weaponPos: new THREE.Vector3(-0.03, 0.5, 0.27),
    weaponRot: new THREE.Euler(0, 0, 0),
    rightGripLocal: new THREE.Vector3(-0.012, -0.03, -0.035),
    leftGripLocal: new THREE.Vector3(0.028, -0.04, -0.02),
    handAimLocal: new THREE.Vector3(0, -0.01, 0.2),
    rightElbowPole: new THREE.Vector3(-0.34, 0.32, -0.02),
    leftElbowPole: new THREE.Vector3(0.34, 0.32, -0.02),
    spineYaw: -0.08,
    recoilBack: 0.045,
    recoilPitch: -0.32,
    spineRecoilPitch: -0.08,
    hipsRecoilPitch: -0.02,
  },
  molotov: {
    // En alto junto a la cabeza, lista para lanzar; al lanzar, el brazo va hacia adelante.
    weaponPos: new THREE.Vector3(-0.3, 0.6, 0.12),
    weaponRot: new THREE.Euler(-0.15, 0, 0.12),
    rightGripLocal: new THREE.Vector3(0, -0.03, -0.03),
    leftGripLocal: null,
    handAimLocal: new THREE.Vector3(0, 0.2, 0.05),
    rightElbowPole: new THREE.Vector3(-0.5, 0.3, -0.05),
    leftElbowPole: new THREE.Vector3(0.34, 0.32, 0),
    spineYaw: -0.2,
    recoilBack: -0.2,
    recoilPitch: 0.6,
    spineRecoilPitch: 0.25,
    hipsRecoilPitch: 0.05,
  },
  katana: {
    // A dos manos al frente, con la punta en alto; el tajo barre de lado a lado.
    weaponPos: new THREE.Vector3(-0.1, 0.38, 0.24),
    weaponRot: new THREE.Euler(-1.05, -0.75, 0, 'YXZ'),
    rightGripLocal: new THREE.Vector3(-0.01, 0, 0.05),
    leftGripLocal: new THREE.Vector3(0.01, 0, -0.06),
    handAimLocal: new THREE.Vector3(0, 0, 0.3),
    rightElbowPole: new THREE.Vector3(-0.36, 0.28, 0),
    leftElbowPole: new THREE.Vector3(0.36, 0.28, 0),
    spineYaw: -0.12,
    swing: 1.7,
    recoilBack: -0.05,
    recoilPitch: 1,
    spineRecoilPitch: 0.2,
    hipsRecoilPitch: 0.05,
  },
  ak47: {
    weaponPos: new THREE.Vector3(-0.045, 0.42, 0.145),
    weaponRot: new THREE.Euler(0, 0.04, 0),
    // En el espacio local del AK-47 (antes de su escala 1.4/1.32/1.18):
    // empuñadura trasera y guardamanos delantero.
    rightGripLocal: new THREE.Vector3(-0.01, -0.032, -0.02),
    leftGripLocal: new THREE.Vector3(0.025, 0.01, 0.085),
    handAimLocal: new THREE.Vector3(0, 0.02, 0.35),
    rightElbowPole: new THREE.Vector3(-0.34, 0.32, -0.08),
    leftElbowPole: new THREE.Vector3(0.32, 0.34, 0.04),
    spineYaw: -0.26,
    recoilBack: 0.055,
    recoilPitch: -0.11,
    spineRecoilPitch: -0.15,
    hipsRecoilPitch: -0.05,
  },
  bazooka: {
    // Apoyada por sobre el hombro derecho, despejando la cabeza del gatito.
    weaponPos: new THREE.Vector3(-0.185, 0.535, 0.095),
    weaponRot: new THREE.Euler(-0.03, 0.02, 0),
    // En el espacio local de la bazuca (antes de su escala 1.3/1.25/1.12):
    // ambas empuñaduras bajo el tubo, sostenidas con las dos manos sobre el hombro.
    rightGripLocal: new THREE.Vector3(0.01, -0.025, -0.055),
    leftGripLocal: new THREE.Vector3(0.055, -0.025, 0.055),
    handAimLocal: new THREE.Vector3(0, 0.06, 0.25),
    rightElbowPole: new THREE.Vector3(-0.42, 0.36, -0.06),
    leftElbowPole: new THREE.Vector3(0.24, 0.40, 0.14),
    spineYaw: -0.36,
    recoilBack: 0.16,
    recoilPitch: -0.30,
    spineRecoilPitch: -0.54,
    hipsRecoilPitch: -0.24,
  },
};

// Vectores y cuaterniones reutilizables para el IK (evita basura por fotograma).
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vWrist = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vAim = new THREE.Vector3();
const _qParent = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qRoot = new THREE.Quaternion();
const _qAxis = new THREE.Quaternion();
const _qSavedUpper = new THREE.Quaternion();
const _qSavedFore = new THREE.Quaternion();
const _qSavedHand = new THREE.Quaternion();
const _vAxis = new THREE.Vector3();
const _eTmp = new THREE.Euler();

/**
 * Gato protagonista bípedo (de pie) modelado en Blender (art/blender/characters/cat_biped/ →
 * public/models/characters/cat.glb): malla redondeada low-poly con textura de colores planos, esqueleto bípedo y clips
 * idle/walk/run/jump/fall/land. Se dibuja con sombreado toon y un contorno de casco invertido.
 * El origen está en el suelo; mira hacia +Z.
 */
export class CatModel {
  readonly root = new THREE.Group();
  readonly modelScene: THREE.Group;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimState, THREE.AnimationAction>();
  private current: AnimState | null = null;

  /** Medidas del modelo ya escalado (m): ancho (x), alto (y) y largo (z). */
  readonly size = new THREE.Vector3();
  /** Lo que lleva en las manos (arma de fuego). */
  private held: THREE.Object3D | null = null;
  /** Identificador del arma sostenida, para elegir pose a dos manos (rifle vs. bazuca al hombro). */
  private heldId: WeaponId | null = null;
  /** Peso de mezcla (0..1) de la pose de disparo a dos manos. */
  private aimBlend = 0;
  /** Intensidad visual del retroceso actual (0..1). */
  private recoilKick = 0;
  /** Estado de conducción actual (`null` si camina a pie). */
  private driving: DrivingPoseInput | null = null;
  /** Posición de reposo de la columna en el espacio de `root`, para seguir el vaivén al caminar. */
  private readonly restSpinePos = new THREE.Vector3();

  readonly hipsBone: THREE.Object3D | null;
  readonly spineBone: THREE.Object3D | null;
  readonly headBone: THREE.Object3D | null;
  readonly rightArm: ArmRig | null;
  readonly leftArm: ArmRig | null;
  readonly rightLeg: LegRig | null;
  readonly leftLeg: LegRig | null;
  /**
   * Cuaterniones base de los huesos que modificamos proceduralmente (pose de arma / retroceso).
   * Se restauran antes de `mixer.update(dt)` para que los clips que no animan algún hueso
   * (como `hips` o `head`) no acumulen rotaciones entre fotogramas.
   */
  private readonly overlayBones: { bone: THREE.Object3D; baseQ: THREE.Quaternion }[] = [];

  /** Copia en reposo y sin escalar, de la que se cortan las partes. */
  private readonly rest: THREE.Object3D;
  private readonly normScale: number;
  private readonly materials: { skin: THREE.Material; outline: THREE.Material };
  /** Lo que `PedestrianRenderer` necesita para dibujarle las heridas. */
  readonly wounded: { group: THREE.Group; meshes: THREE.SkinnedMesh[]; bones: Map<string, THREE.Object3D>; marks: ReturnType<BodyModel['placeMark']>[] };

  private constructor(
    gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] },
    height: number,
    private readonly url: string,
  ) {
    this.modelScene = gltf.scene;
    this.rest = SkeletonUtils.clone(gltf.scene);
    this.root.add(gltf.scene);
    // Normalizar al alto pedido (el modelo ya viene en metros; esto absorbe pequeñas diferencias).
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const raw = box.getSize(new THREE.Vector3());
    const k = height / Math.max(raw.y, 1e-6);
    this.normScale = k;
    gltf.scene.scale.setScalar(k);
    this.size.copy(raw).multiplyScalar(k);

    let material: THREE.MeshToonMaterial | null = null;
    const outline = outlineMaterial(OUTLINE_WIDTH);
    const skinned: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const old = o.material as THREE.MeshStandardMaterial;
      if (!material) {
        const map = old.map;
        if (map) map.colorSpace = THREE.SRGBColorSpace; // colores planos: filtrado suave normal
        material = new THREE.MeshToonMaterial({ map, gradientMap: toonGradient() });
      }
      o.material = material;
      if ((old as THREE.Material) !== material) old.dispose();
      o.castShadow = false; // usa sombra blob
      if (o instanceof THREE.SkinnedMesh) skinned.push(o);
    });
    const meshes = [...skinned];
    // Contorno: copia de la malla con las caras invertidas, inflada a lo largo de la normal.
    for (const mesh of skinned) {
      const hull = new THREE.SkinnedMesh(mesh.geometry, outline);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.frustumCulled = false;
      hull.name = `${mesh.name}_outline`;
      mesh.parent?.add(hull);
      meshes.push(hull);
    }
    const bones = new Map<string, THREE.Object3D>();
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.Bone) bones.set(o.name, o);
    });
    this.materials = { skin: material!, outline };
    this.wounded = { group: this.root, meshes, bones, marks: [] };

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) {
      const name = clip.name as AnimState;
      const action = this.mixer.clipAction(clip);
      if (name === 'jump' || name === 'land') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(name, action);
    }
    this.play('idle', 0);

    this.hipsBone = gltf.scene.getObjectByName('hips') ?? null;
    this.spineBone = gltf.scene.getObjectByName('spine') ?? null;
    this.headBone = gltf.scene.getObjectByName('head') ?? null;

    this.root.updateMatrixWorld(true);
    if (this.spineBone) {
      this.root.worldToLocal(this.spineBone.getWorldPosition(this.restSpinePos));
    } else {
      this.restSpinePos.set(0, height * 0.34, 0);
    }
    this.rightArm = buildArmRig(gltf.scene, 'r');
    this.leftArm = buildArmRig(gltf.scene, 'l');
    this.rightLeg = buildLegRig(gltf.scene, 'r');
    this.leftLeg = buildLegRig(gltf.scene, 'l');

    const tracked: (THREE.Object3D | null | undefined)[] = [
      this.hipsBone,
      this.spineBone,
      this.headBone,
      this.rightArm?.upper,
      this.rightArm?.forearm,
      this.rightArm?.hand,
      this.leftArm?.upper,
      this.leftArm?.forearm,
      this.leftArm?.hand,
      this.rightLeg?.thigh,
      this.rightLeg?.shin,
      this.rightLeg?.foot,
      this.leftLeg?.thigh,
      this.leftLeg?.shin,
      this.leftLeg?.foot,
    ];
    for (const bone of tracked) {
      if (bone) this.overlayBones.push({ bone, baseQ: bone.quaternion.clone() });
    }
  }

  /**
   * Pone un arma en las manos del gatito (a dos manos para el AK-47 o sobre el hombro derecho
   * para la bazuca); `null` la guarda y libera los brazos.
   */
  hold(item: THREE.Object3D | null, weaponId: WeaponId | null = null): void {
    if (this.held === item && this.heldId === weaponId) return;
    if (this.held) this.root.remove(this.held);
    this.held = item;
    this.heldId = item ? weaponId : null;
    if (!item) return;
    const pose = WEAPON_POSES[this.heldId ?? BASIC_WEAPON];
    item.position.copy(pose.weaponPos);
    item.rotation.copy(pose.weaponRot);
    this.root.add(item);
  }

  /** Intensidad visual del retroceso al disparar (0 = reposo, 1 = pico del disparo). */
  setRecoil(intensity: number): void {
    this.recoilKick = THREE.MathUtils.clamp(intensity, 0, 1);
  }

  /** Activa la pose sentada de conducción con manitos al volante/manubrio (`null` = a pie). */
  setDriving(state: DrivingPoseInput | null): void {
    this.driving = state;
  }

  static async load(url: string, height: number): Promise<CatModel> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new CatModel(gltf, height, url);
  }

  /** Se corta recién con la primera herida. */
  get body(): BodyModel {
    let b = bodies.get(this.url);
    if (!b) bodies.set(this.url, (b = new BodyModel(this.rest, this.normScale)));
    return b;
  }

  /** Partes sueltas en el lugar del gatito, para que salgan volando. */
  pieces(zones: readonly BodyZone[]): BodyPiece[] {
    this.root.updateMatrix();
    return zones.map((z) => this.body.piece(z, this.materials.skin, this.materials.outline, this.root.matrix));
  }

  /** Clips disponibles (para pruebas). */
  get clipNames(): string[] {
    return [...this.actions.keys()];
  }

  get currentClip(): AnimState | null {
    return this.current;
  }

  /** Cambia de clip con fundido según el estado de locomoción y aplica la pose del arma. */
  animate(state: AnimState, speed: number, dt: number, walkSpeed: number, runSpeed: number): void {
    if (state !== this.current) this.play(state, state === 'land' || state === 'jump' ? 0.08 : 0.18);
    const action = this.current ? this.actions.get(this.current) : undefined;
    if (action) {
      if (this.current === 'walk') action.timeScale = THREE.MathUtils.clamp(speed / walkSpeed, 0.5, 1.6);
      else if (this.current === 'run') action.timeScale = THREE.MathUtils.clamp(speed / runSpeed, 0.7, 1.4);
      else action.timeScale = 1;
    }
    // Restaurar huesos antes de evaluar el mixer para evitar que huesos sin pista en el clip
    // acumulen la rotación procedural del fotograma anterior.
    for (const entry of this.overlayBones) entry.bone.quaternion.copy(entry.baseQ);

    this.mixer.update(dt);

    // Guardar el resultado limpio de la animación antes de aplicar poses procedurales.
    for (const entry of this.overlayBones) entry.baseQ.copy(entry.bone.quaternion);

    if (this.driving) {
      this.aimBlend = 0;
      applyDrivingPose(this, this.driving);
      return;
    }

    this.modelScene.position.y = 0;

    const targetBlend = this.held && this.heldId ? 1 : 0;
    const blendStep = Math.min(1, dt * 14);
    this.aimBlend += (targetBlend - this.aimBlend) * blendStep;

    if (this.held && this.heldId && this.aimBlend > 0.01) {
      this.applyWeaponPose(this.heldId, this.aimBlend, this.recoilKick);
    }
  }

  private applyWeaponPose(weaponId: WeaponId, blend: number, recoil: number): void {
    const pose = WEAPON_POSES[weaponId];
    const kick = recoil * recoil; // curva enérgica al disparo

    // 1) Orientar cadera, torso y cabeza para postura de tiro y retroceso hacia atrás.
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(_qRoot);

    if (this.hipsBone && kick > 1e-4) {
      applyRootAxisRotation(this.hipsBone, _qRoot, 1, 0, 0, pose.hipsRecoilPitch * kick * blend);
    }
    if (this.spineBone) {
      applyRootAxisRotation(this.spineBone, _qRoot, 0, 1, 0, pose.spineYaw * blend);
      if (kick > 1e-4) {
        applyRootAxisRotation(this.spineBone, _qRoot, 1, 0, 0, pose.spineRecoilPitch * kick * blend);
      }
    }
    if (this.headBone) {
      // Contrarrotar la cabeza para que el gatito siga mirando al objetivo.
      applyRootAxisRotation(this.headBone, _qRoot, 0, 1, 0, -pose.spineYaw * 0.85 * blend);
      if (kick > 1e-4) {
        applyRootAxisRotation(this.headBone, _qRoot, 1, 0, 0, -pose.spineRecoilPitch * 0.35 * kick * blend);
      }
    }

    // 2) Colocar el arma siguiendo el vaivén del torso + patada de retroceso.
    this.root.updateMatrixWorld(true);
    const bobX = this.spineBone
      ? this.root.worldToLocal(this.spineBone.getWorldPosition(_vA)).x - this.restSpinePos.x
      : 0;
    const bobY = this.spineBone ? _vA.y - this.restSpinePos.y : 0;
    const bobZ = this.spineBone ? _vA.z - this.restSpinePos.z : 0;

    const item = this.held!;
    item.position.set(
      pose.weaponPos.x + bobX,
      pose.weaponPos.y + bobY + Math.abs(pose.recoilPitch) * kick * 0.14,
      pose.weaponPos.z + bobZ - pose.recoilBack * kick,
    );
    _eTmp.order = pose.weaponRot.order;
    _eTmp.set(
      pose.weaponRot.x + pose.recoilPitch * kick,
      // Va a un lado, cruza al otro y vuelve (el retroceso baja de 1 a 0 durante el tajo).
      pose.weaponRot.y - (pose.swing ?? 0) * Math.sin(recoil * Math.PI * 2),
      pose.weaponRot.z,
    );
    item.rotation.copy(_eTmp);
    item.updateMatrixWorld(true);

    // 3) Resolver IK de 2 huesos para ambas manos sobre los agarres del arma.
    if (this.rightArm) {
      _vTarget.copy(pose.rightGripLocal).applyMatrix4(item.matrixWorld);
      _vAim.copy(pose.handAimLocal).applyMatrix4(item.matrixWorld);
      _vPole.copy(pose.rightElbowPole).applyMatrix4(this.root.matrixWorld);
      solveTwoBoneArmIK(this.rightArm, _vTarget, _vPole, _vAim, blend);
    }
    if (this.leftArm && pose.leftGripLocal) {
      _vTarget.copy(pose.leftGripLocal).applyMatrix4(item.matrixWorld);
      _vAim.copy(pose.handAimLocal).applyMatrix4(item.matrixWorld);
      _vPole.copy(pose.leftElbowPole).applyMatrix4(this.root.matrixWorld);
      solveTwoBoneArmIK(this.leftArm, _vTarget, _vPole, _vAim, blend);
    }
  }

  private play(state: AnimState, fade: number): void {
    const next = this.actions.get(state);
    if (!next) return;
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
    this.current = state;
  }
}

/** Huesos que mueve la pose de manejo; los comparten el gatito y todas las especies de NPC. */
export interface DriverRig {
  readonly root: THREE.Object3D;
  readonly modelScene: THREE.Object3D;
  readonly hipsBone: THREE.Object3D | null;
  readonly spineBone: THREE.Object3D | null;
  readonly headBone: THREE.Object3D | null;
  readonly rightArm: ArmRig | null;
  readonly leftArm: ArmRig | null;
  readonly rightLeg: LegRig | null;
  readonly leftLeg: LegRig | null;
}

/** Arma el esqueleto de manejo de un modelo en reposo (`modelScene` dentro de `root`, sin escalar `root`). */
export function buildDriverRig(root: THREE.Object3D, modelScene: THREE.Object3D): DriverRig {
  root.updateMatrixWorld(true);
  return {
    root,
    modelScene,
    hipsBone: modelScene.getObjectByName('hips') ?? null,
    spineBone: modelScene.getObjectByName('spine') ?? null,
    headBone: modelScene.getObjectByName('head') ?? null,
    rightArm: buildArmRig(modelScene, 'r'),
    leftArm: buildArmRig(modelScene, 'l'),
    rightLeg: buildLegRig(modelScene, 'r'),
    leftLeg: buildLegRig(modelScene, 'l'),
  };
}

/** Sienta al personaje con las manitos en el volante o manubrio. */
export function applyDrivingPose(rig: DriverRig, state: DrivingPoseInput): void {
  const pose = getDrivingPoseConfig(state.kind);
  const targets = computeDrivingPoseTargets(state.kind, state.steerNorm, state.steerAngle);

  // 1) Bajar el modelo para apoyar la cadera sobre la superficie del asiento.
  rig.modelScene.position.y = -pose.seatDropY;
  rig.root.updateMatrixWorld(true);
  rig.root.getWorldQuaternion(_qRoot);

  // 2) Sentar las piernas: muslos hacia adelante, rodillas dobladas hacia abajo y leve apertura en motos.
  if (rig.hipsBone && Math.abs(pose.hipsPitch) > 1e-4) {
    applyRootAxisRotation(rig.hipsBone, _qRoot, 1, 0, 0, pose.hipsPitch);
  }
  const poseLeg = (leg: LegRig | null, sideSign: 1 | -1): void => {
    if (!leg) return;
    applyRootAxisRotation(leg.thigh, _qRoot, 1, 0, 0, -pose.thighPitch);
    if (pose.legSpread > 1e-4) {
      applyRootAxisRotation(leg.thigh, _qRoot, 0, 1, 0, sideSign * pose.legSpread);
    }
    applyRootAxisRotation(leg.shin, _qRoot, 1, 0, 0, pose.shinPitch);
    applyRootAxisRotation(leg.foot, _qRoot, 1, 0, 0, pose.footPitch);
  };
  poseLeg(rig.leftLeg, 1);
  poseLeg(rig.rightLeg, -1);

  // 3) Inclinar torso y cabeza acompañando el giro del volante/manubrio.
  if (rig.spineBone) {
    applyRootAxisRotation(rig.spineBone, _qRoot, 1, 0, 0, pose.spinePitch);
    applyRootAxisRotation(rig.spineBone, _qRoot, 0, 1, 0, targets.spineYaw);
    applyRootAxisRotation(rig.spineBone, _qRoot, 0, 0, 1, targets.spineRoll);
  }
  if (rig.headBone) {
    applyRootAxisRotation(rig.headBone, _qRoot, 1, 0, 0, -pose.spinePitch * 0.65);
    applyRootAxisRotation(rig.headBone, _qRoot, 0, 1, 0, targets.headYaw);
  }

  // 4) Resolver IK de 2 huesos para apoyar ambas manitos sobre el volante o los puños.
  rig.root.updateMatrixWorld(true);
  if (rig.rightArm) {
    _vTarget.set(targets.rightHand.x, targets.rightHand.y, targets.rightHand.z).applyMatrix4(rig.root.matrixWorld);
    _vAim.set(targets.rightAim.x, targets.rightAim.y, targets.rightAim.z).applyMatrix4(rig.root.matrixWorld);
    _vPole.set(pose.rightElbowPole[0], pose.rightElbowPole[1], pose.rightElbowPole[2]).applyMatrix4(rig.root.matrixWorld);
    solveTwoBoneArmIK(rig.rightArm, _vTarget, _vPole, _vAim, 1);
  }
  if (rig.leftArm) {
    _vTarget.set(targets.leftHand.x, targets.leftHand.y, targets.leftHand.z).applyMatrix4(rig.root.matrixWorld);
    _vAim.set(targets.leftAim.x, targets.leftAim.y, targets.leftAim.z).applyMatrix4(rig.root.matrixWorld);
    _vPole.set(pose.leftElbowPole[0], pose.leftElbowPole[1], pose.leftElbowPole[2]).applyMatrix4(rig.root.matrixWorld);
    solveTwoBoneArmIK(rig.leftArm, _vTarget, _vPole, _vAim, 1);
  }
}

/** Levanta y agita ambos brazos por encima de la cabeza (pánico), sobre la animación ya evaluada. */
export function raiseArms(root: THREE.Object3D, bones: ReadonlyMap<string, THREE.Object3D>, time: number): void {
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(_qRoot);
  for (const [side, x] of [['l', 1], ['r', -1]] as const) {
    const chain = [`upper_arm_${side}`, `forearm_${side}`, `hand_${side}`].map((n) => bones.get(n));
    for (let i = 0; i < 2; i++) {
      const bone = chain[i];
      const next = chain[i + 1];
      if (!bone || !next) continue;
      _vC.subVectors(next.getWorldPosition(_vB), bone.getWorldPosition(_vA)).normalize();
      const wave = Math.sin(time * 19 + x * 1.3 + i) * 0.28;
      _vD.set(x * (1.25 - i * 0.75) + wave, 1, 0.3).applyQuaternion(_qRoot).normalize();
      rotateBoneWorldDelta(bone, _vC, _vD);
      bone.updateMatrixWorld(true);
    }
  }
}

function buildArmRig(scene: THREE.Object3D, side: 'l' | 'r'): ArmRig | null {
  const upper = scene.getObjectByName(`upper_arm_${side}`);
  const forearm = scene.getObjectByName(`forearm_${side}`);
  const hand = scene.getObjectByName(`hand_${side}`);
  if (!upper || !forearm || !hand) return null;
  const p0 = upper.getWorldPosition(new THREE.Vector3());
  const p1 = forearm.getWorldPosition(new THREE.Vector3());
  const p2 = hand.getWorldPosition(new THREE.Vector3());
  return {
    upper,
    forearm,
    hand,
    upperLen: Math.max(p0.distanceTo(p1), 1e-4),
    forearmLen: Math.max(p1.distanceTo(p2), 1e-4),
  };
}

function buildLegRig(scene: THREE.Object3D, side: 'l' | 'r'): LegRig | null {
  const thigh = scene.getObjectByName(`thigh_${side}`);
  const shin = scene.getObjectByName(`shin_${side}`);
  const foot = scene.getObjectByName(`foot_${side}`);
  if (!thigh || !shin || !foot) return null;
  return { thigh, shin, foot };
}

/** Aplica una rotación incremental alrededor de un eje expresado en el espacio de `root`. */
function applyRootAxisRotation(
  bone: THREE.Object3D,
  rootWorldQ: THREE.Quaternion,
  ax: number,
  ay: number,
  az: number,
  angle: number,
): void {
  if (!bone.parent || Math.abs(angle) < 1e-6) return;
  _vAxis.set(ax, ay, az).applyQuaternion(rootWorldQ).normalize();
  _qAxis.setFromAxisAngle(_vAxis, angle);
  bone.getWorldQuaternion(_qWorld);
  bone.parent.getWorldQuaternion(_qParent).invert();
  _qWorld.premultiply(_qAxis);
  bone.quaternion.copy(_qParent).multiply(_qWorld);
}

/**
 * IK analítico de 2 huesos (hombro → codo → muñeca) en espacio del mundo.
 * Alinea el brazo para que la muñeca alcance `targetWorld` con el codo doblado hacia `poleWorld`,
 * mezclando suavemente desde la animación actual según `blend`.
 */
function solveTwoBoneArmIK(
  arm: ArmRig,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
  handAimWorld: THREE.Vector3,
  blend: number,
): void {
  const { upper, forearm, hand, upperLen: L1, forearmLen: L2 } = arm;
  _qSavedUpper.copy(upper.quaternion);
  _qSavedFore.copy(forearm.quaternion);
  _qSavedHand.copy(hand.quaternion);

  upper.getWorldPosition(_vA); // hombro
  _vDir.subVectors(targetWorld, _vA);
  const maxReach = (L1 + L2) * 0.992;
  const minReach = Math.max(Math.abs(L1 - L2) + 0.01, 0.02);
  const d = THREE.MathUtils.clamp(_vDir.length(), minReach, maxReach);
  if (_vDir.lengthSq() < 1e-8) _vDir.set(0, 0, 1);
  else _vDir.normalize();

  const cosA = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Proyectar la dirección del codo perpendicular al eje hombro→objetivo.
  _vBend.subVectors(poleWorld, _vA);
  _vBend.addScaledVector(_vDir, -_vBend.dot(_vDir));
  if (_vBend.lengthSq() < 1e-8) _vBend.set(0, -1, 0);
  else _vBend.normalize();

  _vElbow.copy(_vA).addScaledVector(_vDir, L1 * cosA).addScaledVector(_vBend, L1 * sinA);
  _vWrist.copy(_vA).addScaledVector(_vDir, d);

  // 1) Orientar brazo superior hacia el codo deseado.
  forearm.getWorldPosition(_vB);
  _vC.subVectors(_vB, _vA).normalize();
  _vD.subVectors(_vElbow, _vA).normalize();
  rotateBoneWorldDelta(upper, _vC, _vD);
  upper.updateMatrixWorld(true);

  // 2) Orientar antebrazo hacia la muñeca deseada.
  forearm.getWorldPosition(_vB);
  hand.getWorldPosition(_vC);
  _vC.sub(_vB).normalize();
  _vD.subVectors(_vWrist, _vB).normalize();
  rotateBoneWorldDelta(forearm, _vC, _vD);
  forearm.updateMatrixWorld(true);

  // 3) Alinear la pata hacia el agarre/cañón para que sujete el arma de forma natural.
  hand.getWorldPosition(_vB);
  hand.getWorldQuaternion(_qWorld);
  _vC.set(0, 1, 0).applyQuaternion(_qWorld).normalize();
  _vD.subVectors(handAimWorld, _vB);
  if (_vD.lengthSq() > 1e-6) {
    _vD.normalize();
    rotateBoneWorldDelta(hand, _vC, _vD);
  }

  if (blend < 0.999) {
    upper.quaternion.slerpQuaternions(_qSavedUpper, upper.quaternion, blend);
    forearm.quaternion.slerpQuaternions(_qSavedFore, forearm.quaternion, blend);
    hand.quaternion.slerpQuaternions(_qSavedHand, hand.quaternion, blend);
  }
  upper.updateMatrixWorld(true);
}

function rotateBoneWorldDelta(bone: THREE.Object3D, fromDir: THREE.Vector3, toDir: THREE.Vector3): void {
  if (!bone.parent) return;
  _qDelta.setFromUnitVectors(fromDir, toDir);
  bone.getWorldQuaternion(_qWorld);
  bone.parent.getWorldQuaternion(_qParent).invert();
  _qWorld.premultiply(_qDelta);
  bone.quaternion.copy(_qParent).multiply(_qWorld);
}

/**
 * Material del contorno de casco invertido: dibuja solo las caras traseras, empujando cada vértice
 * a lo largo de su normal antes del skinning (así el contorno sigue a la animación).
 */
function outlineMaterial(width: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;');
  };
  return mat;
}
