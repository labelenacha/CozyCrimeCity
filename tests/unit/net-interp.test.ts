import { describe, expect, test } from 'vitest';
import { PoseBuffer, ServerClock, mixCar, mixFoot, type FootPose } from '../../src/net/interp';
import type { CarPose } from '../../src/net/protocol';

const foot = (x: number, f = 0): FootPose => [x, 0, 0, f];

describe('PoseBuffer', () => {
  test('interpola entre fotos y se queda en los extremos', () => {
    const b = new PoseBuffer(mixFoot);
    expect(b.at(1)).toBeNull();
    b.push(1, foot(0));
    b.push(1.05, foot(1));
    expect(b.at(1.025)![0]).toBeCloseTo(0.5);
    expect(b.at(0)![0]).toBe(0);
    expect(b.at(9)![0]).toBe(1);
  });

  test('después de una pausa no se adelanta al movimiento', () => {
    const b = new PoseBuffer(mixFoot);
    b.push(0, foot(0));
    b.push(10, foot(1));
    expect(b.at(9.9)![0]).toBe(0);
    expect(b.at(9.975)![0]).toBeCloseTo(0.5);
  });
});

test('el rumbo gira por el lado corto y una reaparición no se desliza', () => {
  expect(mixFoot(foot(0, 3), foot(0, -3), 0.5)[3]).toBeCloseTo(Math.PI);
  expect(mixFoot(foot(0), foot(40), 0.9)[0]).toBe(0);
});

test('el giro del auto queda normalizado aunque el cuaternión cambie de signo', () => {
  const a: CarPose = [0, 0, 0, 0, 0, 0, 1, 0, 0];
  const b: CarPose = [1, 0, 0, 0, -0.1, 0, -0.995, 4, 0];
  const m = mixCar(a, b, 0.5);
  expect(Math.hypot(m[3], m[4], m[5], m[6])).toBeCloseTo(1);
  expect(m[6]).toBeGreaterThan(0.99);
  expect(m[7]).toBe(2);
});

test('el reloj usa la foto con menos demora', () => {
  const c = new ServerClock();
  c.sync(10, 100.03);
  c.sync(10.05, 100.3);
  expect(c.renderTime(100.03)).toBeCloseTo(10 - 0.12, 2);
});
