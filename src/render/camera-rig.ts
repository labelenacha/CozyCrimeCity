import * as THREE from 'three';
import { ISO_PITCH, ISO_YAW, cameraDirection } from '../core/iso';

/**
 * Cámara ortográfica isométrica que sigue a un objetivo con suavizado exponencial.
 * El `yaw` queda en un solo lugar para poder agregar rotación en pasos de 90° si se decide.
 */
export class IsoCameraRig {
  readonly camera: THREE.OrthographicCamera;
  readonly yaw = ISO_YAW;
  private readonly pitch = ISO_PITCH;
  private readonly focus = new THREE.Vector3();
  private readonly lookOffset = new THREE.Vector3();
  private readonly targetLookOffset = new THREE.Vector3();
  private readonly shakeOffset = new THREE.Vector3();
  private readonly renderFocus = new THREE.Vector3();
  private readonly offset: THREE.Vector3;
  private targetViewHeight: number;
  private lastWidth = 1;
  private lastHeight = 1;

  constructor(
    /** Metros de mundo visibles en vertical. */
    private viewHeight = 9,
    /** Velocidad de seguimiento (1/s): más alto = más pegado al objetivo. */
    private readonly followRate = 6,
    distance = 60,
  ) {
    this.targetViewHeight = viewHeight;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const d = cameraDirection(this.yaw, this.pitch);
    this.offset = new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(distance);
    this.resize(1, 1);
  }

  /** Altura vertical visible actual en metros (para depuración/tests). */
  get currentViewHeight(): number {
    return this.viewHeight;
  }

  /** Ajusta el zoom objetivo (p. ej. más alejado al conducir un vehículo). */
  setTargetViewHeight(vh: number): void {
    this.targetViewHeight = vh;
  }

  resize(width: number, height: number): void {
    this.lastWidth = width;
    this.lastHeight = height;
    this.updateProjection();
  }

  private updateProjection(): void {
    const aspect = this.lastWidth / Math.max(this.lastHeight, 1);
    // En pantallas verticales angostas, alejar un poco para no perder contexto a los lados.
    const vh = aspect < 1 ? this.viewHeight / aspect ** 0.5 : this.viewHeight;
    this.camera.top = vh / 2;
    this.camera.bottom = -vh / 2;
    this.camera.left = (-vh * aspect) / 2;
    this.camera.right = (vh * aspect) / 2;
    this.camera.updateProjectionMatrix();
  }

  /** Desplazamiento de cámara hacia el punto de mira (look-ahead estilo Hotline Miami). */
  setLookOffset(x: number, z: number): void {
    this.targetLookOffset.set(x, 0, z);
  }

  /** Sacudida instantánea de cámara (screen shake) en metros de mundo. */
  setShakeOffset(x: number, z: number): void {
    this.shakeOffset.set(x, 0, z);
  }

  /** Desplazamiento actual de look-ahead (para depuración/tests). */
  get currentLookOffset(): { x: number; z: number } {
    return { x: this.lookOffset.x, z: this.lookOffset.z };
  }

  /** Coloca la cámara directamente sobre el objetivo (sin suavizado). */
  snapTo(target: THREE.Vector3): void {
    this.focus.copy(target);
    this.lookOffset.set(0, 0, 0);
    this.targetLookOffset.set(0, 0, 0);
    this.shakeOffset.set(0, 0, 0);
    this.apply();
  }

  follow(target: THREE.Vector3, dt: number): void {
    const k = 1 - Math.exp(-this.followRate * dt);
    this.focus.lerp(target, k);
    const lk = 1 - Math.exp(-9 * dt);
    this.lookOffset.lerp(this.targetLookOffset, lk);
    if (Math.abs(this.viewHeight - this.targetViewHeight) > 0.005) {
      const zk = 1 - Math.exp(-4.5 * dt);
      this.viewHeight += (this.targetViewHeight - this.viewHeight) * zk;
      this.updateProjection();
    }
    this.apply();
  }

  private apply(): void {
    this.renderFocus.copy(this.focus).add(this.lookOffset).add(this.shakeOffset);
    this.camera.position.copy(this.renderFocus).add(this.offset);
    this.camera.lookAt(this.renderFocus);
  }
}
