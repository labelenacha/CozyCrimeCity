import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POLICE } from '../data/wanted';
import { toonGradient } from './materials';
import { PALETTE } from './palette';

const BOARD = '#bcd0f2';
const STAR = '#fff6d6';

/**
 * Letrero greybox de la comisaría (H7): un poste con un cartel celeste redondeado y una estrellita,
 * plantado en la vereda junto a la puerta. Una sola malla con colores por vértice.
 */
export function buildStationSign(station: { x: number; y: number; z: number; yaw: number }): THREE.Mesh {
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.16 : 0.07;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const parts = [
    colored(new THREE.CylinderGeometry(0.05, 0.06, 1.5, 8).translate(0, 0.75, 0), PALETTE.trim),
    colored(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 18).rotateX(Math.PI / 2).translate(0, 1.6, 0), BOARD),
    colored(new THREE.TorusGeometry(0.32, 0.035, 6, 24).translate(0, 1.6, 0), POLICE.capColor),
    colored(new THREE.ShapeGeometry(star).translate(0, 1.6, 0.045), STAR),
    colored(new THREE.ShapeGeometry(star).rotateY(Math.PI).translate(0, 1.6, -0.045), STAR),
  ];
  const geo = mergeGeometries(parts, false);
  if (!geo) throw new Error('No se pudo armar el letrero de la comisaría');
  const mesh = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));
  mesh.name = 'station_sign';
  mesh.castShadow = true;
  // Al costado de la puerta (a la izquierda mirando a la calle), sin tapar la salida.
  const sideX = Math.cos(station.yaw) * 1.1;
  const sideZ = -Math.sin(station.yaw) * 1.1;
  mesh.position.set(station.x + sideX - Math.sin(station.yaw) * 0.2, station.y, station.z + sideZ - Math.cos(station.yaw) * 0.2);
  mesh.rotation.y = station.yaw;
  return mesh;
}

function colored(geo: THREE.BufferGeometry, hex: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
