import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../data/weapons';
import { toonGradient, toonMaterial } from './materials';

/** Contorno oscuro fino para que el arma resalte en el estilo toon del juego. */
const WEAPON_OUTLINE_COLOR = '#2b2220';
const WEAPON_OUTLINE_WIDTH = 0.0038;

function createOutlineMaterial(width: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: WEAPON_OUTLINE_COLOR, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * outlineWidth;');
  };
  return mat;
}

/** Respaldo procedural apuntando a +Z por si falla la carga del `.glb`. */
export function createWeaponModel(id: WeaponId): THREE.Group {
  const g = new THREE.Group();
  g.name = `weapon_${id}`;
  if (id === 'bazooka') {
    const wood = toonMaterial('#a66246');
    const metal = toonMaterial('#666b70');
    const dark = toonMaterial('#43474c');
    const olive = toonMaterial('#777f63');
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.048, 0.12, 10).rotateX(Math.PI / 2), metal);
    nozzle.position.set(0, 0.068, -0.39);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.022, 0.24, 10).rotateX(Math.PI / 2), wood);
    wrap.position.set(0, 0.068, -0.22);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.026, 0.26, 10).rotateX(Math.PI / 2), metal);
    tube.position.set(0, 0.068, 0.03);
    const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 10).rotateX(Math.PI / 2), olive);
    warhead.position.set(0, 0.068, 0.28);
    const scope = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.08, 0.08), dark);
    scope.position.set(0, 0.14, -0.055);
    const gripRear = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.09, 8), wood);
    gripRear.position.set(0, -0.01, -0.078);
    const gripFront = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.09, 0.034), wood);
    gripFront.position.set(0, -0.03, 0.01);
    g.add(nozzle, wrap, tube, warhead, scope, gripRear, gripFront);
  } else {
    const wood = toonMaterial('#c4733b');
    const metal = toonMaterial('#73787e');
    const dark = toonMaterial('#3b3d42');
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.075, 0.19), wood);
    stock.position.set(0, 0.01, -0.14);
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.056, 0.2), metal);
    receiver.position.set(0, 0.04, 0.055);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.048, 0.13), wood);
    handguard.position.set(0, 0.046, 0.22);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.19, 10).rotateX(Math.PI / 2), toonMaterial('#aeb4ba'));
    barrel.position.set(0, 0.046, 0.37);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.18, 0.05), metal);
    mag.position.set(0, -0.075, 0.12);
    mag.rotation.x = 0.35;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.036), wood);
    grip.position.set(0, -0.034, -0.018);
    grip.rotation.x = -0.3;
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.03), dark);
    sight.position.set(0, 0.075, 0.41);
    g.add(stock, receiver, handguard, barrel, mag, grip, sight);
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = false;
  });
  return g;
}

/**
 * Carga todos los modelos `.glb` de armas en `public/models/weapons/`, convierte sus materiales
 * al sombreado toon compartido y agrega un contorno oscuro sutil. Si alguno falla, usa el respaldo.
 */
export async function loadWeaponModels(baseUrl: string): Promise<Record<WeaponId, THREE.Group>> {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const loader = new GLTFLoader();
  const outlineMat = createOutlineMaterial(WEAPON_OUTLINE_WIDTH);
  const entries = await Promise.all(
    WEAPON_ORDER.map(async (id): Promise<[WeaponId, THREE.Group]> => {
      const def = WEAPONS[id];
      try {
        const gltf = await loader.loadAsync(base + def.model);
        const group = new THREE.Group();
        group.name = `weapon_${id}`;
        const meshes: THREE.Mesh[] = [];
        gltf.scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const old = o.material as THREE.MeshStandardMaterial;
          const color = old.color ? old.color.clone() : new THREE.Color('#73787e');
          const mat = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() });
          o.material = mat;
          old.dispose();
          o.castShadow = false;
          o.receiveShadow = true;
          meshes.push(o);
        });
        for (const m of meshes) {
          const hull = new THREE.Mesh(m.geometry, outlineMat);
          hull.position.copy(m.position);
          hull.quaternion.copy(m.quaternion);
          hull.scale.copy(m.scale);
          hull.name = `${m.name}_outline`;
          m.parent?.add(hull);
        }
        group.add(gltf.scene);
        // Proporción ligeramente más robusta para lectura clara desde la cámara isométrica.
        if (id === 'bazooka') group.scale.set(1.3, 1.25, 1.12);
        else group.scale.set(1.4, 1.32, 1.18);
        return [id, group];
      } catch (err) {
        console.warn(`WeaponModels: no se pudo cargar ${def.model} (${String(err)}); se usa respaldo.`);
        return [id, createWeaponModel(id)];
      }
    }),
  );
  return Object.fromEntries(entries) as Record<WeaponId, THREE.Group>;
}
