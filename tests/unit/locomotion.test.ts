import { describe, expect, it } from 'vitest';
import { rotateTowards, wrapAngle } from '../../src/core/math';
import { PLAYER_LOCOMOTION as T } from '../../src/data/player';
import {
  createLocomotionState,
  planMovement,
  resolveMovement,
  type LocomotionInput,
  type LocomotionState,
} from '../../src/systems/locomotion';

const DT = 1 / 60;
const NONE: LocomotionInput = { dir: { x: 0, z: 0 }, run: false, jumpPressed: false, jumpHeld: false };

/** Simula un paso con un suelo plano en y = 0 (sin paredes). */
function step(s: LocomotionState, input: LocomotionInput, pos: { y: number }, ground = true): void {
  const d = planMovement(s, input, DT, T);
  let dy = d.y;
  if (ground && pos.y + dy <= 0) dy = -pos.y;
  pos.y += dy;
  const grounded = ground && pos.y <= 1e-6 && d.y <= 0;
  resolveMovement(s, d, { x: d.x, y: dy, z: d.z }, grounded, DT, T);
}

function grounded(): LocomotionState {
  const s = createLocomotionState();
  s.grounded = true;
  s.anim = 'idle';
  return s;
}

describe('locomoción horizontal', () => {
  it('acelera hasta la velocidad de caminar y no la supera', () => {
    const s = grounded();
    const pos = { y: 0 };
    for (let i = 0; i < 60; i++) step(s, { ...NONE, dir: { x: 1, z: 0 } }, pos);
    expect(s.velocity.x).toBeCloseTo(T.walkSpeed);
    expect(s.anim).toBe('walk');
  });

  it('corre más rápido al mantener correr', () => {
    const s = grounded();
    const pos = { y: 0 };
    for (let i = 0; i < 60; i++) step(s, { ...NONE, dir: { x: 0, z: 1 }, run: true }, pos);
    expect(s.velocity.z).toBeCloseTo(T.runSpeed);
    expect(s.anim).toBe('run');
  });

  it('frena hasta detenerse sin input', () => {
    const s = grounded();
    s.velocity.x = T.runSpeed;
    const pos = { y: 0 };
    for (let i = 0; i < 60; i++) step(s, NONE, pos);
    expect(s.velocity.x).toBe(0);
    expect(s.anim).toBe('idle');
  });

  it('gira suavemente hacia la dirección de marcha', () => {
    const s = grounded();
    const pos = { y: 0 };
    step(s, { ...NONE, dir: { x: 1, z: 0 } }, pos);
    expect(s.facing).toBeGreaterThan(0);
    expect(s.facing).toBeLessThan(Math.PI / 2);
    for (let i = 0; i < 30; i++) step(s, { ...NONE, dir: { x: 1, z: 0 } }, pos);
    expect(s.facing).toBeCloseTo(Math.PI / 2);
  });

  it('contra una pared no acumula velocidad por encima de la de marcha', () => {
    const s = grounded();
    for (let i = 0; i < 120; i++) {
      const d = planMovement(s, { ...NONE, dir: { x: 1, z: 0 } }, DT, T);
      resolveMovement(s, d, { x: 0, y: 0, z: 0 }, true, DT, T);
    }
    expect(s.velocity.x).toBeCloseTo(T.walkSpeed);
  });
});

describe('salto', () => {
  it('salta desde el suelo y vuelve a aterrizar', () => {
    const s = grounded();
    const pos = { y: 0 };
    step(s, { ...NONE, jumpPressed: true, jumpHeld: true }, pos);
    expect(s.justJumped).toBe(true);
    expect(s.grounded).toBe(false);
    expect(s.anim).toBe('jump');
    let landed = false;
    for (let i = 0; i < 120 && !landed; i++) {
      step(s, { ...NONE, jumpHeld: true }, pos);
      landed = s.justLanded;
    }
    expect(landed).toBe(true);
    expect(s.anim).toBe('land');
  });

  it('mantener el botón salta más alto que tocarlo (altura variable)', () => {
    const peak = (held: boolean) => {
      const s = grounded();
      const pos = { y: 0 };
      step(s, { ...NONE, jumpPressed: true, jumpHeld: held }, pos);
      let max = pos.y;
      for (let i = 0; i < 120; i++) {
        step(s, { ...NONE, jumpHeld: held }, pos);
        max = Math.max(max, pos.y);
      }
      return max;
    };
    expect(peak(true)).toBeGreaterThan(peak(false) * 1.5);
  });

  it('no salta en el aire sin coyote time', () => {
    const s = createLocomotionState();
    const pos = { y: 10 };
    step(s, NONE, pos);
    step(s, { ...NONE, jumpPressed: true }, pos);
    expect(s.justJumped).toBe(false);
    expect(s.velocity.y).toBeLessThan(0);
  });

  it('coyote time: permite saltar justo después de salir de un borde', () => {
    const s = grounded();
    const pos = { y: 0 };
    step(s, NONE, pos);
    // Sale del borde: deja de haber suelo.
    pos.y = 0.01;
    step(s, NONE, pos, false);
    expect(s.grounded).toBe(false);
    step(s, { ...NONE, jumpPressed: true, jumpHeld: true }, pos, false);
    expect(s.justJumped).toBe(true);
  });

  it('jump buffer: un salto presionado justo antes de aterrizar se ejecuta al tocar suelo', () => {
    const s = createLocomotionState();
    const pos = { y: 0.05 };
    s.velocity.y = -3;
    step(s, { ...NONE, jumpPressed: true, jumpHeld: true }, pos);
    // En este paso aterriza; en el siguiente debería saltar por el buffer.
    step(s, { ...NONE, jumpHeld: true }, pos);
    step(s, { ...NONE, jumpHeld: true }, pos);
    expect(s.velocity.y).toBeGreaterThan(0);
  });

  it('cortar la subida al chocar con un techo', () => {
    const s = grounded();
    const d = planMovement(s, { ...NONE, jumpPressed: true, jumpHeld: true }, DT, T);
    resolveMovement(s, d, { x: 0, y: 0, z: 0 }, false, DT, T);
    expect(s.velocity.y).toBeLessThanOrEqual(0);
  });
});

describe('ángulos', () => {
  it('wrapAngle normaliza a [-π, π)', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(-Math.PI);
    expect(wrapAngle(Math.PI / 3 + 4 * Math.PI)).toBeCloseTo(Math.PI / 3);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2);
  });

  it('rotateTowards toma el camino corto cruzando ±π', () => {
    const r = rotateTowards(Math.PI - 0.1, -Math.PI + 0.1, 0.05);
    expect(wrapAngle(r - (Math.PI - 0.05))).toBeCloseTo(0);
  });
});
