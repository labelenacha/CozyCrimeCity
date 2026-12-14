import * as THREE from 'three';

/** Rampa de 3 tonos compartida: sombreado toon suave para todo el mundo. */
let gradient: THREE.DataTexture | null = null;

export function toonGradient(): THREE.DataTexture {
  if (gradient) return gradient;
  const steps = new Uint8Array([150, 210, 255]);
  const tex = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  gradient = tex;
  return tex;
}

const cache = new Map<string, THREE.MeshToonMaterial>();

/** Material toon por color, reutilizado para no multiplicar materiales. */
export function toonMaterial(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  const key = new THREE.Color(color).getHexString();
  let mat = cache.get(key);
  if (!mat) {
    mat = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() });
    cache.set(key, mat);
  }
  return mat;
}
