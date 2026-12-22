import * as THREE from 'three';
import { CITY_PIECES } from '../data/city-pieces';
import type { CityLayout, PieceId, PieceInstance } from '../world/city/types';
import type { ModelLibrary } from './model-library';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Dibuja el barrio con una `InstancedMesh` por (pieza, parte): todas las instancias de una
 * pieza comparten geometría y material, así la ciudad entera cuesta pocas draw calls.
 * Las partes `tint` reciben el color de su variante (`tintPalette[variant % largo]`).
 */
export class CityRenderer {
  readonly root = new THREE.Group();
  /** Instancias de piezas colocadas (sin contar partes). */
  readonly instanceCount: number;
  private readonly meshesByPiece = new Map<PieceId, THREE.InstancedMesh[]>();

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
    const list = this.meshesByPiece.get(piece);
    if (!list) return;
    for (const mesh of list) {
      mesh.setMatrixAt(index, matrix);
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
      for (const [i, part] of parts.entries()) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        mesh.name = `${piece}:${i}`;
        list.forEach((inst, k) => {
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
        // Límites que abarcan todas las instancias: el frustum culling sigue funcionando.
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        city.root.add(mesh);
        let group = city.meshesByPiece.get(piece);
        if (!group) {
          group = [];
          city.meshesByPiece.set(piece, group);
        }
        group.push(mesh);
      }
    }
    return city;
  }
}
