import { wrapAngle } from '../core/math';
import type { CarPose } from './protocol';

/** Suavizado de lo que llega por la red. Lógica pura. */

/** Segundos entre fotos del servidor. */
const SNAP = 0.05;
/** Cuánto atrás se dibuja a los demás: alcanza para que casi siempre haya una foto a cada lado. */
const DELAY = 0.12;
const KEEP = 12;

/** Traduce el reloj local al del servidor usando la foto que llegó con menos demora. */
export class ServerClock {
  private offset = -Infinity;

  /** Llegó una foto del instante `ts` (s) cuando el reloj local marcaba `now` (s). */
  sync(ts: number, now: number): void {
    // Cede de a poco para seguir a la conexión si se vuelve más lenta.
    this.offset = Math.max(this.offset - 0.0005, ts - now);
  }

  /** Instante del servidor que hay que dibujar ahora. */
  renderTime(now: number): number {
    return now + this.offset - DELAY;
  }
}

export class PoseBuffer<T> {
  private samples: { ts: number; v: T }[] = [];

  constructor(private readonly mix: (a: T, b: T, k: number) => T) {}

  push(ts: number, v: T): void {
    const last = this.samples.at(-1);
    // Tras una pausa sin cambios, el movimiento empieza recién ahora: sin esto se estiraría hacia atrás.
    if (last && ts - last.ts > SNAP * 3) this.samples.push({ ts: ts - SNAP, v: last.v });
    this.samples.push({ ts, v });
    if (this.samples.length > KEEP) this.samples.splice(0, this.samples.length - KEEP);
  }

  clear(): void {
    this.samples = [];
  }

  /** Pose en el instante `ts`; fuera de rango, la más cercana. `null` si no llegó ninguna. */
  at(ts: number): T | null {
    const s = this.samples;
    if (s.length === 0) return null;
    const i = s.findIndex((o) => o.ts > ts);
    if (i === 0) return s[0]!.v;
    if (i < 0) return s.at(-1)!.v;
    const [a, b] = [s[i - 1]!, s[i]!];
    return this.mix(a.v, b.v, (ts - a.ts) / (b.ts - a.ts));
  }
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/** x, y, z y rumbo. */
export type FootPose = [number, number, number, number];

export function mixFoot(a: FootPose, b: FootPose, k: number): FootPose {
  // Un salto así es una reaparición: no se cruza el mapa deslizándose.
  if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 5) return k < 1 ? a : b;
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), a[3] + wrapAngle(b[3] - a[3]) * k];
}

export function mixCar(a: CarPose, b: CarPose, k: number): CarPose {
  if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 8) return k < 1 ? a : b;
  // q y −q son el mismo giro: se elige el signo del camino corto.
  const sign = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
  const q = [3, 4, 5, 6].map((i) => lerp(a[i]!, b[i]! * sign, k));
  const len = Math.hypot(...q) || 1;
  return [
    lerp(a[0], b[0], k),
    lerp(a[1], b[1], k),
    lerp(a[2], b[2], k),
    q[0]! / len,
    q[1]! / len,
    q[2]! / len,
    q[3]! / len,
    lerp(a[7], b[7], k),
    lerp(a[8], b[8], k),
  ];
}
