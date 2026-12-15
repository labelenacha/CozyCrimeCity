import * as THREE from 'three';
import type { EjectedDriverState } from '../systems/driving';
import { toonMaterial } from './materials';
import { PALETTE } from './palette';

const EYE_COLOR = '#4e4441';
const ANGER_CLOUD_COLOR = '#f7a59b';
const ANGER_PUFF_COLOR = '#fff3e8';

/**
 * Representación visual del animalito conductor sacado de su auto:
 * salta del asiento, patalea enojado con nubecitas flotando sobre la cabeza y luego huye.
 */
export class EjectedDriverVisual {
  readonly root = new THREE.Group();
  private readonly armL: THREE.Mesh;
  private readonly armR: THREE.Mesh;
  private readonly legL: THREE.Mesh;
  private readonly legR: THREE.Mesh;
  private readonly cloudsGroup = new THREE.Group();
  private readonly puffs: THREE.Mesh[] = [];

  constructor(readonly state: EjectedDriverState) {
    const fur = toonMaterial(state.color);
    const cream = toonMaterial(PALETTE.trim);
    const dark = toonMaterial(EYE_COLOR);

    // Cuerpo chibi.
    const torso = makePart(new THREE.SphereGeometry(0.21, 12, 10), fur);
    torso.scale.set(1, 1.15, 0.9);
    torso.position.y = 0.42;
    this.root.add(torso);

    const head = makePart(new THREE.SphereGeometry(0.23, 14, 12), fur);
    head.position.set(0, 0.76, 0.02);
    this.root.add(head);

    for (const side of [-1, 1]) {
      const ear = makePart(new THREE.SphereGeometry(0.08, 10, 8), fur);
      ear.position.set(side * 0.15, 0.96, 0);
      this.root.add(ear);

      const eye = makePart(new THREE.SphereGeometry(0.028, 8, 6), dark);
      eye.position.set(side * 0.08, 0.78, 0.22);
      this.root.add(eye);
    }

    const snout = makePart(new THREE.SphereGeometry(0.07, 10, 8), cream);
    snout.scale.set(1.2, 0.85, 0.8);
    snout.position.set(0, 0.71, 0.22);
    this.root.add(snout);

    // Brazos y piernas animables para pataleo y corrida.
    const limbGeo = new THREE.CapsuleGeometry(0.055, 0.14, 4, 8);
    this.armL = makePart(limbGeo, fur);
    this.armL.position.set(-0.24, 0.46, 0);
    this.armR = makePart(limbGeo, fur);
    this.armR.position.set(0.24, 0.46, 0);
    this.legL = makePart(limbGeo, fur);
    this.legL.position.set(-0.1, 0.14, 0);
    this.legR = makePart(limbGeo, fur);
    this.legR.position.set(0.1, 0.14, 0);
    this.root.add(this.armL, this.armR, this.legL, this.legR);

    // Nubecitas de enojo sobre la cabeza (visibles al salir y durante el pataleo).
    const puffGeo = new THREE.SphereGeometry(0.11, 10, 8);
    const puffMatA = toonMaterial(ANGER_CLOUD_COLOR);
    const puffMatB = toonMaterial(ANGER_PUFF_COLOR);
    for (let i = 0; i < 4; i++) {
      const puff = new THREE.Mesh(puffGeo, i % 2 === 0 ? puffMatA : puffMatB);
      puff.castShadow = false;
      this.cloudsGroup.add(puff);
      this.puffs.push(puff);
    }
    this.cloudsGroup.position.y = 1.18;
    this.root.add(this.cloudsGroup);

    this.sync();
  }

  /** Sincroniza posición, pataleo de extremidades y nubecitas de enojo. */
  sync(): void {
    const s = this.state;
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.facing;

    if (s.phase === 'tantrum' || s.phase === 'ejected') {
      const w = Math.sin(s.timer * 22);
      // Brazos arriba agitándose y pies pataleando.
      this.armL.rotation.z = 2.4 + w * 0.45;
      this.armR.rotation.z = -2.4 - w * 0.45;
      this.legL.rotation.x = w * 0.7;
      this.legR.rotation.x = -w * 0.7;

      // Nubecitas de enojo flotando en espiral sobre la cabeza.
      this.cloudsGroup.visible = true;
      this.puffs.forEach((puff, i) => {
        const phase = (s.timer * 2.2 + i * 0.25) % 1;
        const angle = i * (Math.PI / 2) + s.timer * 3.5;
        const r = 0.16 + phase * 0.18;
        puff.position.set(Math.cos(angle) * r, phase * 0.45, Math.sin(angle) * r);
        const sc = Math.sin(phase * Math.PI) * 1.15;
        puff.scale.setScalar(Math.max(0.05, sc));
      });
    } else if (s.phase === 'fleeing') {
      const w = Math.sin(s.timer * 15);
      this.armL.rotation.z = 0.2;
      this.armR.rotation.z = -0.2;
      this.armL.rotation.x = -w * 0.8;
      this.armR.rotation.x = w * 0.8;
      this.legL.rotation.x = w * 0.9;
      this.legR.rotation.x = -w * 0.9;
      this.cloudsGroup.visible = false;

      // Al final de la huida se desvanece en un pequeño puff.
      const fadeStart = 2.8;
      if (s.timer > fadeStart) {
        const sc = Math.max(0.05, 1 - (s.timer - fadeStart) / 0.7);
        this.root.scale.setScalar(sc);
      }
    }
  }
}

function makePart(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
