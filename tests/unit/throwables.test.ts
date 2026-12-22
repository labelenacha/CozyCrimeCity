import { describe, expect, it } from 'vitest';
import { ThrowableSystem } from '../../src/systems/throwables';

describe('throwables', () => {
  it('lanza un arma, derriba al NPC impactado y queda en el suelo lista para recoger', () => {
    const sys = new ThrowableSystem();
    const item = sys.spawn('ak47', { x: 0, y: 0, z: 0 }, 1, 0, { mag: 12, reserve: 30 });
    expect(item.phase).toBe('flying');

    const hits = sys.step(
      0.1,
      [{ id: 'ped-1', x: 2.4, z: 0, down: false }],
      () => null,
      0,
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toEqual(['ped-1']);
    expect(item.phase).toBe('ground');

    const picked = sys.tryPickup({ x: item.x + 0.3, z: item.z });
    expect(picked).not.toBeNull();
    expect(picked!.weapon).toBe('ak47');
    expect(picked!.mag).toBe(12);
    expect(sys.items).toHaveLength(0);
  });

  it('con radio de choque (máscara Don Juan) derriba también a NPCs cercanos', () => {
    const sys = new ThrowableSystem();
    sys.spawn('ak47', { x: 0, y: 0, z: 0 }, 0, 1, { mag: 5, reserve: 0 });
    const hits = sys.step(
      0.1,
      [
        { id: 'ped-1', x: 0, z: 2.4, down: false },
        { id: 'ped-2', x: 1.0, z: 2.6, down: false },
        { id: 'ped-3', x: 5.0, z: 2.4, down: false },
      ],
      () => null,
      1.7,
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.targets).toContain('ped-1');
    expect(hits[0]!.targets).toContain('ped-2');
    expect(hits[0]!.targets).not.toContain('ped-3');
  });

  it('se detiene y cae al suelo si golpea una pared', () => {
    const sys = new ThrowableSystem();
    const item = sys.spawn('bazooka', { x: 0, y: 0, z: 0 }, 1, 0, { mag: 1, reserve: 2 });
    const hits = sys.step(0.1, [], () => 0.4, 0);
    expect(hits).toHaveLength(0);
    expect(item.phase).toBe('ground');
  });
});
