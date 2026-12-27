import * as THREE from 'three';
import { PLAYER_ATTACK, type BodyZone } from '../data/combat';
import { PLAYER_LOCOMOTION } from '../data/player';
import { WEAPONS, type WeaponId } from '../data/weapons';
import type { AnimState } from '../systems/locomotion';
import { isOneLegged } from '../systems/pedestrians';
import { BlobShadow } from './blob-shadow';
import { CatModel, type DrivingPoseInput } from './cat-model';

export interface AvatarPose {
  x: number;
  y: number;
  z: number;
  facing: number;
  anim: AnimState;
  weapon: WeaponId | null;
  /** Velocidad a pie (m/s), si no es la del jugador. */
  speed?: number;
  down: boolean;
  lost: ReadonlySet<BodyZone>;
  /** Si va en un vehículo: asiento, giro y pose; `hidden` cuando el techo lo tapa; `place` 0 es el conductor. */
  seat: { position: THREE.Vector3; quaternion: THREE.Quaternion; pose: DrivingPoseInput; hidden: boolean; place: number } | null;
}

/** El personaje de otro jugador, con su nombre encima, o un peatón (sin nombre). */
export class Avatar {
  readonly root = new THREE.Group();
  model: CatModel | null = null;
  private readonly shadow = new BlobShadow(0.3, 0.26);
  private readonly label: THREE.Sprite;
  private readonly held = new Map<WeaponId, THREE.Object3D>();
  private recoil = 0;
  private recoilTime = 1;
  private swing = 0;
  private gone = false;

  constructor(
    name: string,
    url: string,
    height: number,
    private readonly weapons: Record<WeaponId, THREE.Group>,
  ) {
    this.label = nameLabel(name);
    this.label.visible = name !== '';
    this.root.add(this.shadow.mesh, this.label);
    CatModel.load(url, height).then(
      (m) => {
        if (this.gone) return disposeTree(m.root);
        this.model = m;
        this.root.add(m.root);
      },
      (err: unknown) => console.warn(`No se pudo cargar el personaje de ${name}: ${String(err)}`),
    );
  }

  attack(weapon: WeaponId | null): void {
    if (weapon) this.recoil = this.recoilTime = WEAPONS[weapon].recoilDuration;
    else this.swing = PLAYER_ATTACK.swingTime;
  }

  update(p: AvatarPose, groundY: number | null, dt: number): void {
    this.recoil = Math.max(0, this.recoil - dt);
    this.swing = Math.max(0, this.swing - dt);
    const at = p.seat?.position ?? p;
    // Los nombres de quienes comparten un auto van uno sobre otro.
    this.label.position.set(at.x, at.y + 1.45 + (p.seat?.place ?? 0) * 0.42, at.z);
    this.shadow.mesh.visible = !p.seat;
    if (!p.seat) this.shadow.update(p.x, p.y, p.z, groundY, p.facing);
    const m = this.model;
    if (!m) return;
    m.root.visible = !p.seat?.hidden;
    m.root.position.set(at.x, at.y, at.z);
    if (p.seat) m.root.quaternion.copy(p.seat.quaternion);
    else {
      const bump = Math.sin((this.swing / PLAYER_ATTACK.swingTime) * Math.PI) * 0.18;
      m.root.position.x += Math.sin(p.facing) * bump;
      m.root.position.z += Math.cos(p.facing) * bump;
      layDown(m.root, p.facing, p.down);
      if (!p.down) hopOnOneLeg(m.root, p.lost, p.anim);
    }
    const weapon = p.seat || p.down ? null : p.weapon;
    m.hold(weapon && this.weapon(weapon), weapon);
    m.setRecoil(this.recoil / this.recoilTime);
    m.setDriving(p.seat?.pose ?? null);
    const { walkSpeed, runSpeed } = PLAYER_LOCOMOTION;
    m.animate(p.seat || p.down ? 'idle' : p.anim, p.speed ?? (p.anim === 'run' ? runSpeed : walkSpeed), dt, walkSpeed, runSpeed);
  }

  dispose(): void {
    this.gone = true;
    this.root.removeFromParent();
    this.label.material.map?.dispose();
    this.label.material.dispose();
    this.shadow.mesh.geometry.dispose();
    if (this.model) {
      // Las armas comparten geometría con el resto del juego.
      this.model.hold(null);
      disposeTree(this.model.root);
    }
  }

  private weapon(id: WeaponId): THREE.Object3D {
    let w = this.held.get(id);
    if (!w) this.held.set(id, (w = this.weapons[id].clone(true)));
    return w;
  }
}

/** Orienta a un personaje de pie o tumbado de espaldas. */
export function layDown(root: THREE.Object3D, facing: number, down: boolean): void {
  root.rotation.set(down ? -Math.PI / 2 : 0, facing, 0, 'YXZ');
  if (down) root.position.y += 0.18;
}

/** Sin una pierna avanza a saltitos, cargado sobre la que le queda (como los peatones). */
export function hopOnOneLeg(root: THREE.Object3D, lost: ReadonlySet<BodyZone>, anim: AnimState): void {
  if (!isOneLegged({ lost }) || (anim !== 'walk' && anim !== 'run')) return;
  const t = performance.now() / 1000;
  root.position.y += Math.abs(Math.sin(t * 7)) * 0.17;
  root.rotation.z += (lost.has('leg_l') ? 1 : -1) * 0.16 + Math.sin(t * 7) * 0.08;
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

function nameLabel(name: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const c = canvas.getContext('2d')!;
  c.font = '800 52px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 12;
  c.strokeStyle = '#5e4438';
  c.strokeText(name, 256, 48, 490);
  c.fillStyle = '#fffaf4';
  c.fillText(name, 256, 48, 490);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
  sprite.scale.set(2.4, 0.45, 1);
  sprite.renderOrder = 10;
  return sprite;
}
