import { describe, expect, it } from 'vitest';
import {
  createAttackState,
  createStunState,
  pickTarget,
  stepAttack,
  stepStun,
  stunPlayer,
} from '../../src/systems/combat';

const DT = 1 / 60;

function idle(s: ReturnType<typeof createAttackState>, seconds: number): void {
  for (let t = 0; t < seconds; t += DT) stepAttack(s, false, DT);
}

describe('combo del gato', () => {
  it('primer golpe es 1 y el segundo dentro de 0,4 s es 2', () => {
    const s = createAttackState();
    expect(stepAttack(s, true, DT)).toBe(1);
    idle(s, 0.3);
    expect(stepAttack(s, true, DT)).toBe(2);
    // Tras el bonk, el siguiente vuelve a empezar.
    idle(s, 0.3);
    expect(stepAttack(s, true, DT)).toBe(1);
  });

  it('pasada la ventana el combo vuelve a 1', () => {
    const s = createAttackState();
    stepAttack(s, true, DT);
    idle(s, 0.6);
    expect(stepAttack(s, true, DT)).toBe(1);
  });

  it('el cooldown evita el machaque', () => {
    const s = createAttackState();
    expect(stepAttack(s, true, DT)).toBe(1);
    expect(stepAttack(s, true, DT)).toBeNull();
  });

  it('el golpe marca un swing que se agota', () => {
    const s = createAttackState();
    stepAttack(s, true, DT);
    expect(s.swing).toBeGreaterThan(0);
    idle(s, 0.5);
    expect(s.swing).toBe(0);
  });
});

describe('pickTarget', () => {
  const targets = [
    { id: 'lejos', x: 0, z: 1 },
    { id: 'cerca', x: 0, z: 0.6 },
    { id: 'atras', x: 0, z: -0.5 },
  ];

  it('elige al más cercano delante y no al de atrás', () => {
    expect(pickTarget({ x: 0, z: 0, facing: 0 }, targets, 1.15, 110)).toBe('cerca');
    expect(pickTarget({ x: 0, z: 0, facing: 0 }, targets, 0.5, 110)).toBeNull();
  });

  it('respeta hacia dónde mira', () => {
    expect(pickTarget({ x: 0, z: 0, facing: Math.PI }, targets, 1.15, 110)).toBe('atras');
    expect(pickTarget({ x: 0, z: 0, facing: Math.PI / 2 }, targets, 1.15, 110)).toBeNull();
  });
});

describe('aturdimiento del gato', () => {
  it('el aturdimiento empuja y se agota', () => {
    const s = createStunState();
    stunPlayer(s, 1, 0, 4, 1);
    let x = 0;
    for (let t = 0; t < 1.05; t += DT) x += stepStun(s, DT).x;
    expect(x).toBeGreaterThan(0.5);
    expect(s.timer).toBe(0);
    expect(stepStun(s, DT)).toEqual({ x: 0, z: 0 });
  });
});
