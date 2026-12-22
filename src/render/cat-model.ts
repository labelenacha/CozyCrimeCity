import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AnimState } from '../systems/locomotion';
import { toonGradient } from './materials';

/** Contorno marrón del gato (casco invertido), como en la hoja de referencia. */
const OUTLINE_COLOR = '#502817';
/** Grosor del contorno en metros del modelo (antes de normalizar el alto). */
const OUTLINE_WIDTH = 0.011;

/**
 * Gato protagonista bípedo (de pie) modelado en Blender (art/blender/characters/cat_biped/ →
 * public/models/characters/cat.glb): malla redondeada low-poly con textura de colores planos, esqueleto bípedo y clips
 * idle/walk/run/jump/fall/land. Se dibuja con sombreado toon y un contorno de casco invertido.
 * El origen está en el suelo; mira hacia +Z.
 */
export class CatModel {
  readonly root = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<AnimState, THREE.AnimationAction>();
  private current: AnimState | null = null;

  /** Medidas del modelo ya escalado (m): ancho (x), alto (y) y largo (z). */
  readonly size = new THREE.Vector3();
  /** Lo que lleva en la mano (arma de fuego). */
  private held: THREE.Object3D | null = null;
  /** Posición de la mano derecha respecto de la raíz, en la pose de descanso. */
  private readonly handAnchor = new THREE.Vector3();

  private constructor(gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }, height: number) {
    this.root.add(gltf.scene);
    // Normalizar al alto pedido (el modelo ya viene en metros; esto absorbe pequeñas diferencias).
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const raw = box.getSize(new THREE.Vector3());
    const k = height / Math.max(raw.y, 1e-6);
    gltf.scene.scale.setScalar(k);
    this.size.copy(raw).multiplyScalar(k);

    let material: THREE.MeshToonMaterial | null = null;
    const outline = outlineMaterial(OUTLINE_WIDTH);
    const skinned: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const old = o.material as THREE.MeshStandardMaterial;
      if (!material) {
        const map = old.map;
        if (map) map.colorSpace = THREE.SRGBColorSpace; // colores planos: filtrado suave normal
        material = new THREE.MeshToonMaterial({ map, gradientMap: toonGradient() });
      }
      o.material = material;
      if ((old as THREE.Material) !== material) old.dispose();
      o.castShadow = false; // usa sombra blob
      if (o instanceof THREE.SkinnedMesh) skinned.push(o);
    });
    // Contorno: copia de la malla con las caras invertidas, inflada a lo largo de la normal.
    for (const mesh of skinned) {
      const hull = new THREE.SkinnedMesh(mesh.geometry, outline);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.frustumCulled = false;
      hull.name = `${mesh.name}_outline`;
      mesh.parent?.add(hull);
    }

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) {
      const name = clip.name as AnimState;
      const action = this.mixer.clipAction(clip);
      if (name === 'jump' || name === 'land') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(name, action);
    }
    this.play('idle', 0);

    // Mano derecha en la pose inicial; si el modelo no tiene mano, frente al pecho.
    const hand = gltf.scene.getObjectByName('hand_r');
    this.root.updateMatrixWorld(true);
    if (hand) this.root.worldToLocal(hand.getWorldPosition(this.handAnchor));
    else this.handAnchor.set(-0.15, height * 0.45, 0.15);
  }

  /**
   * Pone un objeto en la mano derecha, apuntando al frente (+Z de la raíz); `null` lo guarda.
   * Va colgado de la raíz y no del hueso: el eje del hueso no apunta al frente (greybox hasta el clip `shoot`).
   */
  hold(item: THREE.Object3D | null): void {
    if (this.held === item) return;
    if (this.held) this.root.remove(this.held);
    this.held = item;
    if (!item) return;
    item.position.copy(this.handAnchor).add(new THREE.Vector3(-0.04, 0.1, 0.16));
    this.root.add(item);
  }

  static async load(url: string, height: number): Promise<CatModel> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new CatModel(gltf, height);
  }

  /** Clips disponibles (para pruebas). */
  get clipNames(): string[] {
    return [...this.actions.keys()];
  }

  get currentClip(): AnimState | null {
    return this.current;
  }

  /** Cambia de clip con fundido según el estado de locomoción y ajusta el ritmo a la velocidad. */
  animate(state: AnimState, speed: number, dt: number, walkSpeed: number, runSpeed: number): void {
    if (state !== this.current) this.play(state, state === 'land' || state === 'jump' ? 0.08 : 0.18);
    const action = this.current ? this.actions.get(this.current) : undefined;
    if (action) {
      if (this.current === 'walk') action.timeScale = THREE.MathUtils.clamp(speed / walkSpeed, 0.5, 1.6);
      else if (this.current === 'run') action.timeScale = THREE.MathUtils.clamp(speed / runSpeed, 0.7, 1.4);
      else action.timeScale = 1;
    }
    this.mixer.update(dt);
  }

  private play(state: AnimState, fade: number): void {
    const next = this.actions.get(state);
    if (!next) return;
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
    this.current = state;
  }
}

/**
 * Material del contorno de casco invertido: dibuja solo las caras traseras, empujando cada vértice
 * a lo largo de su normal antes del skinning (así el contorno sigue a la animación).
 */
function outlineMaterial(width: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;');
  };
  return mat;
}
