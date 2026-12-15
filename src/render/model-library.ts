import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PieceId } from '../world/city/types';
import { CITY_PIECES } from '../data/city-pieces';
import { greyboxParts, type PiecePart } from './city-greybox';
import { toonGradient } from './materials';

export type { PiecePart } from './city-greybox';

/** Lo mínimo que se pide a un cargador de glTF (permite inyectar uno falso en los tests). */
export interface SceneLoader {
  loadAsync(url: string): Promise<{ scene: THREE.Object3D }>;
}

function toToon(mat: THREE.Material): THREE.Material {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
  const toon = new THREE.MeshToonMaterial({ color: mat.color, gradientMap: toonGradient() });
  if (mat.map) toon.map = mat.map;
  return toon;
}

/**
 * Convierte una escena glTF en partes: hornea la matriz de mundo de cada malla en su geometría,
 * pasa los materiales PBR a toon y une las mallas que comparten material y `tint`
 * (`tint` = el nombre de la malla termina en `_tint`).
 */
export function partsFromScene(scene: THREE.Object3D): PiecePart[] {
  scene.updateMatrixWorld(true);
  const materials = new Map<THREE.Material, THREE.Material>();
  const groups = new Map<string, { material: THREE.Material; tint: boolean; geos: THREE.BufferGeometry[] }>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!src) return;
    let material = materials.get(src);
    if (!material) {
      material = toToon(src);
      materials.set(src, material);
    }
    const geometry = o.geometry.clone();
    geometry.applyMatrix4(o.matrixWorld);
    const tint = o.name.endsWith('_tint');
    // Solo se unen geometrías con los mismos atributos e indexado.
    const sig = `${Object.keys(geometry.attributes).sort().join(',')}|${geometry.index ? 'i' : 'n'}`;
    const key = `${material.uuid}|${tint}|${sig}`;
    let g = groups.get(key);
    if (!g) {
      g = { material, tint, geos: [] };
      groups.set(key, g);
    }
    g.geos.push(geometry);
  });
  const parts: PiecePart[] = [];
  for (const g of groups.values()) {
    const geometry = g.geos.length === 1 ? g.geos[0]! : mergeGeometries(g.geos, false);
    if (geometry) parts.push({ geometry, material: g.material, tint: g.tint });
  }
  return parts;
}

/**
 * Carga los `.glb` de las piezas (con caché). Sin `model` usa el greybox directamente; si el
 * modelo declarado falta o viene vacío, avisa y cae al greybox.
 */
export class ModelLibrary {
  private readonly cache = new Map<PieceId, Promise<PiecePart[]>>();
  private readonly loader: SceneLoader;
  private readonly base: string;

  constructor(baseUrl: string, loader?: SceneLoader) {
    this.base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.loader = loader ?? new GLTFLoader();
  }

  load(id: PieceId): Promise<PiecePart[]> {
    let p = this.cache.get(id);
    if (!p) {
      p = this.fetch(id);
      this.cache.set(id, p);
    }
    return p;
  }

  private async fetch(id: PieceId): Promise<PiecePart[]> {
    const model = CITY_PIECES[id].model;
    // Pieza greybox a propósito: ni petición ni aviso.
    if (!model) return greyboxParts(id);
    try {
      const gltf = await this.loader.loadAsync(this.base + model);
      const parts = partsFromScene(gltf.scene);
      if (parts.length > 0) return parts;
      console.warn(`ModelLibrary: ${id} no tiene mallas; se usa el greybox.`);
    } catch (err) {
      console.warn(`ModelLibrary: no se pudo cargar ${id} (${String(err)}); se usa el greybox.`);
    }
    return greyboxParts(id);
  }
}
