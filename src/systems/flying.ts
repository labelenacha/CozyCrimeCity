import type { GroundVec } from '../core/iso';
import { clamp, wrapAngle } from '../core/math';
import { FLIGHT } from '../data/vehicles';

/** Vuelo arcade de la avioneta: el juego fija la altura directamente (no simula sustentación). Lógica pura. */
export interface FlightState {
  x: number;
  /** Altura del punto de apoyo de las ruedas (m). */
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vy: number;
  /** Velocidad de giro (rad/s, + = izquierda). */
  turn: number;
  airborne: boolean;
  /** Último obstáculo visto al frente: altura y segundos que todavía se recuerda. */
  obstacle: { top: number; timer: number };
}

/** Lo que hay debajo de un punto: altura de lo más alto y si ahí se puede aterrizar. */
export interface FlightGround {
  y: number;
  landable: boolean;
}

export interface FlightWorld {
  halfX: number;
  halfZ: number;
  groundAt(x: number, z: number): FlightGround;
}

export function createFlight(x: number, y: number, z: number, yaw: number): FlightState {
  return { x, y, z, yaw, speed: 0, vy: 0, turn: 0, airborne: false, obstacle: { top: 0, timer: 0 } };
}

const approach = (from: number, to: number, step: number): number => from + clamp(to - from, -step, step);

/** Altura máxima en el corredor de `length` metros hacia el frente, y si todo él sirve para aterrizar. */
function corridor(s: FlightState, length: number, world: FlightWorld): { top: number; clear: boolean } {
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  let top = -Infinity;
  let clear = true;
  for (let d = 0; d <= length; d += FLIGHT.probeStep) {
    for (const side of [-FLIGHT.probeSide, 0, FLIGHT.probeSide]) {
      const x = s.x + sin * d + cos * side;
      const z = s.z + cos * d - sin * side;
      if (Math.abs(x) > world.halfX - 1 || Math.abs(z) > world.halfZ - 1) {
        clear = false;
        continue;
      }
      const g = world.groundAt(x, z);
      top = Math.max(top, g.y);
      if (!g.landable || g.y > FLIGHT.maxLandingBump) clear = false;
    }
  }
  return { top, clear };
}

/**
 * Avanza un paso. `stick` = dirección pedida sobre el suelo, o `null` si está suelto: con el stick
 * toma velocidad, despega y sube hasta `FLIGHT.cruise`; suelto planea y baja solo donde hay pista libre.
 */
export function stepFlight(s: FlightState, stick: GroundVec | null, dt: number, world: FlightWorld): void {
  const F = FLIGHT;
  const active = stick !== null && Math.hypot(stick.x, stick.z) > 0.15;
  const dir = active ? { x: stick.x, z: stick.z } : { x: Math.sin(s.yaw), z: Math.cos(s.yaw) };
  // Cerca del borde del mapa, la avioneta vuelve sola hacia adentro.
  if (s.airborne) {
    if (Math.abs(s.x) > world.halfX - F.edgeMargin && dir.x * s.x > 0) dir.x = -Math.sign(s.x) * 0.7;
    if (Math.abs(s.z) > world.halfZ - F.edgeMargin && dir.z * s.z > 0) dir.z = -Math.sign(s.z) * 0.7;
  }
  const error = active || s.airborne ? wrapAngle(Math.atan2(dir.x, dir.z) - s.yaw) : 0;
  s.turn = approach(s.turn, clamp(error * 3, -F.turnRate, F.turnRate), F.turnRate * 5 * dt);
  s.yaw = wrapAngle(s.yaw + s.turn * dt);

  const under = world.groundAt(s.x, s.z).y;
  if (!s.airborne) {
    // En tierra primero se alinea y después acelera.
    const target = active ? (Math.abs(error) > 0.9 ? F.taxiSpeed : F.maxSpeed) : 0;
    s.speed = approach(s.speed, target, (target > s.speed ? F.accel : F.brake) * dt);
    s.vy = clamp((under - s.y) * 10, -6, 6);
    if (active && s.speed >= F.takeoffSpeed) {
      s.airborne = true;
      s.vy = 0;
    }
  } else {
    // Al frente: lo que alcanza a recorrer mientras baja y frena.
    const descent = ((s.y - under) / F.descendRate) * F.glideSpeed;
    const seen = corridor(s, active ? s.speed * 1.4 : descent + F.landingRoll, world);
    // El muestreo salta de a `probeStep`: una cerca delgada se ve solo en algunos pasos, así que se recuerda.
    s.obstacle.timer -= dt;
    if (!seen.clear) s.obstacle = { top: Math.max(seen.top, s.obstacle.timer > 0 ? s.obstacle.top : 0), timer: F.obstacleMemory };
    const ahead = s.obstacle.timer > 0 ? { top: s.obstacle.top, clear: false } : seen;
    // La propia pista no cuenta como obstáculo: solo lo que sobresale.
    const floor = ahead.top > F.maxLandingBump ? ahead.top + F.clearance : -Infinity;
    let vy: number;
    if (!active && ahead.clear) vy = -Math.min(F.descendRate, 0.5 + (s.y - under) * 1.2);
    // Suelta y sin pista libre: baja igual, hasta pasar justo por encima de lo que hay al frente.
    else vy = clamp((Math.max(active ? F.cruise : F.holdHeight, floor) - s.y) * 1.2, -F.descendRate, s.y < floor ? F.escapeRate : F.climbRate);
    s.vy = approach(s.vy, vy, (vy > s.vy && s.y < floor && !ahead.clear ? 18 : 4) * dt);
    const slow = !active || s.y < ahead.top;
    s.speed = approach(s.speed, slow ? F.glideSpeed : F.maxSpeed, F.accel * dt);
    if (s.vy <= 0 && s.y + s.vy * dt <= under + 0.03) {
      s.airborne = false;
      s.vy = 0;
    }
  }
  s.x += Math.sin(s.yaw) * s.speed * dt;
  s.y += s.vy * dt;
  s.z += Math.cos(s.yaw) * s.speed * dt;
}
