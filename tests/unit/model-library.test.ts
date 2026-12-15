import { describe, expect, it, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import { greyboxParts } from '../../src/render/city-greybox';
import { ModelLibrary, partsFromScene } from '../../src/render/model-library';
import { CITY_PIECES } from '../../src/data/city-pieces';
import { HOUSE_VARIANTS } from '../../src/data/city-pieces';
import type { PieceId } from '../../src/world/city/types';

const IDS: PieceId[] = [
  'road_straight', 'road_corner', 'road_tee', 'road_cross', 'road_end',
  'lot_ground', 'plaza_floor', 'house_small', 'tree_autumn', 'street_lamp', 'bench', 'playground',
];

/** Piezas sin `.glb` a propósito: se dibujan con su greybox. */
const GREYBOX_IDS: PieceId[] = ['lot_ground', 'plaza_floor', 'bench', 'playground'];

afterEach(() => vi.restoreAllMocks());

describe('partsFromScene', () => {
  it('hornea la matriz de mundo en la geometría', () => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    m.position.x = 2;
    g.add(m);
    const parts = partsFromScene(g);
    expect(parts).toHaveLength(1);
    parts[0]!.geometry.computeBoundingBox();
    expect(parts[0]!.geometry.boundingBox!.min.x).toBeCloseTo(1.5);
    expect(parts[0]!.geometry.boundingBox!.max.x).toBeCloseTo(2.5);
    expect(parts[0]!.material).toBeInstanceOf(THREE.MeshToonMaterial);
  });

  it('marca tint con el sufijo _tint', () => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    a.name = 'walls_tint';
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 'red' }));
    b.name = 'roof';
    g.add(a, b);
    const parts = partsFromScene(g);
    expect(parts.filter((p) => p.tint)).toHaveLength(1);
    expect(parts.filter((p) => !p.tint)).toHaveLength(1);
  });
});

describe('ModelLibrary', () => {
  it('con un loader que falla devuelve greybox y solo hace warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const lib = new ModelLibrary('/', { loadAsync: () => Promise.reject(new Error('404')) });
    const parts = await lib.load('house_small');
    expect(parts.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    await lib.load('house_small');
    expect(warn).toHaveBeenCalledTimes(1); // cacheado
  });

  it('un glb sin mallas cae a greybox con warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lib = new ModelLibrary('/', { loadAsync: async () => ({ scene: new THREE.Group() }) });
    expect((await lib.load('tree_autumn')).length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('usa las mallas del glb si existen', async () => {
    const urls: string[] = [];
    const lib = new ModelLibrary('/base/', {
      loadAsync: async (url) => {
        urls.push(url);
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
        return { scene: g };
      },
    });
    const parts = await lib.load('street_lamp');
    expect(parts).toHaveLength(1);
    expect(urls[0]).toBe('/base/models/city/street_lamp.glb');
  });

  it.each(GREYBOX_IDS)('%s (greybox a propósito) no pide glb ni avisa', async (id) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loadAsync = vi.fn(() => Promise.reject(new Error('no debería pedirse')));
    const lib = new ModelLibrary('/', { loadAsync });
    expect((await lib.load(id)).length).toBeGreaterThan(0);
    expect(loadAsync).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('greyboxParts y catálogo', () => {
  it.each(IDS)('%s tiene partes', (id) => {
    expect(greyboxParts(id).length).toBeGreaterThan(0);
    expect(CITY_PIECES[id].model).toBe(GREYBOX_IDS.includes(id) ? undefined : `models/city/${id}.glb`);
  });

  it('la casa tiene paredes con tint y paleta', () => {
    expect(greyboxParts('house_small').some((p) => p.tint)).toBe(true);
    expect(CITY_PIECES.house_small.tintPalette).toHaveLength(HOUSE_VARIANTS);
  });

  it('la calle recta tiene el piso en y = 0 y veredas a 0.15', () => {
    const box = new THREE.Box3();
    for (const p of greyboxParts('road_straight')) {
      p.geometry.computeBoundingBox();
      box.union(p.geometry.boundingBox!);
    }
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(0.15);
    expect(box.max.x).toBeCloseTo(3);
  });
});
