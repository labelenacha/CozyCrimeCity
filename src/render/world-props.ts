import * as THREE from 'three';
import { CURB } from '../data/city-pieces';
import type { CityLayout } from '../world/city/types';
import { mulberry32 } from '../world/city/rng';
import { blobTexture } from './blob-shadow';
import {
  buildCabbageGeometry,
  buildCarrotGeometry,
  buildCowGeometries,
  buildPumpkinGeometry,
  buildSheepGeometries,
  buildWheatClumpGeometry,
  createLivestockOutlineMaterial,
  vertexToonMaterial,
  type QuadrupedGeometries,
} from './farm-models';
import { toonMaterial } from './materials';
import { PALETTE } from './palette';

type LivestockSpecies = 'cow' | 'sheep';

interface LivestockUnit {
  species: LivestockSpecies;
  clusterIndex: number;
  speciesIndex: number;
  shadowIndex: number;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  yaw: number;
  headPitch: number;
  walkPhase: number;
  strideBlend: number;
  speed: number;
  wait: number;
  phase: number;
  scale: number;
}

interface LivestockCluster {
  cowBatch: SpeciesBatch | null;
  sheepBatch: SpeciesBatch | null;
  shadowMesh: THREE.InstancedMesh | null;
}

interface WaveChunk {
  mesh: THREE.InstancedMesh;
  spots: WaveSpot[];
}

interface SpeciesBatch {
  body: THREE.InstancedMesh;
  bodyOutline: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  headOutline: THREE.InstancedMesh;
  leg: THREE.InstancedMesh;
  legOutline: THREE.InstancedMesh;
  tail: THREE.InstancedMesh;
}

interface WheatSpot {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  phase: number;
}

interface WaveSpot {
  x: number;
  z: number;
  phase: number;
}

const SPECIES_RIG: Record<
  LivestockSpecies,
  {
    headOffset: readonly [number, number, number];
    tailOffset: readonly [number, number, number];
    legs: readonly (readonly [number, number, number])[];
    shadowScale: readonly [number, number];
  }
> = {
  cow: {
    headOffset: [0, 0.62, 0.45],
    tailOffset: [0, 0.5, -0.44],
    legs: [
      [-0.17, 0.3, 0.25],
      [0.17, 0.3, 0.25],
      [-0.17, 0.3, -0.25],
      [0.17, 0.3, -0.25],
    ],
    shadowScale: [0.92, 1.24],
  },
  sheep: {
    headOffset: [0, 0.45, 0.36],
    tailOffset: [0, 0.41, -0.35],
    legs: [
      [-0.135, 0.24, 0.17],
      [0.135, 0.24, 0.17],
      [-0.135, 0.24, -0.17],
      [0.135, 0.24, -0.17],
    ],
    shadowScale: [0.76, 0.94],
  },
};

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function applyBounds(mesh: THREE.InstancedMesh, box: THREE.Box3): void {
  mesh.boundingBox = box.clone();
  mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
}

function createSpeciesBatch(
  name: string,
  geos: QuadrupedGeometries,
  count: number,
  toonMat: THREE.Material,
  outlineMat: THREE.Material,
  bounds: THREE.Box3,
): SpeciesBatch {
  const make = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, suffix: string, castShadow: boolean) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.name = `${name}-${suffix}`;
    m.castShadow = castShadow;
    m.receiveShadow = castShadow;
    applyBounds(m, bounds);
    return m;
  };
  return {
    body: make(geos.body, toonMat, count, 'body', false),
    bodyOutline: make(geos.bodyOutline, outlineMat, count, 'body-outline', false),
    head: make(geos.head, toonMat, count, 'head', false),
    headOutline: make(geos.headOutline, outlineMat, count, 'head-outline', false),
    leg: make(geos.leg, toonMat, count * 4, 'legs', false),
    legOutline: make(geos.legOutline, outlineMat, count * 4, 'legs-outline', false),
    tail: make(geos.tail, toonMat, count, 'tail', false),
  };
}

/**
 * Elementos animados y detallados del mundo expandido:
 * - Aspas giratorias en los molinos de la granja (`farm_windmill`).
 * - Ganado chibi cuadrúpedo (vacas y ovejas) con estética toon + contorno marrón, caminata en 4 patas y pastoreo.
 * - Campos de trigo dorado mecido por el viento y cultivos de plantación detallados (repollos, calabazas, zanahorias).
 * - Destellos suaves de olas sobre el agua de la playa (`beach_water`).
 */
export class WorldProps {
  readonly root = new THREE.Group();
  private readonly rotors: THREE.Object3D[] = [];
  private readonly livestock: LivestockUnit[] = [];
  private readonly livestockClusters: LivestockCluster[] = [];
  private readonly wheatMesh: THREE.InstancedMesh | null = null;
  private readonly wheatSpots: WheatSpot[] = [];
  private readonly waveChunks: WaveChunk[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpRoot = new THREE.Matrix4();
  private readonly tmpLocal = new THREE.Matrix4();
  private readonly tmpOut = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly rng: () => number;
  private time = 0;

  constructor(layout: CityLayout) {
    this.root.name = 'world-props';
    this.rng = mulberry32(layout.grid.seed * 3137 + 91);

    // Materiales compartidos
    const woodMat = toonMaterial(PALETTE.benchWood);
    const sailMat = toonMaterial(PALETTE.trim);
    const waveMat = toonMaterial(PALETTE.oceanFoam);
    const farmToonMat = vertexToonMaterial();
    const outlineMat = createLivestockOutlineMaterial(0.014);

    // 1. Aspas giratorias para cada molino
    const armGeo = new THREE.BoxGeometry(0.14, 2.35, 0.08);
    const clothGeo = new THREE.BoxGeometry(0.55, 1.75, 0.04);
    const hubGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.25, 8);
    hubGeo.rotateX(Math.PI / 2);

    for (const inst of layout.instances) {
      if (inst.piece !== 'farm_windmill') continue;
      const rotor = new THREE.Group();
      rotor.position.set(
        inst.x + Math.sin(inst.rotY) * 1.28,
        inst.y + 4.12,
        inst.z + Math.cos(inst.rotY) * 1.28,
      );
      rotor.rotation.y = inst.rotY;
      rotor.rotation.z = this.rng() * Math.PI * 2;
      rotor.add(new THREE.Mesh(hubGeo, woodMat));
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Group();
        blade.rotation.z = (i * Math.PI) / 2;
        const arm = new THREE.Mesh(armGeo, woodMat);
        arm.position.y = 1.15;
        const cloth = new THREE.Mesh(clothGeo, sailMat);
        cloth.position.set(0.26, 1.38, 0.02);
        blade.add(arm, cloth);
        rotor.add(blade);
      }
      this.root.add(rotor);
      this.rotors.push(rotor);
    }

    // 2. Ganado chibi cuadrúpedo (vacas y ovejas) dentro de los potreros, agrupado en clusters
    // espaciales para que su esfera envolvente no invada otras zonas al hacer frustum culling.
    const clusterCounts = [
      { cow: 0, sheep: 0, total: 0 },
      { cow: 0, sheep: 0, total: 0 },
    ];
    for (const inst of layout.instances) {
      if (inst.piece !== 'farm_pasture') continue;
      const clusterIndex = inst.x < -30 ? 0 : 1;
      const counts = clusterCounts[clusterIndex]!;
      const count = 2 + (this.rng() < 0.45 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const species: LivestockSpecies = this.rng() < 0.55 ? 'cow' : 'sheep';
        const speciesIndex = species === 'cow' ? counts.cow++ : counts.sheep++;
        const shadowIndex = counts.total++;
        const ox = (this.rng() * 2 - 1) * 1.65;
        const oz = -0.3 + this.rng() * 2.1;
        const x = inst.x + ox;
        const z = inst.z + oz;
        const yaw = this.rng() * Math.PI * 2;
        this.livestock.push({
          species,
          clusterIndex,
          speciesIndex,
          shadowIndex,
          homeX: inst.x,
          homeZ: inst.z + 0.35,
          x,
          z,
          targetX: x,
          targetZ: z,
          yaw,
          headPitch: 0,
          walkPhase: this.rng() * Math.PI * 2,
          strideBlend: 0,
          speed: species === 'cow' ? 0.55 : 0.72,
          wait: 1 + this.rng() * 3,
          phase: this.rng() * Math.PI * 2,
          scale: 0.94 + this.rng() * 0.14,
        });
      }
    }

    const cowGeos = buildCowGeometries();
    const sheepGeos = buildSheepGeometries();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);

    const livestockBounds = (clusterIndex: number, species?: LivestockSpecies): THREE.Box3 => {
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (const a of this.livestock) {
        if (a.clusterIndex !== clusterIndex) continue;
        if (species && a.species !== species) continue;
        // Cada animal pasea en home ± 1,85 m; agregamos margen por cuerpo y altura.
        box.expandByPoint(p.set(a.homeX - 3, 0, a.homeZ - 3));
        box.expandByPoint(p.set(a.homeX + 3, 2, a.homeZ + 3));
      }
      return box;
    };

    for (let c = 0; c < clusterCounts.length; c++) {
      const counts = clusterCounts[c]!;
      let cowBatch: SpeciesBatch | null = null;
      let sheepBatch: SpeciesBatch | null = null;
      let shadowMesh: THREE.InstancedMesh | null = null;
      if (counts.cow > 0) {
        cowBatch = createSpeciesBatch(
          `livestock-cow-${c}`,
          cowGeos,
          counts.cow,
          farmToonMat,
          outlineMat,
          livestockBounds(c, 'cow'),
        );
        this.addBatch(cowBatch);
      }
      if (counts.sheep > 0) {
        sheepBatch = createSpeciesBatch(
          `livestock-sheep-${c}`,
          sheepGeos,
          counts.sheep,
          farmToonMat,
          outlineMat,
          livestockBounds(c, 'sheep'),
        );
        this.addBatch(sheepBatch);
      }
      if (counts.total > 0) {
        shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, counts.total);
        shadowMesh.name = `livestock-shadows-${c}`;
        shadowMesh.renderOrder = 1;
        applyBounds(shadowMesh, livestockBounds(c));
        this.root.add(shadowMesh);
      }
      this.livestockClusters.push({ cowBatch, sheepBatch, shadowMesh });
    }
    if (this.livestock.length > 0) this.syncLivestockMeshes();

    // 3. Campos de trigo dorado (animado con brisa) y plantaciones de cultivos variados
    const cabbageTransforms: Array<{ x: number; y: number; z: number; rotY: number; s: number }> = [];
    const pumpkinTransforms: Array<{ x: number; y: number; z: number; rotY: number; s: number }> = [];
    const carrotTransforms: Array<{ x: number; y: number; z: number; rotY: number; s: number }> = [];

    for (const inst of layout.instances) {
      if (inst.piece !== 'farm_crop') continue;
      const cosR = Math.cos(inst.rotY);
      const sinR = Math.sin(inst.rotY);
      const toWorld = (lx: number, lz: number): [number, number] => [
        inst.x + lx * cosR + lz * sinR,
        inst.z - lx * sinR + lz * cosR,
      ];
      const baseY = inst.y + 0.22;

      if (inst.variant % 2 === 0) {
        // Campo de trigo: 5 surcos × 10 manojos densos
        for (let row = -2; row <= 2; row++) {
          const lxBase = row * 1.05;
          for (let j = 0; j < 10; j++) {
            const lzBase = -2.18 + (j / 9) * 4.36;
            const lx = lxBase + (this.rng() - 0.5) * 0.2;
            const lz = lzBase + (this.rng() - 0.5) * 0.18;
            const [wx, wz] = toWorld(lx, lz);
            this.wheatSpots.push({
              x: wx,
              y: baseY,
              z: wz,
              rotY: this.rng() * Math.PI * 2,
              scaleX: 1.02 + this.rng() * 0.3,
              scaleY: 0.92 + this.rng() * 0.34,
              phase: this.rng() * Math.PI * 2,
            });
          }
        }
      } else {
        // Campo de cultivos de plantación: filas alternadas de repollos, calabazas y zanahorias
        const patternOffset = Math.floor(this.rng() * 3);
        for (let row = -2; row <= 2; row++) {
          const lxBase = row * 1.05;
          const cropKind = (row + 2 + patternOffset) % 3; // 0: repollo, 1: calabaza, 2: zanahoria
          const perRow = cropKind === 1 ? 5 : 6;
          for (let j = 0; j < perRow; j++) {
            const lzBase = -2.0 + (j / (perRow - 1)) * 4.0;
            const lx = lxBase + (this.rng() - 0.5) * 0.12;
            const lz = lzBase + (this.rng() - 0.5) * 0.16;
            const [wx, wz] = toWorld(lx, lz);
            const t = {
              x: wx,
              y: baseY,
              z: wz,
              rotY: this.rng() * Math.PI * 2,
              s: 0.88 + this.rng() * 0.26,
            };
            if (cropKind === 0) cabbageTransforms.push(t);
            else if (cropKind === 1) pumpkinTransforms.push(t);
            else carrotTransforms.push(t);
          }
        }
      }
    }

    if (this.wheatSpots.length > 0) {
      const wheatGeo = buildWheatClumpGeometry();
      const mesh = new THREE.InstancedMesh(wheatGeo, farmToonMat, this.wheatSpots.length);
      mesh.name = 'farm-wheat-clumps';
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.wheatMesh = mesh;
      this.root.add(mesh);
      this.updateWheat();
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
    }

    this.addStaticCropLayer('farm-cabbages', buildCabbageGeometry(), farmToonMat, cabbageTransforms);
    this.addStaticCropLayer('farm-pumpkins', buildPumpkinGeometry(), farmToonMat, pumpkinTransforms);
    this.addStaticCropLayer('farm-carrots', buildCarrotGeometry(), farmToonMat, carrotTransforms);

    // 4. Olas/espuma animadas en el agua de la playa (divididas en tramos X para frustum culling)
    const waveBuckets = new Map<number, WaveSpot[]>();
    for (const inst of layout.instances) {
      if (inst.piece !== 'beach_water') continue;
      const bucketKey = Math.floor((inst.x + 60) / 30);
      let bucket = waveBuckets.get(bucketKey);
      if (!bucket) {
        bucket = [];
        waveBuckets.set(bucketKey, bucket);
      }
      bucket.push(
        { x: inst.x - 1.1 + this.rng() * 0.6, z: inst.z - 0.8 + this.rng() * 1.2, phase: this.rng() * Math.PI * 2 },
        { x: inst.x + 1.0 + this.rng() * 0.6, z: inst.z + 0.9 + this.rng() * 1.0, phase: this.rng() * Math.PI * 2 },
      );
    }
    if (waveBuckets.size > 0) {
      const waveGeo = new THREE.BoxGeometry(1.5, 0.03, 0.24);
      for (const [k, spots] of waveBuckets) {
        const mesh = new THREE.InstancedMesh(waveGeo, waveMat, spots.length);
        mesh.name = `ocean-waves-${k}`;
        this.waveChunks.push({ mesh, spots });
        this.root.add(mesh);
      }
      this.updateWaves();
      for (const { mesh } of this.waveChunks) {
        mesh.computeBoundingBox();
        if (mesh.boundingBox) {
          mesh.boundingBox.expandByVector(new THREE.Vector3(1, 0.2, 1));
          mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new THREE.Sphere());
        }
      }
    }
  }

  private addBatch(batch: SpeciesBatch): void {
    this.root.add(
      batch.body,
      batch.bodyOutline,
      batch.head,
      batch.headOutline,
      batch.leg,
      batch.legOutline,
      batch.tail,
    );
  }

  private addStaticCropLayer(
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: readonly { x: number; y: number; z: number; rotY: number; s: number }[],
  ): void {
    if (items.length === 0) {
      geo.dispose();
      return;
    }
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      this.dummy.position.set(it.x, it.y, it.z);
      this.dummy.rotation.set(0, it.rotY, 0);
      this.dummy.scale.setScalar(it.s);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    this.root.add(mesh);
  }

  /** Cantidad de animales de ganado en la granja. */
  get livestockCount(): number {
    return this.livestock.length;
  }

  update(dt: number): void {
    this.time += dt;
    // Rotación suave de las aspas de molino
    for (let i = 0; i < this.rotors.length; i++) {
      this.rotors[i]!.rotation.z -= dt * (0.85 + (i % 2) * 0.18);
    }
    // Paseo en 4 patas y pastoreo del ganado
    for (const a of this.livestock) {
      if (a.wait > 0) {
        a.wait -= dt;
        a.strideBlend = Math.max(0, a.strideBlend - dt * 5);
        // Agacha suavemente la cabeza para pastar
        const targetPitch = 0.36 + Math.sin(this.time * 2.6 + a.phase) * 0.14;
        a.headPitch += (targetPitch - a.headPitch) * Math.min(1, dt * 6);
        if (a.wait <= 0) {
          a.targetX = a.homeX + (this.rng() * 2 - 1) * 1.85;
          a.targetZ = a.homeZ + (this.rng() * 2 - 1) * 1.6;
        }
        continue;
      }
      a.headPitch += (0 - a.headPitch) * Math.min(1, dt * 7);
      const dx = a.targetX - a.x;
      const dz = a.targetZ - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.15) {
        a.wait = 1.8 + this.rng() * 3.5;
        continue;
      }
      const step = Math.min(dist, a.speed * dt);
      a.x += (dx / dist) * step;
      a.z += (dz / dist) * step;
      const desiredYaw = Math.atan2(dx, dz);
      a.yaw += shortestAngleDiff(a.yaw, desiredYaw) * Math.min(1, dt * 6);
      a.walkPhase += dt * (a.species === 'cow' ? 7.2 : 9.2);
      a.strideBlend = Math.min(1, a.strideBlend + dt * 5);
    }

    if (this.livestock.length > 0) this.syncLivestockMeshes();
    this.updateWheat();
    this.updateWaves();
  }

  private syncLivestockMeshes(): void {
    const unitScale = this.tmpScale;
    for (const a of this.livestock) {
      const cluster = this.livestockClusters[a.clusterIndex];
      const batch = a.species === 'cow' ? cluster?.cowBatch : cluster?.sheepBatch;
      if (!cluster || !batch) continue;
      const rig = SPECIES_RIG[a.species];
      const bob = Math.abs(Math.sin(a.walkPhase)) * 0.035 * a.strideBlend;
      const roll = Math.sin(a.walkPhase) * 0.035 * a.strideBlend;

      // Matriz raíz del animal
      this.tmpPos.set(a.x, CURB + bob, a.z);
      this.tmpEuler.set(0, a.yaw, roll, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      unitScale.setScalar(a.scale);
      this.tmpRoot.compose(this.tmpPos, this.tmpQuat, unitScale);

      batch.body.setMatrixAt(a.speciesIndex, this.tmpRoot);
      batch.bodyOutline.setMatrixAt(a.speciesIndex, this.tmpRoot);

      // Cabeza articulada (cabeceo suave al caminar + agachada al pastar)
      const [hx, hy, hz] = rig.headOffset;
      const walkNod = Math.sin(a.walkPhase * 2) * 0.04 * a.strideBlend;
      const lookYaw = a.wait > 0 ? Math.sin(this.time * 1.1 + a.phase) * 0.14 : 0;
      this.tmpPos.set(hx, hy, hz);
      this.tmpEuler.set(a.headPitch + walkNod, lookYaw, 0, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      unitScale.set(1, 1, 1);
      this.tmpLocal.compose(this.tmpPos, this.tmpQuat, unitScale);
      this.tmpOut.multiplyMatrices(this.tmpRoot, this.tmpLocal);
      batch.head.setMatrixAt(a.speciesIndex, this.tmpOut);
      batch.headOutline.setMatrixAt(a.speciesIndex, this.tmpOut);

      // 4 patas con trote diagonal (FL+BR en fase, FR+BL en contrafase)
      const swingAmp = (a.species === 'cow' ? 0.42 : 0.48) * a.strideBlend;
      const swing = Math.sin(a.walkPhase) * swingAmp;
      const legSigns = [1, -1, -1, 1] as const;
      for (let li = 0; li < 4; li++) {
        const [lx, ly, lz] = rig.legs[li]!;
        this.tmpPos.set(lx, ly, lz);
        this.tmpEuler.set(swing * legSigns[li]!, 0, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpLocal.compose(this.tmpPos, this.tmpQuat, unitScale);
        this.tmpOut.multiplyMatrices(this.tmpRoot, this.tmpLocal);
        const idx = a.speciesIndex * 4 + li;
        batch.leg.setMatrixAt(idx, this.tmpOut);
        batch.legOutline.setMatrixAt(idx, this.tmpOut);
      }

      // Cola con meneo suave
      const [tx, ty, tz] = rig.tailOffset;
      const wag = Math.sin(this.time * 4.5 + a.phase) * 0.28;
      this.tmpPos.set(tx, ty, tz);
      this.tmpEuler.set(0, wag, wag * 0.4, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpLocal.compose(this.tmpPos, this.tmpQuat, unitScale);
      this.tmpOut.multiplyMatrices(this.tmpRoot, this.tmpLocal);
      batch.tail.setMatrixAt(a.speciesIndex, this.tmpOut);

      // Sombra suave bajo el animal
      if (cluster.shadowMesh) {
        const [sw, sd] = rig.shadowScale;
        this.tmpPos.set(a.x, CURB + 0.015, a.z);
        this.tmpEuler.set(0, a.yaw, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        unitScale.set(sw * a.scale, 1, sd * a.scale);
        this.tmpOut.compose(this.tmpPos, this.tmpQuat, unitScale);
        cluster.shadowMesh.setMatrixAt(a.shadowIndex, this.tmpOut);
      }
    }

    for (const cluster of this.livestockClusters) {
      for (const batch of [cluster.cowBatch, cluster.sheepBatch]) {
        if (!batch) continue;
        batch.body.instanceMatrix.needsUpdate = true;
        batch.bodyOutline.instanceMatrix.needsUpdate = true;
        batch.head.instanceMatrix.needsUpdate = true;
        batch.headOutline.instanceMatrix.needsUpdate = true;
        batch.leg.instanceMatrix.needsUpdate = true;
        batch.legOutline.instanceMatrix.needsUpdate = true;
        batch.tail.instanceMatrix.needsUpdate = true;
      }
      if (cluster.shadowMesh) cluster.shadowMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateWheat(): void {
    if (!this.wheatMesh) return;
    for (let i = 0; i < this.wheatSpots.length; i++) {
      const w = this.wheatSpots[i]!;
      const breeze = Math.sin(this.time * 2.1 + w.x * 0.45 + w.z * 0.35 + w.phase * 0.25);
      this.dummy.position.set(w.x, w.y, w.z);
      this.dummy.rotation.set(breeze * 0.085, w.rotY, Math.cos(this.time * 1.7 + w.phase) * 0.045);
      this.dummy.scale.set(w.scaleX, w.scaleY, w.scaleX);
      this.dummy.updateMatrix();
      this.wheatMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.wheatMesh.instanceMatrix.needsUpdate = true;
  }

  private updateWaves(): void {
    for (const { mesh, spots } of this.waveChunks) {
      for (let i = 0; i < spots.length; i++) {
        const w = spots[i]!;
        const wave = Math.sin(this.time * 1.6 + w.phase);
        this.dummy.position.set(w.x + wave * 0.35, 0.045, w.z + Math.cos(this.time * 1.2 + w.phase) * 0.18);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(0.85 + wave * 0.2, 1, 1);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
