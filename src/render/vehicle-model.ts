import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vehicle } from '../entities/vehicle';
import { BlobShadow } from './blob-shadow';
import { toonGradient } from './materials';
import { PALETTE } from './palette';

const TIRE_COLOR = '#4e4441';
const RIM_COLOR = '#fff6ea';
const BUMPER_COLOR = '#f3e5d0';
const TAILLIGHT_COLOR = '#f07b7b';
const SEAT_COLOR = '#8c6652';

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
  private readonly frontPivots: THREE.Group[] = [];
  private readonly wheelMeshes: THREE.Object3D[] = [];
  private readonly npcDriver: THREE.Mesh;
  /** Barrita de luces de la patrulla (H7), que gira como una sirena de juguete. */
  private siren: THREE.Mesh | null = null;

  private readonly qPrev = new THREE.Quaternion();
  private readonly qCurr = new THREE.Quaternion();

  constructor(private readonly vehicle: Vehicle) {
    const s = vehicle.spec;
    if (vehicle.kind === 'compact') {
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
    this.npcDriver.visible = vehicle.occupiedBy === 'npc';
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

    this.npcDriver.visible = v.occupiedBy === 'npc';
    if (this.siren) this.siren.rotation.y += 0.18;

    const groundY = Math.max(0, this.root.position.y - v.spec.height * 0.5 - v.spec.groundClearance);
    this.shadow.update(this.root.position.x, groundY + 0.02, this.root.position.z, groundY, v.yaw);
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
