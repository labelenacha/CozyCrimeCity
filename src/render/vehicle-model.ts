import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLES, type VehicleKind } from '../data/vehicles';
import type { Vehicle } from '../entities/vehicle';
import { BlobShadow } from './blob-shadow';
import { toonGradient } from './materials';
import { PALETTE } from './palette';

const TIRE_COLOR = '#4e4441';
const RIM_COLOR = '#fff6ea';
const BUMPER_COLOR = '#f3e5d0';
const TAILLIGHT_COLOR = '#f07b7b';
const SEAT_COLOR = '#8c6652';
/** Mismo contorno marrón con casco invertido que usa el gato (`src/render/cat-model.ts`). */
const OUTLINE_COLOR = '#502817';
const OUTLINE_WIDTH = 0.011;

let outlineMat: THREE.MeshBasicMaterial | null = null;
function sharedOutlineMaterial(): THREE.MeshBasicMaterial {
  if (!outlineMat) {
    const mat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.outlineWidth = { value: OUTLINE_WIDTH };
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;');
    };
    outlineMat = mat;
  }
  return outlineMat;
}

/**
 * Carga y guarda en caché los `.glb` declarados en `VEHICLES[kind].model`.
 * Si un modelo falla al cargar, avisa en consola y `VehicleModel` cae al greybox.
 */
export class VehicleModelLibrary {
  private readonly templates = new Map<VehicleKind, THREE.Group>();

  get(kind: VehicleKind): THREE.Group | undefined {
    return this.templates.get(kind);
  }

  static async loadAll(baseUrl: string): Promise<VehicleModelLibrary> {
    const lib = new VehicleModelLibrary();
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const loader = new GLTFLoader();
    const entries = Object.values(VEHICLES).filter((spec) => spec.model);
    await Promise.all(
      entries.map(async (spec) => {
        try {
          const gltf = await loader.loadAsync(base + spec.model!);
          lib.templates.set(spec.kind, gltf.scene);
        } catch (err) {
          console.warn(`VehicleModelLibrary: no se pudo cargar ${spec.kind} (${String(err)}); se usa el greybox.`);
        }
      }),
    );
    return lib;
  }
}

let vertexToonMat: THREE.MeshToonMaterial | null = null;
function sharedVertexToon(): THREE.MeshToonMaterial {
  if (!vertexToonMat) {
    vertexToonMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  }
  return vertexToonMat;
}

/**
 * Representación visual greybox estilizada (toon + colores por vértice) de un vehículo.
 * Combina las piezas estáticas en una sola malla por chasis/rueda/conductor para mantener
 * el presupuesto de draw calls muy bajo (< 100 totales en móvil).
 */
export class VehicleModel {
  readonly root = new THREE.Group();
  readonly shadow: BlobShadow;
  private readonly frontPivots: THREE.Object3D[] = [];
  private readonly wheelMeshes: THREE.Object3D[] = [];
  private readonly npcDriver: THREE.Mesh;
  /** Barrita de luces de la patrulla (H7), que gira como una sirena de juguete. */
  private siren: THREE.Mesh | null = null;

  private readonly qPrev = new THREE.Quaternion();
  private readonly qCurr = new THREE.Quaternion();

  constructor(private readonly vehicle: Vehicle, template?: THREE.Group) {
    const s = vehicle.spec;
    if (template) {
      this.buildFromGlb(template);
    } else if (vehicle.kind === 'compact') {
      this.buildCompact();
    } else {
      this.buildScooter();
    }

    // Conductor animalito chibi sentado (1 sola malla fusionada).
    this.npcDriver = buildSeatedCritter(vehicle.driverColor);
    this.npcDriver.position.set(
      s.seatOffset.x,
      -s.height * 0.5 + s.seatOffset.y,
      s.seatOffset.z,
    );
    this.npcDriver.visible = !s.hasRoof && vehicle.occupiedBy === 'npc';
    this.root.add(this.npcDriver);

    this.shadow = new BlobShadow(s.width * 0.65, s.length * 0.58);
    this.sync(1);
  }

  /** Actualiza posición interpolada, giro de ruedas, manubrio y visibilidad del conductor NPC. */
  sync(alpha: number): void {
    const v = this.vehicle;
    this.root.visible = v.active;
    this.shadow.mesh.visible = v.active;
    if (!v.active) return;
    const a = v.previousPos;
    const b = v.currentPos;
    this.root.position.set(
      a.x + (b.x - a.x) * alpha,
      a.y + (b.y - a.y) * alpha,
      a.z + (b.z - a.z) * alpha,
    );

    this.qPrev.set(v.previousQuat.x, v.previousQuat.y, v.previousQuat.z, v.previousQuat.w);
    this.qCurr.set(v.currentQuat.x, v.currentQuat.y, v.currentQuat.z, v.currentQuat.w);
    this.root.quaternion.copy(this.qPrev).slerp(this.qCurr, alpha);

    for (const pivot of this.frontPivots) {
      pivot.rotation.y = v.steerAngle;
    }
    for (const wheel of this.wheelMeshes) {
      wheel.rotation.x = v.wheelSpin;
    }

    this.npcDriver.visible = !v.spec.hasRoof && v.occupiedBy === 'npc';
    if (this.siren) this.siren.rotation.y += 0.18;

    const groundY = Math.max(0, this.root.position.y - v.spec.height * 0.5 - v.spec.groundClearance);
    this.shadow.update(this.root.position.x, groundY + 0.02, this.root.position.z, groundY, v.yaw);
  }

  /**
   * Instancia un vehículo modelado en Blender (`.glb`): fusiona las submallas por grupo lógico
   * (`body`, `steer`, `wheel_front`, `wheel_rear`) con colores por vértice y sombreado toon de
   * 3 tonos (igual presupuesto de draw calls que el greybox), tiñe las mallas `*_tint` con
   * `vehicle.color` y añade el contorno marrón con casco invertido (mismas directrices del gato).
   */
  private buildFromGlb(template: THREE.Group): void {
    const s = this.vehicle.spec;
    template.updateMatrixWorld(true);

    const modelRoot = new THREE.Group();
    // El origen del .glb está en el suelo (min Y = 0); lo alineamos con la base física del chasis.
    modelRoot.position.y = -s.height * 0.5 - s.groundClearance;

    const outline = sharedOutlineMaterial();
    const steerNode = template.getObjectByName('steer');
    const frontWheelNode = template.getObjectByName('wheel_front');
    const rearWheelNode = template.getObjectByName('wheel_rear');
    const wheelNodes4 = (['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const)
      .map((name) => ({ name, node: template.getObjectByName(name), isFront: name.startsWith('wheel_f') }))
      .filter((w): w is { name: 'wheel_fl' | 'wheel_fr' | 'wheel_rl' | 'wheel_rr'; node: THREE.Object3D; isFront: boolean } => !!w.node);
    const sirenNode = template.getObjectByName('siren');

    const excluded = new Set<THREE.Object3D>();
    for (const n of [steerNode, rearWheelNode, sirenNode, ...wheelNodes4.map((w) => w.node)]) {
      if (n) excluded.add(n);
    }

    // 1. Carrocería fija (todo lo que no está dentro de dirección, ruedas ni sirena).
    const bodyGeos = collectColoredGeos(template, this.vehicle.color, excluded);
    if (bodyGeos.length > 0) {
      const bodyMesh = mergedMesh(bodyGeos);
      bodyMesh.add(makeOutlineMesh(bodyMesh.geometry, outline));
      modelRoot.add(bodyMesh);
    }

    // 2. Motos (2 ruedas): conjunto de dirección (`steer`) + rueda delantera + rueda trasera.
    if (steerNode) {
      const steerGroup = new THREE.Group();
      steerGroup.position.copy(steerNode.position);
      steerGroup.quaternion.copy(steerNode.quaternion);
      steerGroup.scale.copy(steerNode.scale);

      const steerGeos = collectColoredGeos(
        steerNode,
        this.vehicle.color,
        new Set(frontWheelNode ? [frontWheelNode] : []),
        true,
      );
      if (steerGeos.length > 0) {
        const steerMesh = mergedMesh(steerGeos);
        steerMesh.add(makeOutlineMesh(steerMesh.geometry, outline));
        steerGroup.add(steerMesh);
      }

      if (frontWheelNode) {
        const wfGeos = collectColoredGeos(frontWheelNode, this.vehicle.color, new Set(), true);
        if (wfGeos.length > 0) {
          const wfMesh = mergedMesh(wfGeos);
          wfMesh.castShadow = false;
          wfMesh.position.copy(frontWheelNode.position);
          wfMesh.add(makeOutlineMesh(wfMesh.geometry, outline));
          steerGroup.add(wfMesh);
          this.wheelMeshes.push(wfMesh);
        }
      }

      modelRoot.add(steerGroup);
      this.frontPivots.push(steerGroup);
    }

    if (rearWheelNode) {
      const wrGeos = collectColoredGeos(rearWheelNode, this.vehicle.color, new Set(), true);
      if (wrGeos.length > 0) {
        const wrMesh = mergedMesh(wrGeos);
        wrMesh.castShadow = false;
        wrMesh.position.copy(rearWheelNode.position);
        wrMesh.add(makeOutlineMesh(wrMesh.geometry, outline));
        modelRoot.add(wrMesh);
        this.wheelMeshes.push(wrMesh);
      }
    }

    // 3. Autos (4 ruedas): las 2 delanteras giran en su pivote y las 4 ruedan con `wheelSpin`.
    for (const { node, isFront } of wheelNodes4) {
      const wGeos = collectColoredGeos(node, this.vehicle.color, new Set(), true);
      if (wGeos.length === 0) continue;
      const wMesh = mergedMesh(wGeos);
      wMesh.castShadow = false;
      if (isFront) {
        const pivot = new THREE.Group();
        pivot.position.copy(node.position);
        pivot.add(wMesh);
        modelRoot.add(pivot);
        this.frontPivots.push(pivot);
      } else {
        wMesh.position.copy(node.position);
        modelRoot.add(wMesh);
      }
      this.wheelMeshes.push(wMesh);
    }

    // 4. Sirena giratoria de la patrulla (material brillante sin sombreado).
    if (sirenNode) {
      const sGeos = collectColoredGeos(sirenNode, this.vehicle.color, new Set(), true);
      if (sGeos.length > 0) {
        const merged = mergeGeometries(sGeos, false);
        for (const g of sGeos) g.dispose();
        if (merged) {
          this.siren = new THREE.Mesh(merged, sirenMaterial());
          this.siren.position.copy(sirenNode.position);
          this.siren.add(makeOutlineMesh(merged, outline));
          modelRoot.add(this.siren);
        }
      }
    }

    this.root.add(modelRoot);
  }

  private buildCompact(): void {
    const s = this.vehicle.spec;
    const parts: THREE.BufferGeometry[] = [];

    // Carrocería principal.
    parts.push(colored(new THREE.BoxGeometry(s.width, s.height, s.length), this.vehicle.color));

    // Cabina superior (techo + vidrios pastel).
    const cabinW = s.width * 0.84;
    const cabinH = 0.56;
    const cabinL = s.length * 0.54;
    const cabinY = s.height * 0.5 + cabinH * 0.5 - 0.04;
    const cabinZ = -0.14;

    parts.push(
      colored(
        new THREE.BoxGeometry(cabinW, cabinH * 0.82, cabinL).translate(0, cabinY - 0.02, cabinZ),
        PALETTE.windowGlass,
      ),
    );
    parts.push(
      colored(
        new THREE.BoxGeometry(cabinW + 0.04, 0.12, cabinL + 0.04).translate(0, cabinY + cabinH * 0.45, cabinZ),
        PALETTE.trim,
      ),
    );

    if (this.vehicle.spawn.police) {
      // Patrulla (H7): franja azul a los costados y barrita de luces rosa/celeste en el techo.
      parts.push(colored(new THREE.BoxGeometry(s.width + 0.02, 0.16, s.length * 0.7).translate(0, 0.02, 0), POLICE_STRIPE));
      const bar = mergeGeometries([
        colored(new THREE.BoxGeometry(0.62, 0.06, 0.2), PALETTE.trim),
        colored(new THREE.SphereGeometry(0.1, 10, 8).scale(1.4, 0.9, 1).translate(-0.2, 0.08, 0), SIREN_PINK),
        colored(new THREE.SphereGeometry(0.1, 10, 8).scale(1.4, 0.9, 1).translate(0.2, 0.08, 0), SIREN_BLUE),
      ], false);
      if (bar) {
        this.siren = new THREE.Mesh(bar, sirenMaterial());
        this.siren.position.set(0, cabinY + cabinH * 0.45 + 0.09, cabinZ);
        this.root.add(this.siren);
      }
    }

    // Paragolpes delantero y trasero.
    parts.push(
      colored(
        new THREE.BoxGeometry(s.width * 0.94, 0.16, 0.14).translate(0, -s.height * 0.28, s.length * 0.5 + 0.04),
        BUMPER_COLOR,
      ),
    );
    parts.push(
      colored(
        new THREE.BoxGeometry(s.width * 0.94, 0.16, 0.14).translate(0, -s.height * 0.28, -s.length * 0.5 - 0.04),
        BUMPER_COLOR,
      ),
    );

    // Faros delanteros y luces traseras.
    for (const side of [-1, 1]) {
      const headGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12);
      headGeo.rotateX(Math.PI / 2);
      headGeo.translate(side * (s.width * 0.34), 0.04, s.length * 0.5 + 0.02);
      parts.push(colored(headGeo, PALETTE.lampLight));

      parts.push(
        colored(
          new THREE.BoxGeometry(0.24, 0.12, 0.06).translate(side * (s.width * 0.34), 0.04, -s.length * 0.5 - 0.01),
          TAILLIGHT_COLOR,
        ),
      );
    }

    this.root.add(mergedMesh(parts));

    // 4 ruedas (1 malla por rueda; las 2 delanteras giran con el volante).
    const wheelGeo = buildWheelGeometry(s.wheelRadius, s.wheelWidth);
    const wy = -s.height * 0.5 - s.groundClearance + s.wheelRadius;
    const wheels: [number, number, boolean][] = [
      [-s.trackHalfWidth, s.frontAxleZ, true],
      [s.trackHalfWidth, s.frontAxleZ, true],
      [-s.trackHalfWidth, s.rearAxleZ, false],
      [s.trackHalfWidth, s.rearAxleZ, false],
    ];
    for (const [wx, wz, isFront] of wheels) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheel = new THREE.Mesh(wheelGeo, sharedVertexToon());
      wheel.castShadow = false;
      wheel.receiveShadow = true;
      pivot.add(wheel);
      this.root.add(pivot);
      this.wheelMeshes.push(wheel);
      if (isFront) this.frontPivots.push(pivot);
    }
  }

  private buildScooter(): void {
    const s = this.vehicle.spec;
    const bodyParts: THREE.BufferGeometry[] = [
      colored(new THREE.BoxGeometry(0.46, 0.16, s.length * 0.72).translate(0, -0.1, -0.05), this.vehicle.color),
      colored(new THREE.BoxGeometry(0.5, 0.34, 0.68).translate(0, 0.08, -0.34), this.vehicle.color),
      colored(new THREE.BoxGeometry(0.42, 0.14, 0.58).translate(0, 0.3, -0.26), SEAT_COLOR),
      colored(new THREE.BoxGeometry(0.18, 0.1, 0.06).translate(0, 0.16, -0.69), TAILLIGHT_COLOR),
    ];
    this.root.add(mergedMesh(bodyParts));

    // Columna delantera + escudo + manubrio + faro (1 sola malla en un pivote de dirección).
    const steerGroup = new THREE.Group();
    steerGroup.position.set(0, -0.02, s.frontAxleZ * 0.82);

    const shieldGeo = new THREE.BoxGeometry(0.44, 0.62, 0.18);
    shieldGeo.rotateX(-0.18);
    shieldGeo.translate(0, 0.3, 0.04);

    const barGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.68, 10);
    barGeo.rotateZ(Math.PI / 2);
    barGeo.translate(0, 0.64, -0.02);

    const lampGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12);
    lampGeo.rotateX(Math.PI / 2);
    lampGeo.translate(0, 0.56, 0.14);

    steerGroup.add(
      mergedMesh([
        colored(shieldGeo, this.vehicle.color),
        colored(barGeo, PALETTE.trim),
        colored(lampGeo, PALETTE.lampLight),
      ]),
    );
    this.root.add(steerGroup);
    this.frontPivots.push(steerGroup);

    // 2 ruedas visuales centradas.
    const wheelGeo = buildWheelGeometry(s.wheelRadius, s.wheelWidth);
    const wy = -s.height * 0.5 - s.groundClearance + s.wheelRadius;

    const frontPivot = new THREE.Group();
    frontPivot.position.set(0, wy, s.frontAxleZ);
    const frontWheel = new THREE.Mesh(wheelGeo, sharedVertexToon());
    frontWheel.castShadow = false;
    frontWheel.receiveShadow = true;
    frontPivot.add(frontWheel);
    this.root.add(frontPivot);
    this.frontPivots.push(frontPivot);
    this.wheelMeshes.push(frontWheel);

    const rearWheel = new THREE.Mesh(wheelGeo, sharedVertexToon());
    rearWheel.castShadow = false;
    rearWheel.receiveShadow = true;
    rearWheel.position.set(0, wy, s.rearAxleZ);
    this.root.add(rearWheel);
    this.wheelMeshes.push(rearWheel);
  }
}

function makeOutlineMesh(geometry: THREE.BufferGeometry, mat: THREE.MeshBasicMaterial): THREE.Mesh {
  const hull = new THREE.Mesh(geometry, mat);
  hull.castShadow = false;
  hull.receiveShadow = false;
  return hull;
}

/**
 * Recolecta las geometrías de un subárbol glTF en el espacio local de `root`, horneando el color
 * plano de cada material (o `tintColor` si el nodo se llama `*_tint`) en el atributo `color`.
 */
function collectColoredGeos(
  root: THREE.Object3D,
  tintColor: string,
  exclude: Set<THREE.Object3D>,
  relativeToRoot = false,
): THREE.BufferGeometry[] {
  const invRoot = relativeToRoot ? root.matrixWorld.clone().invert() : null;
  const out: THREE.BufferGeometry[] = [];
  const walk = (node: THREE.Object3D, inheritedTint: boolean): void => {
    if (node !== root && exclude.has(node)) return;
    const isTint = inheritedTint || node.name.endsWith('_tint') || node.name.includes('_tint_');
    if (node instanceof THREE.Mesh) {
      const mat = Array.isArray(node.material) ? node.material[0] : node.material;
      const color = isTint
        ? tintColor
        : mat instanceof THREE.MeshStandardMaterial
          ? mat.color
          : '#ffffff';
      const geo = node.geometry.clone();
      if (invRoot) {
        geo.applyMatrix4(invRoot.clone().multiply(node.matrixWorld));
      } else {
        geo.applyMatrix4(node.matrixWorld);
      }
      out.push(colored(geo, color));
    }
    for (const child of node.children) walk(child, isTint);
  };
  walk(root, false);
  return out;
}

const POLICE_STRIPE = '#6f8fcf';
const SIREN_PINK = '#ff9ec8';
const SIREN_BLUE = '#8fd3ff';
let sirenMat: THREE.MeshBasicMaterial | null = null;
/** Material sin sombreado (las luces brillan) compartido por todas las sirenas. */
function sirenMaterial(): THREE.MeshBasicMaterial {
  sirenMat ??= new THREE.MeshBasicMaterial({ vertexColors: true });
  return sirenMat;
}

function buildWheelGeometry(radius: number, width: number): THREE.BufferGeometry {
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width + 0.02, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const merged = mergeGeometries([colored(tireGeo, TIRE_COLOR), colored(rimGeo, RIM_COLOR)], false);
  if (!merged) throw new Error('No se pudo fusionar la geometría de rueda');
  return merged;
}

/** Animalito chibi sentado en el asiento del conductor (1 sola malla fusionada). */
function buildSeatedCritter(color: string): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(colored(new THREE.SphereGeometry(0.22, 10, 8).scale(1, 1.1, 0.9).translate(0, 0.2, 0), color));
  parts.push(colored(new THREE.SphereGeometry(0.24, 12, 10).translate(0, 0.54, 0.03), color));
  for (const side of [-1, 1]) {
    parts.push(colored(new THREE.SphereGeometry(0.085, 8, 6).translate(side * 0.16, 0.74, 0.01), color));
    parts.push(colored(new THREE.SphereGeometry(0.03, 6, 6).translate(side * 0.08, 0.56, 0.24), TIRE_COLOR));
  }
  parts.push(colored(new THREE.SphereGeometry(0.075, 8, 6).scale(1.2, 0.85, 0.8).translate(0, 0.49, 0.24), PALETTE.trim));
  return mergedMesh(parts);
}

/** Prepara una geometría no indexada con atributo `color` uniforme para fusionarla con otras. */
function colored(geo: THREE.BufferGeometry, hex: THREE.ColorRepresentation): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIndexed.deleteAttribute('uv');
  const count = nonIndexed.getAttribute('position').count;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.dispose();
  return nonIndexed;
}

function mergedMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('No se pudieron fusionar las geometrías del vehículo');
  const m = new THREE.Mesh(merged, sharedVertexToon());
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
