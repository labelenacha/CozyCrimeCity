import * as THREE from 'three';

/** Textura radial compartida para sombras falsas ("blob shadows"): baratas en móvil. */
let texture: THREE.CanvasTexture | null = null;

export function blobTexture(): THREE.CanvasTexture {
  if (texture) return texture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(90, 60, 50, 0.55)');
  g.addColorStop(0.6, 'rgba(90, 60, 50, 0.3)');
  g.addColorStop(1, 'rgba(90, 60, 50, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class BlobShadow {
  readonly mesh: THREE.Mesh;

  /**
   * @param radius radio lateral (m)
   * @param length medio largo hacia adelante (m); por defecto igual al radio (sombra redonda)
   */
  constructor(
    private readonly radius: number,
    private readonly length = radius,
  ) {
    const mat = new THREE.MeshBasicMaterial({
      map: blobTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 1;
  }

  /**
   * Coloca la sombra en el suelo bajo el personaje. Se achica y aclara con la altura.
   * `groundY` = null si no hay suelo debajo.
   */
  update(x: number, feetY: number, z: number, groundY: number | null, facing = 0): void {
    if (groundY === null) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const height = Math.max(feetY - groundY, 0);
    const k = 1 / (1 + height * 0.6);
    const s = 2 * (0.5 + 0.5 * k);
    this.mesh.scale.set(this.radius * s, this.length * s, 1);
    this.mesh.rotation.z = facing;
    this.mesh.position.set(x, groundY + 0.02, z);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * k;
  }
}
