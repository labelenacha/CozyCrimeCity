import * as THREE from 'three';
import { GREYBOX_BLOCKS, GREYBOX_RAMPS, GREYBOX_STAIRS, GROUND_SIZE, rampTransform, stairsBlocks } from '../world/greybox';
import { toonMaterial } from './materials';
import { PALETTE } from './palette';

/** Límite de densidad de píxeles: requisito de rendimiento móvil (CLAUDE.md §4). */
export const MAX_PIXEL_RATIO = 1.5;

export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

export interface Stage {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** Mueve la sombra con el jugador: solo se calculan sombras cerca de la cámara. */
  followShadow(target: THREE.Vector3): void;
}

export function createStage(): Stage {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = new THREE.Fog(PALETTE.sky, 70, 120);

  scene.add(new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 1.6));

  const sun = new THREE.DirectionalLight(PALETTE.sun, 2.2);
  const sunOffset = new THREE.Vector3(-12, 22, 8);
  sun.position.copy(sunOffset);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const s = 18;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 60 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  addGreybox(scene);

  return {
    scene,
    sun,
    followShadow(target) {
      sun.target.position.copy(target);
      sun.position.copy(target).add(sunOffset);
    },
  };
}

function addGreybox(scene: THREE.Scene): void {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), toonMaterial(PALETTE.grass));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const plaza = new THREE.Mesh(new THREE.CircleGeometry(5, 40), toonMaterial(PALETTE.plaza));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.01;
  plaza.receiveShadow = true;
  scene.add(plaza);

  for (const [w, d, x, z] of [
    [GROUND_SIZE, 2.5, 0, 0],
    [2.5, GROUND_SIZE, 0, 0],
  ] as const) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(w, d), toonMaterial(PALETTE.path));
    path.rotation.x = -Math.PI / 2;
    path.position.set(x, 0.005, z);
    path.receiveShadow = true;
    scene.add(path);
  }

  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const b of [...GREYBOX_BLOCKS, ...GREYBOX_STAIRS.flatMap(stairsBlocks)]) {
    const mesh = new THREE.Mesh(box, toonMaterial(b.color));
    mesh.scale.set(b.width, b.height, b.depth);
    mesh.position.set(b.x, (b.y ?? 0) + b.height / 2, b.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  for (const r of GREYBOX_RAMPS) {
    const t = rampTransform(r);
    const mesh = new THREE.Mesh(box, toonMaterial(r.color));
    mesh.scale.set(t.halfExtents.x * 2, t.halfExtents.y * 2, t.halfExtents.z * 2);
    mesh.position.set(t.center.x, t.center.y, t.center.z);
    mesh.quaternion.set(t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
