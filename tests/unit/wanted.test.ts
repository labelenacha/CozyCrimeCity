import { describe, expect, it } from 'vitest';
import {
  createWanted,
  levelFor,
  reportCrime,
  reportPoliceCall,
  searching,
  setWantedLevel,
  stepWanted,
} from '../../src/systems/wanted';

const DT = 1 / 60;

function run(s: ReturnType<typeof createWanted>, seconds: number, seen: boolean, hidden = false): number[] {
  const changes: number[] = [];
  for (let t = 0; t < Math.round(seconds / DT); t++) {
    const c = stepWanted(s, DT, { seen, hidden });
    if (c !== null) changes.push(c);
  }
  return changes;
}

describe('nivel de búsqueda', () => {
  it('los umbrales dan los niveles 1 a 5', () => {
    expect([0, 1, 3, 4, 8, 14, 22, 99].map(levelFor)).toEqual([0, 1, 1, 2, 3, 4, 5, 5]);
  });

  it('los delitos acumulan puntos con tope', () => {
    const s = createWanted();
    expect(reportCrime(s, 1)).toBe(1);
    expect(reportCrime(s, 1)).toBeNull();
    expect(reportCrime(s, 3)).toBe(2);
    expect(reportCrime(s, 100)).toBe(5);
    expect(s.points).toBe(30);
  });

  it('una llamada a la policía sube a 1 como mínimo', () => {
    const s = createWanted();
    expect(reportPoliceCall(s)).toBe(1);
    setWantedLevel(s, 3);
    expect(reportPoliceCall(s)).toBeNull();
    expect(s.level).toBe(3);
  });

  it('sin ser visto empieza a bajar a los 6 s y baja de a uno cada 4 s', () => {
    const s = createWanted();
    setWantedLevel(s, 2);
    expect(run(s, 6, false)).toEqual([]);
    expect(searching(s)).toBe(true);
    expect(run(s, 4.1, false)).toEqual([1]);
    expect(s.points).toBe(1);
    expect(run(s, 4, false)).toEqual([0]);
    expect(searching(s)).toBe(false);
  });

  it('escondido los relojes corren al doble', () => {
    const s = createWanted();
    setWantedLevel(s, 2);
    expect(run(s, 5.1, false, true)).toEqual([1]);
  });

  it('si la policía lo vuelve a ver, el reloj se reinicia', () => {
    const s = createWanted();
    setWantedLevel(s, 2);
    run(s, 9, false);
    run(s, DT, true);
    expect(s.unseen).toBe(0);
    expect(searching(s)).toBe(false);
    expect(run(s, 9, false)).toEqual([]);
    expect(s.level).toBe(2);
  });

  it('a nivel 0 no hay nada que bajar', () => {
    const s = createWanted();
    expect(run(s, 20, false)).toEqual([]);
    expect(searching(s)).toBe(false);
  });
});
