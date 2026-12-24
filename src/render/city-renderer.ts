import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_PIECES } from '../data/city-pieces';
import type { CityLayout, PieceId, PieceInstance } from '../world/city/types';
import type { ModelLibrary, PiecePart } from './model-library';

const UP = new THREE.Vector3(0, 1, 0);
/** Mismo contorno marrón cálido que usan los personajes, animales y vehículos del juego. */
const BUILDING_OUTLINE_COLOR = '#502817';
const BUILDING_OUTLINE_WIDTH = 0.022;
const PROP_OUTLINE_WIDTH = 0.012;

function createOutlineMaterial(width: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: BUILDING_OUTLINE_COLOR, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;',
      );
  };
  return mat;
}

let buildingOutlineMat: THREE.MeshBasicMaterial | null = null;
let propOutlineMat: THREE.MeshBasicMaterial | null = null;
function sharedOutlineMaterial(mode: true | 'prop'): THREE.MeshBasicMaterial {
  if (mode === 'prop') {
    if (!propOutlineMat) propOutlineMat = createOutlineMaterial(PROP_OUTLINE_WIDTH);
    return propOutlineMat;
  }
  if (!buildingOutlineMat) buildingOutlineMat = createOutlineMaterial(BUILDING_OUTLINE_WIDTH);
  return buildingOutlineMat;
}

/**
 * Combina las geometrías de un edificio en una sola malla de contorno y promedia las normales
 * por posición compartida para que el casco invertido no se abra en aristas con bisel o 90°.
 */
function buildSmoothOutlineGeometry(parts: readonly PiecePart[]): THREE.BufferGeometry | null {
  const flat: THREE.BufferGeometry[] = [];
  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    flat.push(g);
  }
  if (flat.length === 0) return null;
  const merged = flat.length === 1 ? flat[0]! : mergeGeometries(flat, false);
  if (flat.length > 1) {
    for (const g of flat) g.dispose();
  }
  if (!merged) return null;

  const pos = merged.getAttribute('position') as THREE.BufferAttribute;
  const norm = merged.getAttribute('normal') as THREE.BufferAttribute;
  const accum = new Map<string, [number, number, number]>();
  const keys = new Array<string>(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 200)},${Math.round(pos.getY(i) * 200)},${Math.round(pos.getZ(i) * 200)}`;
    keys[i] = k;
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);
    const prev = accum.get(k);
    if (prev) {
      prev[0] += nx;
      prev[1] += ny;
      prev[2] += nz;
    } else {
      accum.set(k, [nx, ny, nz]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const sum = accum.get(keys[i]!)!;
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    norm.setXYZ(i, sum[0] / len, sum[1] / len, sum[2] / len);
  }
  norm.needsUpdate = true;
  return merged;
}

/**
 * Dibuja el barrio con una `InstancedMesh` por (pieza, parte): todas las instancias de una
 * pieza comparten geometría y material, así la ciudad entera cuesta pocas draw calls.
 * Las partes `tint` reciben el color de su variante (`tintPalette[variant % largo]`).
 */
export class CityRenderer {
  readonly root = new THREE.Group();
  /** Instancias de piezas colocadas (sin contar partes). */
  readonly instanceCount: number;
  private readonly instanceTargets = new Map<
    PieceId,
    Array<{ meshes: THREE.InstancedMesh[]; localIndex: number }>
  >();

  private constructor(instanceCount: number) {
    this.root.name = 'city';
    this.instanceCount = instanceCount;
  }

  /** Cantidad de `InstancedMesh` (≈ draw calls de la ciudad en la pasada principal). */
  get meshCount(): number {
    return this.root.children.length;
  }

  private readonly frustum = new THREE.Frustum();
  private readonly projView = new THREE.Matrix4();

  /** `InstancedMesh` de la ciudad visibles dentro del frustum de la cámara (pasada principal). */
  visibleMeshCount(camera: THREE.Camera): number {
    camera.updateMatrixWorld();
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    let n = 0;
    for (const mesh of this.root.children) {
      if (mesh.visible && this.frustum.intersectsObject(mesh)) n++;
    }
    return n;
  }

  /** Actualiza la matriz de una instancia concreta (p. ej. un farol que cae al romperse). */
  setInstanceMatrix(piece: PieceId, index: number, matrix: THREE.Matrix4): void {
    const target = this.instanceTargets.get(piece)?.[index];
    if (!target) return;
    for (const mesh of target.meshes) {
      mesh.setMatrixAt(target.localIndex, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  static async build(layout: CityLayout, lib: ModelLibrary): Promise<CityRenderer> {
    const byPiece = new Map<PieceId, PieceInstance[]>();
    for (const inst of layout.instances) {
      let list = byPiece.get(inst.piece);
      if (!list) {
        list = [];
        byPiece.set(inst.piece, list);
      }
      list.push(inst);
    }

    const city = new CityRenderer(layout.instances.length);
    const loaded = await Promise.all(
      [...byPiece].map(async ([piece, list]) => ({ piece, list, parts: await lib.load(piece) })),
    );

    const matrix = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();
    for (const { piece, list, parts } of loaded) {
      const def = CITY_PIECES[piece];
      // Franjas muy largas y angostas (p. ej. la costa de 120 m) generan esferas envolventes
      // gigantes que invaden el frustum desde zonas lejanas: dividirlas en tramos de ~30 m
      // permite que el frustum culling las descarte por completo.
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const inst of list) {
        if (inst.x < minX) minX = inst.x;
        if (inst.x > maxX) maxX = inst.x;
        if (inst.z < minZ) minZ = inst.z;
        if (inst.z > maxZ) maxZ = inst.z;
      }
      const splitStripX = maxX - minX > 40 && maxZ - minZ < 24;
      const buckets = new Map<number, Array<{ inst: PieceInstance; origIndex: number }>>();
      list.forEach((inst, origIndex) => {
        const key = splitStripX ? Math.floor((inst.x - minX) / 30) : 0;
        let b = buckets.get(key);
        if (!b) {
          b = [];
          buckets.set(key, b);
        }
        b.push({ inst, origIndex });
      });

      const targets: Array<{ meshes: THREE.InstancedMesh[]; localIndex: number }> = new Array(list.length);
      city.instanceTargets.set(piece, targets);

      const outlineGeo = def.outline ? buildSmoothOutlineGeometry(parts) : null;
      const outlineMat = outlineGeo && def.outline ? sharedOutlineMaterial(def.outline) : null;

      for (const [bKey, entries] of buckets) {
        const bucketMeshes: THREE.InstancedMesh[] = [];
        for (const [i, part] of parts.entries()) {
          const mesh = new THREE.InstancedMesh(part.geometry, part.material, entries.length);
          mesh.name = buckets.size > 1 ? `${piece}:${i}:${bKey}` : `${piece}:${i}`;
          entries.forEach(({ inst }, k) => {
            pos.set(inst.x, inst.y, inst.z);
            rot.setFromAxisAngle(UP, inst.rotY);
            mesh.setMatrixAt(k, matrix.compose(pos, rot, scale));
            if (part.tint && def.tintPalette && def.tintPalette.length > 0) {
              const hex = def.tintPalette[inst.variant % def.tintPalette.length] ?? '#ffffff';
              mesh.setColorAt(k, color.set(hex));
            }
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.castShadow = def.castShadow;
          mesh.receiveShadow = true;
          // La capa de agua se dibuja después de autos/sombras (renderOrder 3) para cubrir limpiamente
          // las ruedas y la parte inferior sumergida del vehículo.
          if (piece === 'beach_water') mesh.renderOrder = 3;
          // Límites que abarcan todas las instancias del tramo: el frustum culling funciona.
          mesh.computeBoundingBox();
          mesh.computeBoundingSphere();
          city.root.add(mesh);
          bucketMeshes.push(mesh);
        }
        if (outlineGeo && outlineMat) {
          const hull = new THREE.InstancedMesh(outlineGeo, outlineMat, entries.length);
          hull.name = buckets.size > 1 ? `${piece}:outline:${bKey}` : `${piece}:outline`;
          entries.forEach(({ inst }, k) => {
            pos.set(inst.x, inst.y, inst.z);
            rot.setFromAxisAngle(UP, inst.rotY);
            hull.setMatrixAt(k, matrix.compose(pos, rot, scale));
          });
          hull.instanceMatrix.needsUpdate = true;
          hull.castShadow = false;
          hull.receiveShadow = false;
          hull.computeBoundingBox();
          hull.computeBoundingSphere();
          city.root.add(hull);
          bucketMeshes.push(hull);
        }
        entries.forEach(({ origIndex }, k) => {
          targets[origIndex] = { meshes: bucketMeshes, localIndex: k };
        });
      }
    }
    return city;
  }
}
