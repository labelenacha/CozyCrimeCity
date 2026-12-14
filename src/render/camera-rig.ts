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
  private readonly offset: THREE.Vector3;

  constructor(
    /** Metros de mundo visibles en vertical. */
    private viewHeight = 18,
    /** Velocidad de seguimiento (1/s): más alto = más pegado al objetivo. */
    private readonly followRate = 6,
    distance = 60,
  ) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const d = cameraDirection(this.yaw, this.pitch);
    this.offset = new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(distance);
    this.resize(1, 1);
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(height, 1);
    // En pantallas verticales angostas, alejar un poco para no perder contexto a los lados.
    const vh = aspect < 1 ? this.viewHeight / aspect ** 0.5 : this.viewHeight;
    this.camera.top = vh / 2;
    this.camera.bottom = -vh / 2;
    this.camera.left = (-vh * aspect) / 2;
    this.camera.right = (vh * aspect) / 2;
    this.camera.updateProjectionMatrix();
  }

  /** Coloca la cámara directamente sobre el objetivo (sin suavizado). */
  snapTo(target: THREE.Vector3): void {
    this.focus.copy(target);
    this.apply();
  }

  follow(target: THREE.Vector3, dt: number): void {
    const k = 1 - Math.exp(-this.followRate * dt);
    this.focus.lerp(target, k);
    this.apply();
  }

  private apply(): void {
    this.camera.position.copy(this.focus).add(this.offset);
    this.camera.lookAt(this.focus);
  }
}
