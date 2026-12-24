import * as THREE from 'three';
import { CURB } from '../data/city-pieces';
import { KO, RUN_OVER, WOUND } from '../data/combat';
import { BEACH_BALL_RADIUS, type BeachVolleyballSystem } from '../systems/beach-volleyball';
import { HOP_TIME } from '../systems/pedestrians';
import { makePiece, type BodyPiece } from './body-parts';
import type { LivestockSpecies, LivestockSystem, LivestockUnit } from '../systems/livestock';
import type { CityLayout } from '../world/city/types';
import { mulberry32 } from '../world/city/rng';
import { computeSeaProfile, SEA_SURFACE_Y, type SeaProfile } from '../world/city/sea';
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

interface LivestockSlot {
  readonly unit: LivestockUnit;
  readonly clusterIndex: number;
  readonly speciesIndex: number;
  readonly shadowIndex: number;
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

/** Boya marítima cozy con franja crema central y color coral pastel. */
function buildBuoyGeometry(radius: number): THREE.BufferGeometry {
  const raw = new THREE.SphereGeometry(radius, 12, 10);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (raw.index) raw.dispose();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const red = new THREE.Color(PALETTE.barnRed);
  const cream = new THREE.Color(PALETTE.awningCream);
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const c = Math.abs(cy) < radius * 0.28 ? cream : red;
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = c.r;
      colors[(i + k) * 3 + 1] = c.g;
      colors[(i + k) * 3 + 2] = c.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Esfera de pelota de playa con 6 gajos pastel alternados y tapas blancas en los polos. */
function buildBeachBallGeometry(radius: number): THREE.BufferGeometry {
  const raw = new THREE.SphereGeometry(radius, 18, 12);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (raw.index) raw.dispose();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const panelColors = [
    new THREE.Color('#f27d72'),
    new THREE.Color('#fff9ee'),
    new THREE.Color('#70c1e3'),
    new THREE.Color('#fff9ee'),
    new THREE.Color('#f8d568'),
    new THREE.Color('#fff9ee'),
  ];
  const capColor = new THREE.Color('#fffdf8');

  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    let c: THREE.Color;
    if (Math.abs(cy) > radius * 0.86) {
      c = capColor;
    } else {
      const angle = (Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2);
      const panel = Math.floor(angle * 6) % 6;
      c = panelColors[panel]!;
    }
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = c.r;
      colors[(i + k) * 3 + 1] = c.g;
      colors[(i + k) * 3 + 2] = c.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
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

function createSpeciesBatch(
  name: string,
  geos: QuadrupedGeometries,
  count: number,
  toonMat: THREE.Material,
  outlineMat: THREE.Material,
): SpeciesBatch {
  const make = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, suffix: string, castShadow: boolean) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.name = `${name}-${suffix}`;
    m.castShadow = castShadow;
    m.receiveShadow = castShadow;
    // El ganado puede huir o salir volando de su potrero: lo descarta `cull` según dónde está.
    m.frustumCulled = false;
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

interface CullGroup {
  readonly meshes: readonly THREE.Object3D[];
  /** Posiciones de sus instancias (vivas: el ganado y las pelotas se mueven). */
  readonly units: readonly { x: number; y: number; z: number }[];
}

/** Margen alrededor de cada instancia para su cuerpo, su sombra y el movimiento de un cuadro (m). */
const CULL_MARGIN = 2;

/** ¿Hay alguna instancia en pantalla? Una sola envolvente no sirve: los grupos están repartidos por el mapa. */
export function anyInView(frustum: THREE.Frustum, units: CullGroup['units']): boolean {
  const sphere = new THREE.Sphere(new THREE.Vector3(), CULL_MARGIN);
  return units.some((u) => {
    sphere.center.set(u.x, u.y, u.z);
    if (frustum.intersectsSphere(sphere)) return true;
    // Si va volando, su sombra sigue en el suelo.
    sphere.center.y = 0;
    return frustum.intersectsSphere(sphere);
  });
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
  private readonly cullGroups: CullGroup[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly livestockSlots: LivestockSlot[] = [];
  private readonly livestockClusters: LivestockCluster[] = [];
  private readonly wheatMesh: THREE.InstancedMesh | null = null;
  private readonly wheatSpots: WheatSpot[] = [];
  private readonly waveChunks: WaveChunk[] = [];
  private readonly buoyMesh: THREE.InstancedMesh | null = null;
  private readonly buoyOutlineMesh: THREE.InstancedMesh | null = null;
  private readonly buoySpots: { x: number; z: number; phase: number }[] = [];
  private readonly shoreFoam: THREE.Mesh | null = null;
  private readonly shoreFoamBaseZ: number = 0;
  private readonly beachVolleyball: BeachVolleyballSystem | undefined;
  private readonly beachBallMesh: THREE.InstancedMesh | null = null;
  private readonly beachBallOutlineMesh: THREE.InstancedMesh | null = null;
  private readonly beachBallShadowMesh: THREE.InstancedMesh | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpRoot = new THREE.Matrix4();
  private readonly tmpLocal = new THREE.Matrix4();
  private readonly tmpOut = new THREE.Matrix4();
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpColor = new THREE.Color();
  private readonly rng: () => number;
  private time = 0;

  constructor(layout: CityLayout, livestock?: LivestockSystem, beachVolleyball?: BeachVolleyballSystem) {
    this.root.name = 'world-props';
    this.beachVolleyball = beachVolleyball;
    this.rng = mulberry32(layout.grid.seed * 3137 + 91);

    // Materiales compartidos
    const woodMat = toonMaterial(PALETTE.benchWood);
    const sailMat = toonMaterial(PALETTE.trim);
    const waveMat = toonMaterial(PALETTE.oceanFoam);
    const farmToonMat = vertexToonMaterial();
    const outlineMat = createLivestockOutlineMaterial(0.014);

    // 1. Aspas giratorias detalladas para cada molino (celosía de madera + velas crema)
    const armGeo = new THREE.BoxGeometry(0.14, 2.38, 0.09);
    const barGeo = new THREE.BoxGeometry(0.62, 0.06, 0.05);
    const clothGeo = new THREE.BoxGeometry(0.56, 1.72, 0.045);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.28, 10);
    hubGeo.rotateX(Math.PI / 2);
    const darkWoodMat = toonMaterial(PALETTE.woodDark);
    const brassMat = toonMaterial(PALETTE.brassGold);
    const capGeo = new THREE.SphereGeometry(0.14, 8, 6);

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
      rotor.add(new THREE.Mesh(hubGeo, darkWoodMat));
      const cap = new THREE.Mesh(capGeo, brassMat);
      cap.position.z = 0.14;
      rotor.add(cap);
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Group();
        blade.rotation.z = (i * Math.PI) / 2;
        const arm = new THREE.Mesh(armGeo, darkWoodMat);
        arm.position.y = 1.18;
        const cloth = new THREE.Mesh(clothGeo, sailMat);
        cloth.position.set(0.29, 1.38, 0.02);
        blade.add(arm, cloth);
        for (const ry of [0.68, 1.14, 1.6, 2.06]) {
          const bar = new THREE.Mesh(barGeo, woodMat);
          bar.position.set(0.28, ry, 0.03);
          blade.add(bar);
        }
        rotor.add(blade);
      }
      this.root.add(rotor);
      this.rotors.push(rotor);
    }

    // 2. Ganado chibi cuadrúpedo (vacas y ovejas) sincronizado con `LivestockSystem`
    const clusterCounts = [
      { cow: 0, sheep: 0, total: 0 },
      { cow: 0, sheep: 0, total: 0 },
    ];
    for (const unit of livestock?.animals ?? []) {
      const clusterIndex = unit.homeX < -30 ? 0 : 1;
      const counts = clusterCounts[clusterIndex]!;
      const speciesIndex = unit.species === 'cow' ? counts.cow++ : counts.sheep++;
      const shadowIndex = counts.total++;
      this.livestockSlots.push({ unit, clusterIndex, speciesIndex, shadowIndex });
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

    for (let c = 0; c < clusterCounts.length; c++) {
      const counts = clusterCounts[c]!;
      let cowBatch: SpeciesBatch | null = null;
      let sheepBatch: SpeciesBatch | null = null;
      let shadowMesh: THREE.InstancedMesh | null = null;
      if (counts.cow > 0) {
        cowBatch = createSpeciesBatch(`livestock-cow-${c}`, cowGeos, counts.cow, farmToonMat, outlineMat);
        this.addBatch(cowBatch);
      }
      if (counts.sheep > 0) {
        sheepBatch = createSpeciesBatch(`livestock-sheep-${c}`, sheepGeos, counts.sheep, farmToonMat, outlineMat);
        this.addBatch(sheepBatch);
      }
      if (counts.total > 0) {
        shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, counts.total);
        shadowMesh.name = `livestock-shadows-${c}`;
        shadowMesh.renderOrder = 1;
        shadowMesh.frustumCulled = false;
        this.root.add(shadowMesh);
      }
      this.livestockClusters.push({ cowBatch, sheepBatch, shadowMesh });
      this.cullGroups.push({
        meshes: [...Object.values(cowBatch ?? {}), ...Object.values(sheepBatch ?? {}), ...(shadowMesh ? [shadowMesh] : [])],
        units: this.livestockSlots.filter((s) => s.clusterIndex === c).map((s) => s.unit),
      });
    }
    if (this.livestockSlots.length > 0) this.syncLivestockMeshes();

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
      this.cullGroups.push({ meshes: [mesh], units: this.wheatSpots });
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
        mesh.renderOrder = 4;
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

    // 4b. Fondo marino con desnivel progresivo, espuma de orilla y boyas del límite del mar
    const sea = computeSeaProfile(layout.grid);
    if (sea) {
      this.root.add(buildSeabedMesh(sea, farmToonMat));

      const width = sea.maxX - sea.minX;
      const midX = (sea.minX + sea.maxX) / 2;
      // Espuma suave en la línea donde el agua toca la arena inclinada (y ≈ SEA_SURFACE_Y).
      const foamGeo = new THREE.PlaneGeometry(width, 0.75);
      foamGeo.rotateX(-Math.PI / 2);
      const foam = new THREE.Mesh(foamGeo, waveMat);
      foam.name = 'sea-shore-foam';
      foam.renderOrder = 4;
      this.shoreFoamBaseZ = sea.shoreZ + 0.78;
      foam.position.set(midX, SEA_SURFACE_Y + 0.012, this.shoreFoamBaseZ);
      this.shoreFoam = foam;
      this.root.add(foam);

      // Cuerda flotante y boyas rojas marcando el límite hasta donde se puede entrar.
      const ropeGeo = new THREE.CylinderGeometry(0.03, 0.03, width, 6);
      ropeGeo.rotateZ(Math.PI / 2);
      const rope = new THREE.Mesh(ropeGeo, toonMaterial(PALETTE.trim));
      rope.name = 'sea-limit-rope';
      rope.position.set(midX, SEA_SURFACE_Y + 0.03, sea.limitZ);
      this.root.add(rope);

      const buoyStep = 6;
      for (let bx = sea.minX + 3; bx <= sea.maxX - 3; bx += buoyStep) {
        this.buoySpots.push({ x: bx, z: sea.limitZ, phase: bx * 0.35 });
      }
      if (this.buoySpots.length > 0) {
        const buoyGeo = buildBuoyGeometry(0.22);
        const bMesh = new THREE.InstancedMesh(buoyGeo, farmToonMat, this.buoySpots.length);
        bMesh.name = 'sea-limit-buoys';
        bMesh.castShadow = true;
        this.buoyMesh = bMesh;

        const buoyOutlineGeo = new THREE.SphereGeometry(0.22, 12, 8);
        const bOutline = new THREE.InstancedMesh(buoyOutlineGeo, outlineMat, this.buoySpots.length);
        bOutline.name = 'sea-limit-buoys-outline';
        this.buoyOutlineMesh = bOutline;
        this.cullGroups.push({ meshes: [bMesh, bOutline], units: this.buoySpots.map((b) => ({ x: b.x, y: SEA_SURFACE_Y, z: b.z })) });

        this.root.add(bMesh, bOutline);
        this.updateWaves();
        for (const m of [bMesh, bOutline]) {
          m.computeBoundingBox();
          if (m.boundingBox) {
            m.boundingBox.expandByVector(new THREE.Vector3(0.5, 0.5, 0.5));
            m.boundingSphere = m.boundingBox.getBoundingSphere(new THREE.Sphere());
          }
        }
      }
    }

    // 5. Pelotas de playa y vóley playa (instanciadas con contorno marrón y sombra en la arena)
    const ballCount = beachVolleyball?.balls.length ?? 0;
    if (ballCount > 0) {
      const ballGeo = buildBeachBallGeometry(BEACH_BALL_RADIUS);
      const ballMesh = new THREE.InstancedMesh(ballGeo, farmToonMat, ballCount);
      ballMesh.name = 'beach-balls';
      ballMesh.frustumCulled = false;
      ballMesh.receiveShadow = true;
      this.beachBallMesh = ballMesh;

      const ballOutlineGeo = new THREE.SphereGeometry(BEACH_BALL_RADIUS, 16, 10);
      const ballOutline = new THREE.InstancedMesh(ballOutlineGeo, outlineMat, ballCount);
      ballOutline.name = 'beach-balls-outline';
      ballOutline.frustumCulled = false;
      this.beachBallOutlineMesh = ballOutline;

      const ballShadow = new THREE.InstancedMesh(shadowGeo, shadowMat, ballCount);
      ballShadow.name = 'beach-balls-shadow';
      ballShadow.renderOrder = 1;
      ballShadow.frustumCulled = false;
      this.beachBallShadowMesh = ballShadow;

      this.root.add(ballMesh, ballOutline, ballShadow);
      this.cullGroups.push({ meshes: [ballMesh, ballOutline, ballShadow], units: beachVolleyball!.balls });
      this.syncBeachBalls();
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
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.cullGroups.push({ meshes: [mesh], units: items });
  }

  /** Cantidad de animales de ganado en la granja. */
  get livestockCount(): number {
    return this.livestockSlots.length;
  }

  /** Oculta los grupos que no se ven desde `camera` (cada malla visible es una draw call). */
  cull(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.tmpOut.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const g of this.cullGroups) {
      const visible = anyInView(this.frustum, g.units);
      for (const m of g.meshes) m.visible = visible;
    }
  }

  update(dt: number): void {
    this.time += dt;
    // Rotación suave de las aspas de molino
    for (let i = 0; i < this.rotors.length; i++) {
      this.rotors[i]!.rotation.z -= dt * (0.85 + (i % 2) * 0.18);
    }

    if (this.livestockSlots.length > 0) this.syncLivestockMeshes();
    if (this.beachBallMesh) this.syncBeachBalls();
    this.updateWheat();
    this.updateWaves();
  }

  private syncBeachBalls(): void {
    const balls = this.beachVolleyball?.balls;
    if (!balls || !this.beachBallMesh || !this.beachBallOutlineMesh || !this.beachBallShadowMesh) return;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!;
      this.tmpPos.set(b.x, b.y, b.z);
      this.tmpEuler.set(b.rotX, b.rotY, b.rotZ, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(1);
      this.tmpOut.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.beachBallMesh.setMatrixAt(i, this.tmpOut);
      this.beachBallOutlineMesh.setMatrixAt(i, this.tmpOut);

      const alt = Math.max(0, b.y - (CURB + b.radius));
      const shadowScale = (0.62 / (1 + alt * 0.45));
      this.tmpPos.set(b.x, CURB + 0.018, b.z);
      this.tmpQuat.identity();
      this.tmpScale.set(shadowScale, 1, shadowScale);
      this.tmpOut.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.beachBallShadowMesh.setMatrixAt(i, this.tmpOut);
    }
    this.beachBallMesh.instanceMatrix.needsUpdate = true;
    this.beachBallOutlineMesh.instanceMatrix.needsUpdate = true;
    this.beachBallShadowMesh.instanceMatrix.needsUpdate = true;
  }

  /** Partes sueltas de una vaca u oveja en su lugar actual, para que salgan volando en un choque. */
  livestockPieces(a: LivestockUnit): BodyPiece[] {
    const slot = this.livestockSlots.find((s) => s.unit === a);
    const cluster = slot && this.livestockClusters[slot.clusterIndex];
    const batch = a.species === 'cow' ? cluster?.cowBatch : cluster?.sheepBatch;
    if (!batch) return [];
    const rig = SPECIES_RIG[a.species];
    const base = new THREE.Matrix4().compose(
      new THREE.Vector3(a.x, a.y, a.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw),
      new THREE.Vector3().setScalar(a.scale),
    );
    const piece = (mesh: THREE.InstancedMesh, [x, y, z]: readonly [number, number, number]) =>
      makePiece(mesh.geometry, mesh.material as THREE.Material, null, base.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)));
    return [piece(batch.body, [0, 0, 0]), piece(batch.head, rig.headOffset), ...rig.legs.map((l) => piece(batch.leg, l))];
  }

  private syncLivestockMeshes(): void {
    const unitScale = this.tmpScale;
    for (const slot of this.livestockSlots) {
      const a = slot.unit;
      const cluster = this.livestockClusters[slot.clusterIndex];
      const batch = a.species === 'cow' ? cluster?.cowBatch : cluster?.sheepBatch;
      if (!cluster || !batch) continue;

      if (a.gone) {
        batch.body.setMatrixAt(slot.speciesIndex, this.zeroMat);
        batch.bodyOutline.setMatrixAt(slot.speciesIndex, this.zeroMat);
        batch.head.setMatrixAt(slot.speciesIndex, this.zeroMat);
        batch.headOutline.setMatrixAt(slot.speciesIndex, this.zeroMat);
        batch.tail.setMatrixAt(slot.speciesIndex, this.zeroMat);
        for (let li = 0; li < 4; li++) {
          const idx = slot.speciesIndex * 4 + li;
          batch.leg.setMatrixAt(idx, this.zeroMat);
          batch.legOutline.setMatrixAt(idx, this.zeroMat);
        }
        if (cluster.shadowMesh) cluster.shadowMesh.setMatrixAt(slot.shadowIndex, this.zeroMat);
        continue;
      }

      const rig = SPECIES_RIG[a.species];
      let bob = Math.abs(Math.sin(a.walkPhase)) * 0.035 * a.strideBlend;
      let pitch = 0;
      let roll = Math.sin(a.walkPhase) * 0.035 * a.strideBlend;
      let sx = a.scale;
      let sy = a.scale;
      let sz = a.scale;
      let yOff = 0;

      if (a.reaction === 'hop') {
        const u = 1 - Math.max(0, a.reactTimer) / HOP_TIME;
        bob = Math.sin(u * Math.PI) * 0.34;
      } else if (a.reaction === 'scared') {
        roll = Math.sin(this.time * 28 + a.phase) * 0.09;
      } else if (a.reaction === 'dizzy' || a.reaction === 'wounded_hit') {
        roll = Math.sin(this.time * 16 + a.phase) * 0.22;
        pitch = Math.cos(this.time * 12 + a.phase) * 0.12;
      } else if (a.reaction === 'knocked' || a.reaction === 'downed') {
        roll = Math.PI / 2;
        yOff = 0.24 * a.scale;
        bob = 0;
        if (a.reaction === 'downed' && a.reactTimer < WOUND.fadeOutTime) {
          const k = Math.max(0, a.reactTimer / WOUND.fadeOutTime);
          sx *= k;
          sy *= k;
          sz *= k;
        }
      } else if (a.reaction === 'getup') {
        const u = Math.max(0, Math.min(1, a.reactTimer / KO.getupTime));
        roll = (Math.PI / 2) * u;
        yOff = 0.24 * a.scale * u;
        bob = 0;
      } else if (a.reaction === 'squashed') {
        sy = a.scale * 0.14;
        sx = a.scale * 1.32;
        sz = a.scale * 1.25;
        yOff = 0.02;
        bob = 0;
        if (a.reactTimer < RUN_OVER.squashedFadeOut) {
          const k = Math.max(0, a.reactTimer / RUN_OVER.squashedFadeOut);
          sx *= k;
          sy *= k;
          sz *= k;
        }
      } else if (a.reaction === 'hood' || a.reaction === 'airborne') {
        pitch = a.animTime * 6.5;
        roll = a.animTime * 4.2;
        bob = 0;
      } else if (a.reaction === 'poof') {
        const k = Math.max(0, a.reactTimer / KO.poofTime);
        sx *= k;
        sy *= k;
        sz *= k;
        roll = Math.PI / 2;
        yOff = 0.24 * a.scale * k;
        bob = 0;
      }

      // Matriz raíz del animal
      this.tmpPos.set(a.x, a.y + bob + yOff, a.z);
      this.tmpEuler.set(pitch, a.yaw, roll, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      unitScale.set(sx, sy, sz);
      this.tmpRoot.compose(this.tmpPos, this.tmpQuat, unitScale);

      // Tinte de daño / destello rojo
      if (a.hitFlash > 0.02) {
        this.tmpColor.setRGB(1, 1 - a.hitFlash * 0.65, 1 - a.hitFlash * 0.65);
      } else if (a.wounded) {
        this.tmpColor.setRGB(0.95, 0.78, 0.78);
      } else {
        this.tmpColor.setRGB(1, 1, 1);
      }

      batch.body.setMatrixAt(slot.speciesIndex, this.tmpRoot);
      batch.body.setColorAt(slot.speciesIndex, this.tmpColor);
      batch.bodyOutline.setMatrixAt(slot.speciesIndex, this.tmpRoot);

      // Cabeza articulada (cabeceo suave al caminar + agachada al pastar)
      const [hx, hy, hz] = rig.headOffset;
      const walkNod = Math.sin(a.walkPhase * 2) * 0.04 * a.strideBlend;
      const lookYaw = a.activity === 'graze' && a.reaction === 'none' ? Math.sin(this.time * 1.1 + a.phase) * 0.14 : 0;
      this.tmpPos.set(hx, hy, hz);
      this.tmpEuler.set(a.headPitch + walkNod, lookYaw, 0, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      unitScale.set(1, 1, 1);
      this.tmpLocal.compose(this.tmpPos, this.tmpQuat, unitScale);
      this.tmpOut.multiplyMatrices(this.tmpRoot, this.tmpLocal);
      batch.head.setMatrixAt(slot.speciesIndex, this.tmpOut);
      batch.head.setColorAt(slot.speciesIndex, this.tmpColor);
      batch.headOutline.setMatrixAt(slot.speciesIndex, this.tmpOut);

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
        const idx = slot.speciesIndex * 4 + li;
        batch.leg.setMatrixAt(idx, this.tmpOut);
        batch.leg.setColorAt(idx, this.tmpColor);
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
      batch.tail.setMatrixAt(slot.speciesIndex, this.tmpOut);
      batch.tail.setColorAt(slot.speciesIndex, this.tmpColor);

      // Sombra suave bajo el animal (se encoge si vuela alto o al desvanecerse)
      if (cluster.shadowMesh) {
        const [sw, sd] = rig.shadowScale;
        const altitude = Math.max(0, a.y - a.groundY);
        const altScale = Math.max(0.35, 1 - altitude * 0.22);
        const fadeScale = sx / a.scale;
        this.tmpPos.set(a.x, CURB + 0.015, a.z);
        this.tmpEuler.set(0, a.yaw, 0, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        unitScale.set(sw * a.scale * altScale * fadeScale, 1, sd * a.scale * altScale * fadeScale);
        this.tmpOut.compose(this.tmpPos, this.tmpQuat, unitScale);
        cluster.shadowMesh.setMatrixAt(slot.shadowIndex, this.tmpOut);
      }
    }

    for (const cluster of this.livestockClusters) {
      for (const batch of [cluster.cowBatch, cluster.sheepBatch]) {
        if (!batch) continue;
        batch.body.instanceMatrix.needsUpdate = true;
        if (batch.body.instanceColor) batch.body.instanceColor.needsUpdate = true;
        batch.bodyOutline.instanceMatrix.needsUpdate = true;
        batch.head.instanceMatrix.needsUpdate = true;
        if (batch.head.instanceColor) batch.head.instanceColor.needsUpdate = true;
        batch.headOutline.instanceMatrix.needsUpdate = true;
        batch.leg.instanceMatrix.needsUpdate = true;
        if (batch.leg.instanceColor) batch.leg.instanceColor.needsUpdate = true;
        batch.legOutline.instanceMatrix.needsUpdate = true;
        batch.tail.instanceMatrix.needsUpdate = true;
        if (batch.tail.instanceColor) batch.tail.instanceColor.needsUpdate = true;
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
        this.dummy.position.set(w.x + wave * 0.35, SEA_SURFACE_Y + 0.015, w.z + Math.cos(this.time * 1.2 + w.phase) * 0.18);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(0.85 + wave * 0.2, 1, 1);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.shoreFoam) {
      this.shoreFoam.position.z = this.shoreFoamBaseZ + Math.sin(this.time * 1.3) * 0.22;
    }
    if (this.buoyMesh) {
      for (let i = 0; i < this.buoySpots.length; i++) {
        const b = this.buoySpots[i]!;
        const bob = Math.sin(this.time * 2.1 + b.phase) * 0.045;
        const tilt = Math.cos(this.time * 1.7 + b.phase) * 0.14;
        this.dummy.position.set(b.x, SEA_SURFACE_Y + 0.06 + bob, b.z);
        this.dummy.rotation.set(tilt, 0, tilt * 0.7);
        this.dummy.scale.set(1, 1.15, 1);
        this.dummy.updateMatrix();
        this.buoyMesh.setMatrixAt(i, this.dummy.matrix);
        if (this.buoyOutlineMesh) this.buoyOutlineMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.buoyMesh.instanceMatrix.needsUpdate = true;
      if (this.buoyOutlineMesh) this.buoyOutlineMesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Construye la malla continua del fondo marino con desnivel progresivo y degradé de arena a mar profundo. */
function buildSeabedMesh(sea: SeaProfile, mat: THREE.Material): THREE.Mesh {
  const palette = ['#f4dfb6', '#dfc798', '#8ec2be', '#4e92a3', '#377185'];
  const stops = sea.stops;
  const cols = 12;
  const rows = stops.length;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const c = new THREE.Color();

  for (let r = 0; r < rows; r++) {
    const s = stops[r]!;
    const z = sea.shoreZ + s.distance;
    const y = s.y;
    const hex = palette[Math.min(r, palette.length - 1)]!;
    c.set(hex);
    for (let i = 0; i <= cols; i++) {
      const t = i / cols;
      const x = sea.minX + (sea.maxX - sea.minX) * t;
      positions.push(x, y, z);
      colors.push(c.r, c.g, c.b);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < cols; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sea-seabed';
  mesh.receiveShadow = true;
  return mesh;
}
