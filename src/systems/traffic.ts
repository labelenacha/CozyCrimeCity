import { LANE } from '../data/city-pieces';
import { TRAFFIC } from '../data/npcs';
import { sampleMovement, type LaneNetwork, type Movement, type PathSample } from '../world/city/lanes';

/**
 * Tráfico que circula por los carriles (H4). Lógica pura, sin Three.js ni Rapier: cada auto
 * avanza sobre una ruta de maniobras (`Movement`), mantiene distancia con lo que tiene delante,
 * reserva los cruces para pasar de a uno y adelanta por el otro carril a los vehículos quietos.
 */

/** Algo en la calle con lo que un auto no debe chocar (punto con radio, en el plano XZ). */
export interface Obstacle {
  /** Id del dueño (un auto ignora sus propios puntos). */
  id: string;
  x: number;
  z: number;
  r: number;
  /** Vehículo quieto que no se va a mover solo (estacionado o abandonado): se puede adelantar. */
  static: boolean;
  /** Es otro auto del tráfico. */
  ai: boolean;
  /** Es un peatón (o alguien a pie): no impide adelantar, solo frena si se cruza. */
  ped?: boolean;
  /** Sentido de marcha (unitario) si es un auto del tráfico. */
  hx?: number;
  hz?: number;
}

export interface TrafficCar {
  readonly id: string;
  readonly halfLength: number;
  readonly halfWidth: number;
  /** Velocidad de crucero (m/s); la patrulla la cambia según el nivel de búsqueda. */
  cruise: number;
  /** `route[0]` contiene el centro del auto; las siguientes son las maniobras por venir. */
  route: Movement[];
  /** Distancia del centro sobre `route[0]`. */
  s: number;
  /** Maniobra anterior (la cola del auto puede seguir en ella). */
  prev: Movement | null;
  speed: number;
  /** Desplazamiento lateral hacia la izquierda (adelantamiento por el otro carril). */
  lateral: number;
  lateralTarget: number;
  /** Metros que faltan para volver al carril propio durante un adelantamiento. */
  bypassLeft: number;
  /** Segundos detenido detrás de un vehículo quieto. */
  blocked: number;
  /** Qué lo frena ahora (depuración). */
  waitingFor: 'nothing' | 'obstacle' | 'junction';
  /** Segundos esperando frente a un cruce libre cuya salida está tapada. */
  junctionWait: number;
  /** Segundos seguidos sin avanzar (para que la ciudad recicle autos atascados). */
  stuck: number;
  /** Tiempo restante frenado del susto (s), p. ej. tras un estallido de confeti. */
  startled: number;
  /** Objetivo de persecución (patrulla, H7): en cada cruce elige la salida que más lo acerca. */
  chase: { x: number; z: number } | null;
}

export interface TrafficPose {
  x: number;
  z: number;
  /** Orientación: 0 = mira a +Z, +π/2 = mira a +X (convención de `Vehicle`). */
  yaw: number;
  speed: number;
}

export interface CarSize {
  halfLength: number;
  halfWidth: number;
}

/** Paso del muestreo del camino al buscar obstáculos (m). */
const SCAN_STEP = 0.5;
/** Fracción del ancho que se usa como pasillo (deja pasar a quien está en la vereda). */
const CORRIDOR = 0.85;
/** Velocidad con la que se cambia de carril al adelantar (m/s lateral). */
const LATERAL_SPEED = 3.5;
/** Distancia a la que se pide la reserva de un cruce (además de la de frenado). */
const RESERVE_AHEAD = 3;
/** Margen antes del borde del cruce donde se detiene si no puede entrar. */
const JUNCTION_STOP = 0.3;

export class TrafficSystem {
  readonly cars = new Map<string, TrafficCar>();
  /** Celda del cruce → id del auto que la tiene reservada. */
  readonly reservations = new Map<string, string>();
  /** Maniobras con un vehículo quieto encima (se evitan al elegir ruta). */
  private blocked = new Set<string>();
  private blockedKey = '';

  constructor(
    private readonly net: LaneNetwork,
    private readonly rng: () => number,
  ) {}

  /** Agrega un auto con el centro en `s` sobre la maniobra `m`. */
  spawn(id: string, m: Movement, s: number, size: CarSize, cruise: number = TRAFFIC.cruiseSpeed): TrafficCar {
    const car: TrafficCar = {
      id,
      halfLength: size.halfLength,
      halfWidth: size.halfWidth,
      cruise,
      route: [m],
      s,
      prev: null,
      speed: 0,
      lateral: 0,
      lateralTarget: 0,
      bypassLeft: 0,
      blocked: 0,
      waitingFor: 'nothing',
      junctionWait: 0,
      stuck: 0,
      startled: 0,
      chase: null,
    };
    this.extendRoute(car, 40);
    this.cars.set(id, car);
    return car;
  }

  /** El auto frena del susto hasta quedar quieto durante `seconds` y después sigue. */
  startle(id: string, seconds: number): void {
    const car = this.cars.get(id);
    if (car) car.startled = Math.max(car.startled, seconds);
  }

  /**
   * Fija (o quita, con `null`) el objetivo de persecución de una patrulla y, si se da, su crucero.
   * Rehace la ruta desde la primera maniobra que la trompa todavía no alcanzó.
   */
  setChase(id: string, target: { x: number; z: number } | null, cruise?: number): void {
    const car = this.cars.get(id);
    if (!car) return;
    car.chase = target ? { x: target.x, z: target.z } : null;
    if (cruise !== undefined) car.cruise = cruise;
    let startDist = car.route[0]!.length - car.s;
    let keep = 1;
    while (keep < car.route.length && startDist - car.halfLength <= 0.5) {
      startDist += car.route[keep]!.length;
      keep++;
    }
    car.route = car.route.slice(0, keep);
    this.extendRoute(car, 40);
  }

  /** Quita un auto (robado o devuelto al pool) y libera sus reservas. */
  remove(id: string): void {
    this.cars.delete(id);
    for (const [cell, holder] of this.reservations) if (holder === id) this.reservations.delete(cell);
  }

  /** ¿Hay lugar libre de obstáculos (radio `clear`) en ese punto del carril? */
  canSpawnAt(m: Movement, s: number, obstacles: readonly Obstacle[], clear = 4.5): boolean {
    if (m.junction) return false;
    const p = sampleMovement(m, s);
    for (const o of [...obstacles, ...this.carObstacles()]) {
      if (Math.hypot(o.x - p.x, o.z - p.z) < clear) return false;
    }
    return true;
  }

  pose(car: TrafficCar): TrafficPose {
    const p = this.offsetSample(car, 0);
    return { x: p.x, z: p.z, yaw: Math.atan2(p.tx, p.tz), speed: car.speed };
  }

  /** Puntos de los autos del tráfico, como obstáculos para otros sistemas (peatones, cruces). */
  carObstacles(): Obstacle[] {
    const out: Obstacle[] = [];
    for (const car of this.cars.values()) {
      const r = car.halfWidth * 0.8;
      for (const k of [-0.75, 0, 0.75]) {
        const p = this.offsetSample(car, k * car.halfLength);
        out.push({ id: car.id, x: p.x, z: p.z, r, static: false, ai: true, hx: p.tx, hz: p.tz });
      }
    }
    return out;
  }

  /** Avanza un paso fijo. `external` son jugador, peatones y vehículos que no son del tráfico. */
  step(dt: number, external: readonly Obstacle[]): void {
    const all = [...external, ...this.carObstacles()];
    this.updateBlocked(external.filter((o) => o.static));
    for (const car of this.cars.values()) {
      this.avoidBlocked(car);
      this.stepCar(car, dt, all);
    }
  }

  /** ¿La maniobra tiene un vehículo quieto encima? */
  isBlocked(key: string): boolean {
    return this.blocked.has(key);
  }

  private updateBlocked(statics: readonly Obstacle[]): void {
    // Solo se recalcula si los vehículos quietos cambiaron (posición redondeada a 25 cm).
    const key = statics.map((o) => `${Math.round(o.x * 4)},${Math.round(o.z * 4)}`).join(';');
    if (key === this.blockedKey) return;
    this.blockedKey = key;
    this.blocked = new Set();
    if (statics.length === 0) return;
    for (const m of this.net.all()) {
      const hit = m.points.some((p) => statics.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.7 + o.r));
      if (hit) this.blocked.add(m.key);
    }
  }

  /** Mala elección: está tapada, o todo lo que sigue después lo está (p. ej. un cruce que lleva a ella). */
  private isBad(m: Movement): boolean {
    if (this.blocked.has(m.key)) return true;
    const after = this.net.successors(m);
    return after.length > 0 && after.every((n) => this.blocked.has(n.key));
  }

  /** Elige la siguiente maniobra evitando las calles tapadas cuando hay alternativa. */
  private chooseNext(m: Movement, chase: { x: number; z: number } | null = null): Movement {
    const options = this.net.successors(m);
    // La patrulla no esquiva calles tapadas: adelanta a los estacionados y, si la tapa el objetivo, mejor.
    const good = chase ? options : options.filter((o) => !this.isBad(o));
    const pool = good.length > 0 ? good : options;
    if (chase && pool.length > 1) {
      // Patrulla: la salida que deja más cerca del objetivo, mirando también una maniobra más allá.
      let best = pool[0]!;
      let bestD = Infinity;
      for (const o of pool) {
        let d = this.distToEnd(o, chase);
        for (const n of this.net.successors(o)) d = Math.min(d, this.distToEnd(n, chase) + 0.1);
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      return best;
    }
    return pool[Math.floor(this.rng() * pool.length) % pool.length]!;
  }

  private distToEnd(m: Movement, t: { x: number; z: number }): number {
    const p = sampleMovement(m, m.length);
    return Math.hypot(p.x - t.x, p.z - t.z);
  }

  /** Si la ruta planeada entra en una calle tapada, la cambia en la última decisión posible. */
  private avoidBlocked(car: TrafficCar): void {
    if (this.blocked.size === 0 || car.chase) return;
    let startDist = car.route[0]!.length - car.s;
    for (let j = 1; j < car.route.length; j++) {
      const m = car.route[j]!;
      // Solo se puede cambiar lo que la trompa todavía no alcanzó.
      if (startDist - car.halfLength > 0.5 && this.isBad(m)) {
        const options = this.net.successors(car.route[j - 1]!).filter((o) => o.key !== m.key && !this.isBad(o));
        if (options.length > 0) {
          car.route = [...car.route.slice(0, j), options[Math.floor(this.rng() * options.length)]!];
          this.extendRoute(car, 40);
          return;
        }
      }
      startDist += m.length;
      if (startDist > 30) return;
    }
  }

  private stepCar(car: TrafficCar, dt: number, all: readonly Obstacle[]): void {
    const lookahead = Math.max(8, (car.speed * car.speed) / (2 * TRAFFIC.decel) + 6);
    this.extendRoute(car, lookahead + 20);

    const center = this.sampleRoute(car, 0);
    const near = all.filter(
      (o) => o.id !== car.id && Math.hypot(o.x - center.x, o.z - center.z) < lookahead + car.halfLength + 3,
    );

    // 1) Lo que hay delante sobre el propio camino (con el desplazamiento lateral actual).
    const bypassing = car.lateral > 0.05 || car.lateralTarget > 0;
    const hit = this.scan(car, near, car.halfLength, lookahead, car.lateral, (o) =>
      bypassing && o.ai && (o.hx ?? 0) * center.tx + (o.hz ?? 0) * center.tz < -0.3,
    );

    // 2) Cruces: hay que reservarlos antes de entrar.
    const junctionGap = this.handleJunctions(car, near, lookahead, dt);

    // Patrulla pegada a su objetivo: se queda ahí encerrándolo, no lo adelanta.
    const holding = car.chase !== null && Math.hypot(center.x - car.chase.x, center.z - car.chase.z) < TRAFFIC.chaseHold;

    // 3) Adelantar a un vehículo quieto que bloquea el carril.
    if (holding) {
      car.blocked = 0;
    } else if (hit && hit.o.static && car.speed < 0.3 && car.lateralTarget === 0) {
      car.blocked += dt;
      if (car.blocked > TRAFFIC.bypassWait) this.tryBypass(car, near, hit.d);
    } else if (!hit || !hit.o.static) {
      car.blocked = 0;
    }
    if (car.lateralTarget > 0) {
      car.bypassLeft -= car.speed * dt;
      // Vuelve a su carril solo si al costado no hay nadie (p. ej. la cola de un cruce); si no,
      // sigue un poco más por el otro carril.
      if (car.bypassLeft <= 0) {
        const ownLaneBusy = this.scan(car, near.filter((o) => !o.ped), -car.halfLength * 2, car.halfLength * 2 + 1.5, 0);
        if (ownLaneBusy) car.bypassLeft = 0.5;
        else car.lateralTarget = 0;
      }
    }
    const dl = car.lateralTarget - car.lateral;
    car.lateral += Math.sign(dl) * Math.min(Math.abs(dl), LATERAL_SPEED * dt);

    // 4) Velocidad objetivo.
    const obstacleGap = hit ? hit.d - TRAFFIC.stopGap : Infinity;
    const gap = Math.min(obstacleGap, junctionGap);
    car.waitingFor = gap === Infinity ? 'nothing' : obstacleGap <= junctionGap ? 'obstacle' : 'junction';
    const front = this.movementAt(car, car.halfLength);
    const turning = car.route[0]!.turn !== 'straight' || front.turn !== 'straight';
    const changingLane = Math.abs(car.lateralTarget - car.lateral) > 0.05;
    const vmax = turning || changingLane ? Math.min(car.cruise, TRAFFIC.turnSpeed) : car.cruise;
    const vgap = Math.sqrt(2 * TRAFFIC.decel * Math.max(0, gap));
    const startled = car.startled > 0;
    car.startled = Math.max(0, car.startled - dt);
    const target = startled || holding ? 0 : Math.min(vmax, vgap);
    car.speed =
      target < car.speed ? Math.max(target, car.speed - TRAFFIC.maxDecel * dt) : Math.min(target, car.speed + TRAFFIC.accel * dt);

    // 5) Avanza sobre la ruta. Frenado del susto o encerrando no cuenta como trabado.
    car.stuck = car.speed > 0.2 || startled || holding ? 0 : car.stuck + dt;
    car.s += car.speed * dt;
    while (car.s > car.route[0]!.length) {
      car.s -= car.route[0]!.length;
      car.prev = car.route.shift()!;
      this.extendRoute(car, lookahead + 20);
    }
    this.releaseReservations(car);
  }

  /**
   * Busca el primer obstáculo sobre el camino desde `from` hasta `from + length` (distancias desde
   * el centro). Devuelve la distancia libre medida desde la trompa.
   */
  private scan(
    car: TrafficCar,
    obstacles: readonly Obstacle[],
    from: number,
    length: number,
    lateral: number,
    ignore?: (o: Obstacle) => boolean,
  ): { d: number; o: Obstacle } | null {
    const half = car.halfWidth * CORRIDOR;
    for (let d = 0; d <= length; d += SCAN_STEP) {
      const p = this.sampleRoute(car, from + d);
      const x = p.x + p.tz * lateral;
      const z = p.z - p.tx * lateral;
      for (const o of obstacles) {
        if (ignore?.(o)) continue;
        if (Math.hypot(o.x - x, o.z - z) < half + o.r) return { d, o };
      }
    }
    return null;
  }

  /** Reserva el próximo cruce si está libre; si no, devuelve la distancia hasta donde detenerse. */
  private handleJunctions(car: TrafficCar, near: readonly Obstacle[], lookahead: number, dt: number): number {
    let startDist = -car.s; // distancia (desde el centro) al inicio de route[i]
    for (let i = 0; i < car.route.length; i++) {
      const m = car.route[i]!;
      const gap = startDist - car.halfLength; // desde la trompa
      if (gap > lookahead) break;
      if (m.junction && this.reservations.get(m.cell) !== car.id) {
        // Cadena de cruces seguidos: se reservan juntos.
        const chain: Movement[] = [m];
        let end = startDist + m.length;
        for (let j = i + 1; j < car.route.length && car.route[j]!.junction; j++) {
          chain.push(car.route[j]!);
          end += car.route[j]!.length;
        }
        const brake = (car.speed * car.speed) / (2 * TRAFFIC.decel);
        const free = chain.every((c) => {
          const holder = this.reservations.get(c.cell);
          return holder === undefined || holder === car.id;
        });
        if (gap > brake + RESERVE_AHEAD && gap > 0) {
          // Todavía lejos: se acerca pero sin reservar.
          return free ? Infinity : gap - JUNCTION_STOP;
        }
        // La salida tiene que tener lugar para el auto entero: así nunca queda detenido dentro del
        // cruce (bloqueándolo) y, si lo que hay después está quieto, lo adelanta ya fuera de él.
        const from = Math.max(startDist, car.halfLength);
        const exitClear = free && !this.scan(car, near, from, end - from + car.halfLength * 2 + TRAFFIC.stopGap, 0);
        if (exitClear || gap < -0.5) {
          // (Si ya tiene la trompa adentro, reserva igual para no quedar a medias.)
          for (const c of chain) if (!this.reservations.has(c.cell)) this.reservations.set(c.cell, car.id);
          car.junctionWait = 0;
          if (exitClear) return Infinity;
        } else if (free && car.speed < 0.3) {
          // Cruce libre pero la salida sigue tapada: tras un rato, prueba otra salida.
          car.junctionWait += dt;
          if (car.junctionWait > TRAFFIC.bypassWait * 2 && i > 0) {
            car.junctionWait = 0;
            const options = this.net.successors(car.route[i - 1]!).filter((o) => o.key !== m.key);
            if (options.length > 0) {
              car.route = [...car.route.slice(0, i), options[Math.floor(this.rng() * options.length)]!];
              this.extendRoute(car, lookahead + 20);
            }
          }
        }
        return Math.max(0, gap - JUNCTION_STOP);
      }
      startDist += m.length;
    }
    return Infinity;
  }

  private tryBypass(car: TrafficCar, near: readonly Obstacle[], gapToObstacle: number): void {
    // Largo de lo que está quieto delante: hasta donde el carril sigue tapado.
    const statics = near.filter((o) => o.static);
    let last = gapToObstacle;
    for (let d = gapToObstacle; d < gapToObstacle + 8; d += SCAN_STEP) {
      if (this.scan(car, statics, car.halfLength + d, 0, 0)) last = d;
    }
    // El centro avanza hasta que la cola ya casi pasó el obstáculo; después vuelve al carril. (El
    // último contacto del escaneo ya incluye el ancho del pasillo.)
    const distance = last + car.halfLength * 1.2 - car.halfWidth * CORRIDOR;
    const returnLen = (LANE / LATERAL_SPEED) * TRAFFIC.turnSpeed;
    // Sin cruces por delante hasta haber vuelto al carril (el cruce en el que ya está sí vale:
    // lo tiene reservado).
    let startDist = car.route[0]!.length - car.s;
    for (const m of car.route.slice(1)) {
      if (startDist - car.halfLength > distance + returnLen) break;
      if (m.junction) return;
      startDist += m.length;
    }
    if (car.route[0]!.junction && this.reservations.get(car.route[0]!.cell) !== car.id) return;
    // El otro carril tiene que estar libre de vehículos (los que vengan después lo ven y esperan;
    // a los peatones los esquiva el propio escaneo).
    const vehicles = near.filter((o) => !o.ped);
    if (this.scan(car, vehicles, -car.halfLength - 3, distance + returnLen + car.halfLength + 1, LANE)) return;
    car.lateralTarget = LANE;
    car.bypassLeft = distance;
    car.blocked = 0;
  }


  private releaseReservations(car: TrafficCar): void {
    const keep = new Set<string>();
    if (car.prev && car.s - car.halfLength < 0) keep.add(car.prev.cell);
    for (const m of car.route.slice(0, 6)) keep.add(m.cell);
    for (const [cell, holder] of this.reservations) {
      if (holder === car.id && !keep.has(cell)) this.reservations.delete(cell);
    }
  }

  private extendRoute(car: TrafficCar, ahead: number): void {
    let total = -car.s;
    for (const m of car.route) total += m.length;
    while (total < ahead) {
      const n = this.chooseNext(car.route[car.route.length - 1]!, car.chase);
      car.route.push(n);
      total += n.length;
    }
  }

  /** Maniobra en la que cae el punto a `d` metros del centro. */
  private movementAt(car: TrafficCar, d: number): Movement {
    let s = car.s + d;
    if (s < 0) return car.prev ?? car.route[0]!;
    for (const m of car.route) {
      if (s <= m.length) return m;
      s -= m.length;
    }
    return car.route[car.route.length - 1]!;
  }

  /** Como `sampleRoute`, pero con el desplazamiento lateral del adelantamiento. */
  private offsetSample(car: TrafficCar, d: number): PathSample {
    const p = this.sampleRoute(car, d);
    return { ...p, x: p.x + p.tz * car.lateral, z: p.z - p.tx * car.lateral };
  }

  /** Punto del camino a `d` metros (negativo: hacia atrás) del centro del auto. */
  sampleRoute(car: TrafficCar, d: number): PathSample {
    let s = car.s + d;
    if (s < 0) {
      if (car.prev) return sampleMovement(car.prev, car.prev.length + s);
      // Sin maniobra previa: se extrapola en línea recta hacia atrás.
      const p = sampleMovement(car.route[0]!, 0);
      return { ...p, x: p.x + p.tx * s, z: p.z + p.tz * s };
    }
    for (const m of car.route) {
      if (s <= m.length) return sampleMovement(m, s);
      s -= m.length;
    }
    const last = car.route[car.route.length - 1]!;
    return sampleMovement(last, last.length);
  }
}
