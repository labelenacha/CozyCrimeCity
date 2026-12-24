import { CURB } from '../data/city-pieces';
import type { BeachTowel, VolleyballCourt } from '../world/city/walk';

/**
 * Pelotas de playa y partidos de vóley playa para NPCs (lógica pura, sin Three.js ni Rapier).
 * - Cada cancha de vóley tiene su pelota: si hay al menos un NPC jugando en cada lado de la red,
 *   pelotean en arco sobre la red con saltitos y giros de la pelota.
 * - También se colocan pelotas sueltas cerca de las toallas para patear por la arena.
 * - El jugador (caminando o golpeando) y los vehículos pueden patear o desviar cualquier pelota.
 */

export const BEACH_BALL_RADIUS = 0.26;
export const VOLLEY_HIT_HEIGHT = CURB + 0.92;
export const VOLLEY_HOP_TIME = 0.38;

export type BeachBallState = 'idle' | 'rally' | 'loose';

export interface BeachBall {
  readonly id: string;
  /** Índice de la cancha a la que pertenece, o -1 si es una pelota suelta en la arena. */
  readonly courtIndex: number;
  readonly homeX: number;
  readonly homeZ: number;
  readonly radius: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  state: BeachBallState;
  /** Datos del vuelo actual durante un rally de vóley. */
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  peakY: number;
  flightTime: number;
  elapsed: number;
  targetSide: -1 | 1;
  targetPedId: string | null;
  rallyCount: number;
  /** Tiempo que lleva quieta estando suelta (para reanudar el partido en cancha). */
  looseIdle: number;
  /** Enfriamiento breve tras ser pateada por el jugador para evitar múltiples choques por frame. */
  kickCooldown: number;
}

export interface VolleyPlayerRef {
  readonly id: string;
  readonly court: number;
  readonly side: -1 | 1;
  readonly x: number;
  readonly z: number;
}

export interface BeachVolleyContext {
  player: { x: number; z: number; onFoot: boolean; speed: number };
  vehicles: readonly { x: number; z: number; vx: number; vz: number; speed: number; halfLength?: number; halfWidth?: number }[];
  players: readonly VolleyPlayerRef[];
  /** Notifica que un NPC acaba de golpear la pelota (para animar su saltito). */
  onNpcHit?: (pedId: string) => void;
  /** Sugiere a qué coordenada (x, z) puede correrse el NPC receptor mientras llega la pelota. */
  onAimTarget?: (pedId: string, x: number, z: number) => void;
}

const BALL_GRAVITY = -9.5;
const BALL_BOUNCE = 0.68;
const SAND_DRAG = 1.65;
const AIR_DRAG = 0.22;
const LOOSE_RESET_TIME = 3.5;

export class BeachVolleyballSystem {
  readonly balls: BeachBall[] = [];
  private readonly boundX: number;
  private readonly boundZ: number;

  constructor(
    readonly courts: readonly VolleyballCourt[],
    towels: readonly BeachTowel[],
    private readonly rng: () => number,
    bounds: { maxX?: number; maxZ?: number } = {},
  ) {
    this.boundX = bounds.maxX ?? 58;
    this.boundZ = bounds.maxZ ?? 46;

    // Una pelota por cancha de vóley playa.
    for (let i = 0; i < courts.length; i++) {
      const c = courts[i]!;
      this.balls.push(this.makeBall(`volley-ball-${i}`, i, c.x - 0.85, c.z));
    }

    // Hasta 3 pelotas de playa adicionales repartidas cerca de toallas (para ambiente e interacción).
    const step = Math.max(1, Math.floor(towels.length / 3));
    let extras = 0;
    for (let i = 0; i < towels.length && extras < 3; i += step) {
      const t = towels[i]!;
      const bx = t.x + (extras % 2 === 0 ? 0.85 : -0.85);
      const bz = t.z + 0.35;
      if (courts.some((c) => Math.hypot(c.x - bx, c.z - bz) < 3.2)) continue;
      this.balls.push(this.makeBall(`beach-ball-${extras++}`, -1, bx, bz));
    }
  }

  private makeBall(id: string, courtIndex: number, x: number, z: number): BeachBall {
    return {
      id,
      courtIndex,
      homeX: x,
      homeZ: z,
      radius: BEACH_BALL_RADIUS,
      x,
      y: CURB + BEACH_BALL_RADIUS,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      rotX: 0,
      rotY: this.rng() * Math.PI * 2,
      rotZ: 0,
      state: 'idle',
      fromX: x,
      fromY: VOLLEY_HIT_HEIGHT,
      fromZ: z,
      toX: x,
      toY: VOLLEY_HIT_HEIGHT,
      toZ: z,
      peakY: CURB + 2.5,
      flightTime: 1.15,
      elapsed: 0,
      targetSide: 1,
      targetPedId: null,
      rallyCount: 0,
      looseIdle: 0,
      kickCooldown: 0,
    };
  }

  /** El jugador golpea/patea una pelota cercana al frente. Devuelve el id de la pelota o `null`. */
  kickNear(x: number, z: number, facing: number, reach = 1.65): string | null {
    let best: BeachBall | null = null;
    let bestD = Infinity;
    for (const b of this.balls) {
      if (b.y > CURB + 1.55) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d <= reach && d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) return null;
    const dx = best.x - x;
    const dz = best.z - z;
    const len = Math.hypot(dx, dz);
    const dirX = len > 0.05 ? dx / len : Math.sin(facing);
    const dirZ = len > 0.05 ? dz / len : Math.cos(facing);
    this.launchLoose(best, dirX * 6.2, 4.8, dirZ * 6.2);
    return best.id;
  }

  step(dt: number, ctx: BeachVolleyContext): void {
    // Agrupar jugadores activos por cancha y lado.
    const byCourt = new Map<number, { left: VolleyPlayerRef[]; right: VolleyPlayerRef[] }>();
    for (const p of ctx.players) {
      if (p.court < 0) continue;
      let entry = byCourt.get(p.court);
      if (!entry) {
        entry = { left: [], right: [] };
        byCourt.set(p.court, entry);
      }
      if (p.side === -1) entry.left.push(p);
      else entry.right.push(p);
    }

    for (const ball of this.balls) {
      ball.kickCooldown = Math.max(0, ball.kickCooldown - dt);

      // Interacción física con jugador a pie y vehículos (patear / desviar la pelota).
      if (this.checkExternalKick(ball, ctx)) continue;

      if (ball.state === 'loose') {
        this.stepLoose(ball, dt, byCourt.get(ball.courtIndex), ctx);
        continue;
      }

      if (ball.courtIndex < 0) {
        // Pelota casual en reposo sobre la arena.
        ball.y = CURB + ball.radius;
        continue;
      }

      const roster = byCourt.get(ball.courtIndex);
      const hasMatch = !!roster && roster.left.length > 0 && roster.right.length > 0;

      if (ball.state === 'idle') {
        ball.y = CURB + ball.radius;
        if (hasMatch && roster) {
          // Empieza un saque desde el lado izquierdo hacia el derecho.
          const server = roster.left[Math.floor(this.rng() * roster.left.length)]!;
          const receiver = roster.right[Math.floor(this.rng() * roster.right.length)]!;
          ball.rallyCount = 0;
          this.serveTo(ball, server, receiver, ctx);
        }
        continue;
      }

      // Estado 'rally': vuelo parabólico limpio sobre la red.
      ball.elapsed += dt;
      const u = Math.min(1, ball.elapsed / Math.max(0.2, ball.flightTime));
      const prevX = ball.x;
      const prevY = ball.y;
      const prevZ = ball.z;
      const arc = ball.peakY - (ball.fromY + ball.toY) * 0.5;
      ball.x = ball.fromX + (ball.toX - ball.fromX) * u;
      ball.z = ball.fromZ + (ball.toZ - ball.fromZ) * u;
      ball.y = ball.fromY + (ball.toY - ball.fromY) * u + 4 * arc * u * (1 - u);
      ball.vx = (ball.x - prevX) / Math.max(dt, 1e-4);
      ball.vy = (ball.y - prevY) / Math.max(dt, 1e-4);
      ball.vz = (ball.z - prevZ) / Math.max(dt, 1e-4);
      ball.rotZ -= ball.vx * dt * 2.2;
      ball.rotX += ball.vz * dt * 2.2;
      ball.rotY += dt * 1.4;

      if (u >= 1) {
        const receivers = roster ? (ball.targetSide === -1 ? roster.left : roster.right) : [];
        const hitters = roster ? (ball.targetSide === -1 ? roster.right : roster.left) : [];
        const receiver =
          receivers.find((r) => r.id === ball.targetPedId) ??
          (receivers.length > 0 ? receivers[Math.floor(this.rng() * receivers.length)]! : null);
        const nextTarget = hitters.length > 0 ? hitters[Math.floor(this.rng() * hitters.length)]! : null;

        if (receiver && nextTarget) {
          ball.rallyCount++;
          this.serveTo(ball, receiver, nextTarget, ctx);
        } else {
          // Alguien dejó la cancha en medio del punto: la pelota cae rebotando en la arena.
          this.launchLoose(ball, ball.vx * 0.5, Math.min(-0.8, ball.vy * 0.4), ball.vz * 0.5);
        }
      }
    }
  }

  private serveTo(
    ball: BeachBall,
    hitter: VolleyPlayerRef,
    receiver: VolleyPlayerRef,
    ctx: BeachVolleyContext,
  ): void {
    const court = this.courts[ball.courtIndex]!;
    const jitterX = (this.rng() - 0.5) * 0.45;
    const jitterZ = (this.rng() - 0.5) * 0.65;
    const targetX = receiver.x + jitterX;
    const targetZ = Math.max(court.z - 1.35, Math.min(court.z + 1.35, receiver.z + jitterZ));

    ball.state = 'rally';
    ball.fromX = hitter.x;
    ball.fromY = VOLLEY_HIT_HEIGHT;
    ball.fromZ = hitter.z;
    ball.toX = targetX;
    ball.toY = VOLLEY_HIT_HEIGHT;
    ball.toZ = targetZ;
    ball.peakY = CURB + 2.35 + this.rng() * 0.55;
    ball.flightTime = 1.05 + this.rng() * 0.3;
    ball.elapsed = 0;
    ball.targetSide = receiver.side;
    ball.targetPedId = receiver.id;
    ball.x = ball.fromX;
    ball.y = ball.fromY;
    ball.z = ball.fromZ;
    ball.looseIdle = 0;

    ctx.onNpcHit?.(hitter.id);
    ctx.onAimTarget?.(receiver.id, targetX, targetZ);
  }

  private checkExternalKick(ball: BeachBall, ctx: BeachVolleyContext): boolean {
    if (ball.kickCooldown > 0) return false;
    const { player } = ctx;
    if (player.onFoot && ball.y <= CURB + 1.25) {
      const dx = ball.x - player.x;
      const dz = ball.z - player.z;
      const d = Math.hypot(dx, dz);
      if (d < ball.radius + 0.4) {
        const len = d > 1e-3 ? d : 1;
        const speed = Math.max(3.4, player.speed * 1.45);
        this.launchLoose(ball, (dx / len) * speed, 3.2 + Math.min(1.6, player.speed * 0.35), (dz / len) * speed);
        return true;
      }
    }
    if (ball.y <= CURB + 1.45) {
      for (const v of ctx.vehicles) {
        if (v.speed < 0.4) continue;
        const dx = ball.x - v.x;
        const dz = ball.z - v.z;
        const reach = Math.max(v.halfLength ?? 1.1, v.halfWidth ?? 0.65) + ball.radius;
        const d = Math.hypot(dx, dz);
        if (d < reach) {
          const len = d > 1e-3 ? d : 1;
          const speed = Math.min(11, Math.max(4.5, v.speed * 1.35));
          this.launchLoose(ball, (dx / len) * speed + v.vx * 0.3, 4.2 + Math.min(2.5, v.speed * 0.25), (dz / len) * speed + v.vz * 0.3);
          return true;
        }
      }
    }
    return false;
  }

  private launchLoose(ball: BeachBall, vx: number, vy: number, vz: number): void {
    ball.state = 'loose';
    ball.vx = vx;
    ball.vy = vy;
    ball.vz = vz;
    ball.targetPedId = null;
    ball.looseIdle = 0;
    ball.kickCooldown = 0.28;
  }

  private stepLoose(
    ball: BeachBall,
    dt: number,
    roster: { left: VolleyPlayerRef[]; right: VolleyPlayerRef[] } | undefined,
    ctx: BeachVolleyContext,
  ): void {
    const floor = CURB + ball.radius;
    ball.vy += BALL_GRAVITY * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;

    if (ball.y <= floor) {
      ball.y = floor;
      if (Math.abs(ball.vy) > 0.55) {
        ball.vy = -ball.vy * BALL_BOUNCE;
      } else {
        ball.vy = 0;
      }
      const drag = Math.exp(-SAND_DRAG * dt);
      ball.vx *= drag;
      ball.vz *= drag;
    } else {
      const drag = Math.exp(-AIR_DRAG * dt);
      ball.vx *= drag;
      ball.vz *= drag;
    }

    // Rebote suave en los bordes del mapa.
    if (Math.abs(ball.x) > this.boundX) {
      ball.x = Math.sign(ball.x) * this.boundX;
      ball.vx = -ball.vx * 0.6;
    }
    if (Math.abs(ball.z) > this.boundZ) {
      ball.z = Math.sign(ball.z) * this.boundZ;
      ball.vz = -ball.vz * 0.6;
    }

    ball.rotZ -= (ball.vx * dt) / ball.radius;
    ball.rotX += (ball.vz * dt) / ball.radius;

    const horizSpeed = Math.hypot(ball.vx, ball.vz);
    if (horizSpeed < 0.08 && ball.vy === 0) {
      ball.vx = 0;
      ball.vz = 0;
      ball.looseIdle += dt;
      // Si es pelota de cancha y hay jugadores esperando, se devuelve a la cancha tras unos segundos.
      if (ball.courtIndex >= 0 && ball.looseIdle >= LOOSE_RESET_TIME) {
        if (roster && roster.left.length > 0 && roster.right.length > 0) {
          const server = roster.left[Math.floor(this.rng() * roster.left.length)]!;
          const receiver = roster.right[Math.floor(this.rng() * roster.right.length)]!;
          ball.rallyCount = 0;
          this.serveTo(ball, server, receiver, ctx);
        } else {
          ball.state = 'idle';
          ball.x = ball.homeX;
          ball.z = ball.homeZ;
          ball.y = floor;
          ball.looseIdle = 0;
        }
      }
    } else {
      ball.looseIdle = 0;
    }
  }
}
