import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { anyInView } from '../../src/render/world-props';

describe('anyInView', () => {
  it('oculta un grupo repartido a ambos lados de la vista y lo muestra si una sola unidad entra', () => {
    const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    cam.position.set(0, 50, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const far = [{ x: -40, y: 0, z: 0 }, { x: 40, y: 0, z: 0 }];
    expect(anyInView(frustum, far)).toBe(false);
    expect(anyInView(frustum, [])).toBe(false);
    far[1]!.x = 11; // el cuerpo asoma por el borde
    expect(anyInView(frustum, far)).toBe(true);
  });
});
