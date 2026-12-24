import * as THREE from 'three';
import { toonMaterial } from './materials';
import { PALETTE } from './palette';

/** Lado de la base de pasto que rodea el barrio (m). */
export const GRASS_SIZE = 280;

/** Límite de densidad de píxeles: requisito de rendimiento móvil (CLAUDE.md §4). */
export const MAX_PIXEL_RATIO = 1.5;

export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

export interface Stage {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** Mueve la sombra con el jugador: solo se calculan sombras cerca de la cámara. */
  followShadow(target: THREE.Vector3): void;
}

export function createStage(seaShoreZ?: number): Stage {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = new THREE.Fog(PALETTE.sky, 70, 120);

  scene.add(new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.6));

  const sun = new THREE.DirectionalLight(PALETTE.sun, 2.2);
  const sunOffset = new THREE.Vector3(-12, 22, 8);
  sun.position.copy(sunOffset);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  // ±14 m cubre la vista (9 m de alto ≈ 16 × 16 m de suelo) con texeles de ~2,7 cm. El normalBias
  // de 0,05 quita el acné en las paredes de las casas sin despegar las sombras de su base.
  const s = 14;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 60 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  addGrass(scene, seaShoreZ);

  return {
    scene,
    sun,
    followShadow(target) {
      sun.target.position.copy(target);
      sun.position.copy(target).add(sunOffset);
    },
  };
}

/**
 * Base de pasto alrededor de la maqueta: un solo plano apenas bajo y = 0 para no pelear en
 * profundidad con las losas de los lotes (su colisión es el suelo de `buildCityColliders`).
 * Si el mapa tiene mar en `seaShoreZ`, el pasto termina en la orilla y al sur se dibuja un
 * fondo oceánico profundo para que no traspase el agua translúcida ni el desnivel del fondo marino.
 */
function addGrass(scene: THREE.Scene, seaShoreZ?: number): void {
  if (seaShoreZ === undefined) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(GRASS_SIZE, GRASS_SIZE), toonMaterial(PALETTE.grass));
    ground.name = 'grass';
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    scene.add(ground);
    return;
  }

  const half = GRASS_SIZE / 2;
  const northDepth = Math.max(10, seaShoreZ + half);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GRASS_SIZE, northDepth), toonMaterial(PALETTE.grass));
  ground.name = 'grass';
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.01, seaShoreZ - northDepth / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  const southDepth = Math.max(10, half - seaShoreZ);
  const deepSea = new THREE.Mesh(new THREE.PlaneGeometry(GRASS_SIZE, southDepth), toonMaterial('#3b788c'));
  deepSea.name = 'deep-sea-base';
  deepSea.rotation.x = -Math.PI / 2;
  deepSea.position.set(0, -1.12, seaShoreZ + southDepth / 2);
  deepSea.receiveShadow = true;
  scene.add(deepSea);
}
