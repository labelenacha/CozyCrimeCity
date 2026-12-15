import * as THREE from 'three';
import { WEAPONS, type WeaponId } from '../data/weapons';
import { toonMaterial } from './materials';

/**
 * Armas de juguete en greybox (H6), apuntando a +Z: un lanzaburbujas de aro y un cañoncito de
 * confeti con campana. Colores de la paleta, formas redondeadas, nada que parezca un arma real.
 */
export function createWeaponModel(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  g.name = `weapon_${id}`;
  const along = (geo: THREE.BufferGeometry) => geo.rotateX(Math.PI / 2);
  if (id === 'bubble') {
    const body = new THREE.Mesh(along(new THREE.CapsuleGeometry(0.045, 0.12, 4, 10)), toonMaterial(WEAPONS.bubble.color));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 16), toonMaterial('#f7d58b'));
    ring.position.z = 0.13;
    const tank = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), toonMaterial('#f9d3e0'));
    tank.position.set(0, 0.05, -0.02);
    g.add(body, ring, tank);
  } else {
    const barrel = new THREE.Mesh(along(new THREE.CylinderGeometry(0.05, 0.055, 0.24, 12)), toonMaterial(WEAPONS.confetti.color));
    const bell = new THREE.Mesh(along(new THREE.CylinderGeometry(0.085, 0.05, 0.07, 12)), toonMaterial('#f7d58b'));
    bell.position.z = 0.15;
    const band = new THREE.Mesh(along(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 12)), toonMaterial('#a8e0b8'));
    band.position.z = -0.04;
    g.add(barrel, bell, band);
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = false;
  });
  return g;
}
