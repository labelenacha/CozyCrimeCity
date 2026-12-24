import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BodyModel, PART_IDS } from '../../src/render/body-parts';

const DIR = 'public/models/characters/';

async function load(file: string): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  // Sin DOM no se decodifican texturas: basta con la malla y el esqueleto.
  loader.register(() => ({ name: 'no-textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }) as never);
  const b = readFileSync(DIR + file);
  return (await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '')).scene;
}

describe('BodyModel', () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.glb') && f !== 'cat.glb')) {
    it(`${file}: se corta en todas las partes sin perder triángulos`, async () => {
      const scene = await load(file);
      const height = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).y;
      const model = new BodyModel(scene, 1 / height);
      let total = 0;
      for (const id of PART_IDS) {
        const part = model.parts.get(id)!;
        expect(part.index.length, id).toBeGreaterThan(30);
        if (id !== 'torso') expect(part.stump, id).not.toBeNull();
        total += part.index.length;
      }
      expect(model.geometryWithout(new Set()).index!.count).toBe(total);
      expect(model.geometryWithout(new Set(['leg_l'])).index!.count).toBe(total - model.parts.get('leg_l')!.index.length);
      // La izquierda del personaje queda en +X (el respaldo greybox asume lo mismo).
      const mid = (id: 'arm_l' | 'arm_r') => model.parts.get(id)!.geometry.boundingBox!.getCenter(new THREE.Vector3()).x;
      expect(mid('arm_l')).toBeGreaterThan(mid('arm_r'));
      expect(model.placeMark('torso', 0, 0.3, 0.1)).not.toBeNull();
    });
  }
});
