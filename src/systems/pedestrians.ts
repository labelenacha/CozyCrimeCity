import { wrapAngle } from '../core/math';
import { PERSONALITIES, POPULATION, SPECIES, type PersonalityDef, type SpeciesDef } from '../data/npcs';
import { walkHeight, type Bench, type WalkGraph } from '../world/city/walk';
import type { Incident } from './incidents';

/**
 * Peatones animalitos (H4): pasean por los senderos, cruzan en los cruces peatonales cuando no
 * viene nadie, se sientan en bancas, miran vitrinas y conversan. Reaccionan al gatito (se apartan,
 * saludan) y a los vehículos que se les vienen encima (saltan a un lado y se asustan).
 * Lógica pura: sin Three.js ni Rapier.
 */

export type PedAnim = 'idle' | 'walk' | 'run' | 'sit' | 'wave' | 'scared' | 'chat' | 'look';
type Activity = 'walk' | 'wait' | 'sit' | 'window' | 'chat' | 'idle';
type Reaction = 'none' | 'dodge' | 'hop' | 'scared' | 'greet' | 'look';
type Plan = 'stroll' | 'bench' | 'window' | 'flee';

export interface Pedestrian {
  readonly id: string;
  readonly species: SpeciesDef;
  readonly personality: PersonalityDef;
  readonly color: string;
  readonly walkSpeed: number;
  x: number;
  y: number;
  z: number;
  facing: number;
  /** Velocidad horizontal del último paso (para animar). */
  vx: number;
  vz: number;
  plan: Plan;
  activity: Activity;
  reaction: Reaction;
  /** Nodos por recorrer; `node` es el último alcanzado. */
  path: string[];
  node: string;
  /** Punto final tras el camino (frente a la banca). */
  finalTarget: { x: number; z: number } | null;
  bench: number;
  timer: number;
  reactTimer: number;
  reactDirX: number;
  reactDirZ: number;
  lookX: number;
  lookZ: number;
  greetCooldown: number;
  chatCooldown: number;
  scareCooldown: number;
  nearPlayer: boolean;
  /** Está sobre un cruce peatonal. */
  crossing: boolean;
  /** Para el muestreo de baja frecuencia lejos del jugador. */
  sleep: number;
  /** Fase de animación (s). */
  animTime: number;
}

export interface PedVehicle {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  /** Del tráfico: ya frena por su cuenta ante los peatones. */
  ai: boolean;
}

export interface PedContext {
  time: number;
  player: { x: number; z: number; onFoot: boolean; speed: number };
  vehicles: readonly PedVehicle[];
  /** ¿Se puede cruzar ahora la calle de la celda `cell` entre esos dos puntos? */
  canCross(cell: string, ax: number, az: number, bx: number, bz: number): boolean;
  emit(incident: Incident): void;
}

const ARRIVE = 0.2;
const TURN_RATE = 8;
const RUN_FACTOR = 2.3;
const HOP_SPEED = 4.5;
export const HOP_TIME = 0.4;
const SCARED_TIME = 1.1;
const GREET_RADIUS = 3;
const GREET_TIME = 1.6;
const CHAT_RADIUS = 1.1;
const SEPARATION = 0.6;
/** Alto del asiento de la banca sobre la vereda (m). */
export const SEAT_HEIGHT = 0.3;

export class PedestrianSystem {
  readonly peds: Pedestrian[] = [];
  private readonly benchTaken: (string | null)[];
  private readonly windows: { node: string; x: number; z: number }[];
  private readonly walkIds: string[];
  private nextId = 0;

  constructor(
    private readonly walk: WalkGraph,
    private readonly benches: readonly Bench[],
    private readonly rng: () => number,
  ) {
    this.benchTaken = benches.map(() => null);
    this.windows = walk.windowSpots();
    this.walkIds = walk.walkableIds();
  }

  /** Crea hasta `count` peatones en nodos a distancia [minR, maxR] del punto. Devuelve cuántos. */
  spawnAround(px: number, pz: number, count: number, minR: number, maxR: number): number {
    const candidates = this.walkIds.filter((id) => {
      const n = this.walk.nodes.get(id)!;
      const d = Math.hypot(n.x - px, n.z - pz);
      return d >= minR && d <= maxR;
    });
    let made = 0;
    for (let tries = 0; made < count && tries < count * 6 && candidates.length > 0; tries++) {
      const id = candidates[Math.floor(this.rng() * candidates.length)]!;
      const n = this.walk.nodes.get(id)!;
      if (this.peds.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < 1)) continue;
      this.peds.push(this.create(id));
      made++;
    }
    return made;
  }

  /** Devuelve al pool a los que están lejos del jugador. Devuelve cuántos se fueron. */
  despawnFar(px: number, pz: number, radius: number): number {
    let removed = 0;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!;
      if (Math.hypot(p.x - px, p.z - pz) > radius) {
        this.freeBench(p);
        this.peds.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  /** Reacciona a un incidente (p. ej. un robo de auto cerca). */
  onIncident(inc: Incident): void {
    if (inc.type !== 'vehicle_stolen') return;
    for (const p of this.peds) {
      if (Math.hypot(p.x - inc.x, p.z - inc.z) > 9) continue;
      const mode = p.personality.onCrime;
      if (mode === 'ignore') continue;
      if (mode === 'look') {
        this.startLook(p, inc.x, inc.z, 2.5);
      } else {
        this.scare(p, inc.x, inc.z, null);
      }
    }
  }

  step(dt: number, ctx: PedContext): void {
    const { player } = ctx;
    for (const p of this.peds) {
      const far = Math.hypot(p.x - player.x, p.z - player.z) > POPULATION.simRadius;
      let h = dt;
      if (far) {
        // Lejos de la cámara: se simula 4 veces por segundo y sin reacciones.
        p.sleep += dt;
        if (p.sleep < 0.25) continue;
        h = p.sleep;
      }
      p.sleep = 0;
      p.greetCooldown = Math.max(0, p.greetCooldown - h);
      p.chatCooldown = Math.max(0, p.chatCooldown - h);
      p.scareCooldown = Math.max(0, p.scareCooldown - h);
      p.animTime += h;
      if (!far) this.react(p, ctx);
      this.act(p, h, ctx, far);
    }
  }

  /** Animación que corresponde al estado actual. */
  anim(p: Pedestrian): PedAnim {
    switch (p.reaction) {
      case 'hop':
      case 'scared':
        return 'scared';
      case 'greet':
        return 'wave';
      case 'look':
        return 'look';
      case 'dodge':
        return 'walk';
      default:
        break;
    }
    switch (p.activity) {
      case 'walk':
        return p.plan === 'flee' ? 'run' : 'walk';
      case 'sit':
        return 'sit';
      case 'chat':
        return 'chat';
      case 'window':
        return 'look';
      default:
        return 'idle';
    }
  }

  /* ---------- Reacciones ---------- */

  private react(p: Pedestrian, ctx: PedContext): void {
    if (p.reaction === 'hop' || p.reaction === 'scared') return;

    // Un vehículo rápido que se le viene encima (los del tráfico ya frenan solos).
    for (const v of ctx.vehicles) {
      if (v.ai || v.speed < 3 || p.scareCooldown > 0) continue;
      const rx = p.x - v.x;
      const rz = p.z - v.z;
      const dx = v.vx / v.speed;
      const dz = v.vz / v.speed;
      const along = rx * dx + rz * dz;
      const lateral = rx * dz - rz * dx;
      if (along > 0 && along < v.speed * 1.4 + 2 && Math.abs(lateral) < 1.6) {
        this.scare(p, v.x, v.z, { lateral, dx, dz });
        ctx.emit({ type: 'near_miss', x: p.x, z: p.z, time: ctx.time, actor: v.id, target: p.id });
        ctx.emit({ type: 'npc_scared', x: p.x, z: p.z, time: ctx.time, actor: v.id, target: p.id });
        return;
      }
    }

    const { player } = ctx;
    const dp = Math.hypot(p.x - player.x, p.z - player.z);
    const wasNear = p.nearPlayer;
    p.nearPlayer = player.onFoot && dp < GREET_RADIUS;

    // Saludar al gatito cuando se acerca (una tirada por acercamiento).
    if (p.nearPlayer && !wasNear && p.reaction === 'none' && p.greetCooldown === 0 && p.activity !== 'sit') {
      p.greetCooldown = 12;
      if (this.rng() < p.personality.greetChance) {
        p.reaction = 'greet';
        p.reactTimer = GREET_TIME;
        p.lookX = player.x;
        p.lookZ = player.z;
        return;
      }
    }

    // Apartarse si el gatito se le pone encima estando quieto.
    if (player.onFoot && dp < 0.7 && p.activity !== 'walk' && p.reaction === 'none') {
      if (p.activity === 'sit') this.standUp(p);
      const len = dp || 1;
      p.reaction = 'dodge';
      p.reactTimer = 0.4;
      p.reactDirX = (p.x - player.x) / len;
      p.reactDirZ = (p.z - player.z) / len;
      if (dp === 0) p.reactDirX = 1;
    }

    // Chismosos y compañía: conversar al cruzarse con otro peatón.
    if (p.activity === 'walk' && p.reaction === 'none' && p.chatCooldown === 0 && p.plan !== 'flee' && !p.crossing) {
      for (const o of this.peds) {
        if (o === p || o.activity !== 'walk' || o.reaction !== 'none' || o.chatCooldown > 0 || o.plan === 'flee' || o.crossing) continue;
        if (Math.hypot(o.x - p.x, o.z - p.z) > CHAT_RADIUS) continue;
        p.chatCooldown = o.chatCooldown = 15;
        if (this.rng() < Math.max(p.personality.chatChance, o.personality.chatChance) * 0.6) {
          const t = 3 + this.rng() * 2.5;
          for (const [a, b] of [[p, o], [o, p]] as const) {
            a.activity = 'chat';
            a.timer = t;
            a.lookX = b.x;
            a.lookZ = b.z;
          }
        }
        break;
      }
    }
  }

  private scare(p: Pedestrian, fromX: number, fromZ: number, vehicle: { lateral: number; dx: number; dz: number } | null): void {
    if (p.activity === 'sit') this.standUp(p);
    p.scareCooldown = 3;
    p.reaction = 'hop';
    p.reactTimer = HOP_TIME;
    if (vehicle) {
      // Salta perpendicular a la marcha del vehículo, hacia el lado donde ya estaba.
      const side = vehicle.lateral === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(vehicle.lateral);
      p.reactDirX = vehicle.dz * side;
      p.reactDirZ = -vehicle.dx * side;
    } else {
      const len = Math.hypot(p.x - fromX, p.z - fromZ) || 1;
      p.reactDirX = (p.x - fromX) / len;
      p.reactDirZ = (p.z - fromZ) / len;
    }
    p.lookX = fromX;
    p.lookZ = fromZ;
    if (p.activity === 'chat' || p.activity === 'window' || p.activity === 'wait') p.activity = 'idle';
  }

  private startLook(p: Pedestrian, x: number, z: number, time: number): void {
    if (p.reaction === 'hop' || p.reaction === 'scared') return;
    p.reaction = 'look';
    p.reactTimer = time;
    p.lookX = x;
    p.lookZ = z;
  }

  /* ---------- Movimiento y rutinas ---------- */

  private act(p: Pedestrian, dt: number, ctx: PedContext, far: boolean): void {
    p.vx = 0;
    p.vz = 0;

    if (p.reaction !== 'none') {
      p.reactTimer -= dt;
      if (p.reaction === 'hop' || p.reaction === 'dodge') {
        const speed = p.reaction === 'hop' ? HOP_SPEED : 2;
        this.move(p, p.reactDirX * speed, p.reactDirZ * speed, dt, false);
      } else {
        this.turnTowards(p, Math.atan2(p.lookX - p.x, p.lookZ - p.z), dt);
      }
      if (p.reactTimer <= 0) {
        if (p.reaction === 'hop') {
          p.reaction = 'scared';
          p.reactTimer = SCARED_TIME;
        } else {
          const wasScared = p.reaction === 'scared';
          p.reaction = 'none';
          if (wasScared && p.personality.onCrime === 'flee') this.planFlee(p, p.lookX, p.lookZ);
          else this.resumePath(p);
        }
      }
      return;
    }

    switch (p.activity) {
      case 'sit':
      case 'window':
      case 'idle':
      case 'chat':
        if (p.activity === 'chat' || p.activity === 'window') {
          this.turnTowards(p, Math.atan2(p.lookX - p.x, p.lookZ - p.z), dt);
        }
        p.timer -= dt;
        if (p.timer <= 0) {
          if (p.activity === 'sit') this.standUp(p);
          if (p.activity === 'chat') p.activity = 'walk';
          else this.newPlan(p);
        }
        return;
      case 'wait': {
        const next = p.path[0];
        const a = this.walk.nodes.get(p.node)!;
        const b = next ? this.walk.nodes.get(next) : undefined;
        const link = next ? this.walk.link(p.node, next) : undefined;
        if (!b || !link?.cell || ctx.canCross(link.cell, a.x, a.z, b.x, b.z)) {
          p.activity = 'walk';
          p.crossing = !!b;
        } else {
          this.turnTowards(p, Math.atan2(b.x - p.x, b.z - p.z), dt);
        }
        return;
      }
      case 'walk':
        this.walkStep(p, dt, ctx, far);
        return;
    }
  }

  private walkStep(p: Pedestrian, dt: number, ctx: PedContext, far: boolean): void {
    const nextId = p.path[0];
    let tx: number;
    let tz: number;
    if (nextId) {
      if (!p.crossing) {
        const link = this.walk.link(p.node, nextId);
        if (link?.crosswalk) {
          // Llegó a la esquina: a cruzar solo si no viene nadie.
          const a = this.walk.nodes.get(p.node)!;
          const b = this.walk.nodes.get(nextId)!;
          if (Math.hypot(p.x - a.x, p.z - a.z) < 0.5 && link.cell && !ctx.canCross(link.cell, a.x, a.z, b.x, b.z)) {
            p.activity = 'wait';
            return;
          }
          p.crossing = true;
        }
      }
      const n = this.walk.nodes.get(nextId)!;
      tx = n.x;
      tz = n.z;
    } else if (p.finalTarget) {
      tx = p.finalTarget.x;
      tz = p.finalTarget.z;
    } else {
      this.arrive(p);
      return;
    }

    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    const speed = p.walkSpeed * (p.plan === 'flee' ? RUN_FACTOR : 1);
    if (dist < ARRIVE) {
      if (nextId) {
        p.path.shift();
        p.node = nextId;
        p.crossing = false;
      } else {
        p.finalTarget = null;
      }
      return;
    }
    let vx = (dx / dist) * Math.min(speed, dist / dt);
    let vz = (dz / dist) * Math.min(speed, dist / dt);

    if (!far) {
      // Se aparta del gatito a pie (según su personalidad) y de los otros peatones.
      const { player } = ctx;
      const pdx = p.x - player.x;
      const pdz = p.z - player.z;
      const pd = Math.hypot(pdx, pdz);
      const avoid = p.personality.avoidRadius;
      if (player.onFoot && pd < avoid && pd > 1e-3) {
        const k = ((avoid - pd) / avoid) * speed * 1.5;
        vx += (pdx / pd) * k;
        vz += (pdz / pd) * k;
      }
      if (!p.crossing) {
        for (const o of this.peds) {
          if (o === p) continue;
          const ox = p.x - o.x;
          const oz = p.z - o.z;
          const od = Math.hypot(ox, oz);
          if (od < SEPARATION && od > 1e-3) {
            const k = ((SEPARATION - od) / SEPARATION) * speed * 0.8;
            vx += (ox / od) * k;
            vz += (oz / od) * k;
          }
        }
      }
    }
    this.move(p, vx, vz, dt, true);

    // Altura: la calzada del cruce peatonal está más baja que la vereda.
    if (p.crossing && nextId) {
      const a = this.walk.nodes.get(p.node)!;
      const b = this.walk.nodes.get(nextId)!;
      const fromEnds = Math.min(Math.hypot(p.x - a.x, p.z - a.z), Math.hypot(p.x - b.x, p.z - b.z));
      p.y = walkHeight(true, fromEnds);
    } else {
      p.y = walkHeight(false, 0);
    }
  }

  private move(p: Pedestrian, vx: number, vz: number, dt: number, face: boolean): void {
    p.x += vx * dt;
    p.z += vz * dt;
    p.vx = vx;
    p.vz = vz;
    if (face && Math.hypot(vx, vz) > 0.05) this.turnTowards(p, Math.atan2(vx, vz), dt);
  }

  private turnTowards(p: Pedestrian, target: number, dt: number): void {
    const d = wrapAngle(target - p.facing);
    p.facing = wrapAngle(p.facing + Math.sign(d) * Math.min(Math.abs(d), TURN_RATE * dt));
  }

  private arrive(p: Pedestrian): void {
    if (p.plan === 'bench' && p.bench >= 0) {
      const b = this.benches[p.bench]!;
      p.activity = 'sit';
      p.timer = 6 + this.rng() * 8;
      p.x = b.x;
      p.z = b.z;
      p.y = walkHeight(false, 0) + SEAT_HEIGHT;
      p.facing = b.facing;
      return;
    }
    if (p.plan === 'window') {
      p.activity = 'window';
      p.timer = 3 + this.rng() * 3;
      return;
    }
    p.activity = 'idle';
    p.timer = 0.5 + this.rng() * 1.5;
  }

  private standUp(p: Pedestrian): void {
    if (p.bench >= 0) {
      const b = this.benches[p.bench]!;
      // Un pasito al frente de la banca.
      p.x = b.x + Math.sin(b.facing) * 0.5;
      p.z = b.z + Math.cos(b.facing) * 0.5;
    }
    p.y = walkHeight(false, 0);
    this.freeBench(p);
    p.activity = 'idle';
    p.timer = 0.3;
  }

  private freeBench(p: Pedestrian): void {
    if (p.bench >= 0 && this.benchTaken[p.bench] === p.id) this.benchTaken[p.bench] = null;
    p.bench = -1;
  }

  /** Tras una reacción: vuelve al nodo más cercano y retoma lo que hacía. */
  private resumePath(p: Pedestrian): void {
    if (p.activity === 'sit') return;
    const back = this.walk.nearest(p.x, p.z);
    p.node = back.id;
    p.crossing = false;
    if (p.activity === 'walk' && p.path.length > 0) {
      // Vuelve a la vereda y sigue su camino.
      const rest = this.walk.path(back.id, p.path[p.path.length - 1]!);
      if (rest !== null) {
        p.path = [back.id, ...rest];
        return;
      }
    }
    this.newPlan(p);
  }

  private planFlee(p: Pedestrian, fromX: number, fromZ: number): void {
    this.freeBench(p);
    const start = this.walk.nearest(p.x, p.z);
    let best = start.id;
    let bestD = -1;
    for (let i = 0; i < 8; i++) {
      const id = this.walkIds[Math.floor(this.rng() * this.walkIds.length)]!;
      const n = this.walk.nodes.get(id)!;
      const d = Math.hypot(n.x - fromX, n.z - fromZ);
      if (d > bestD) {
        bestD = d;
        best = id;
      }
    }
    p.plan = 'flee';
    p.node = start.id;
    // Primero vuelve al nodo, después sigue el camino.
    p.path = [start.id, ...(this.walk.path(start.id, best) ?? [])];
    p.finalTarget = null;
    p.activity = 'walk';
    p.crossing = false;
  }

  private newPlan(p: Pedestrian): void {
    this.choosePlan(p);
    // Si quedó lejos de su nodo (tras saltar o levantarse), primero vuelve a él.
    const n = this.walk.nodes.get(p.node)!;
    if (p.activity === 'walk' && p.path[0] !== p.node && Math.hypot(p.x - n.x, p.z - n.z) > 0.5) p.path.unshift(p.node);
  }

  private choosePlan(p: Pedestrian): void {
    const r = this.rng();
    const pers = p.personality;
    p.finalTarget = null;
    p.crossing = false;
    p.activity = 'walk';
    if (r < pers.benchChance) {
      const free = this.benches.map((_, i) => i).filter((i) => this.benchTaken[i] === null);
      if (free.length > 0) {
        const i = free[Math.floor(this.rng() * free.length)]!;
        const b = this.benches[i]!;
        const path = this.walk.path(p.node, b.node);
        if (path) {
          this.benchTaken[i] = p.id;
          p.bench = i;
          p.plan = 'bench';
          p.path = path;
          // Se acerca por delante de la banca.
          p.finalTarget = { x: b.x + Math.sin(b.facing) * 0.5, z: b.z + Math.cos(b.facing) * 0.5 };
          return;
        }
      }
    } else if (r < pers.benchChance + pers.windowChance && this.windows.length > 0) {
      const w = this.windows[Math.floor(this.rng() * this.windows.length)]!;
      const path = this.walk.path(p.node, w.node);
      if (path) {
        p.plan = 'window';
        p.path = path;
        p.lookX = w.x;
        p.lookZ = w.z;
        return;
      }
    }
    p.plan = 'stroll';
    for (let tries = 0; tries < 4; tries++) {
      const id = this.walkIds[Math.floor(this.rng() * this.walkIds.length)]!;
      const path = this.walk.path(p.node, id);
      if (path && path.length > 0) {
        p.path = path;
        return;
      }
    }
    p.path = [];
    p.activity = 'idle';
    p.timer = 1;
  }

  private create(nodeId: string): Pedestrian {
    const rng = this.rng;
    const species = SPECIES[Math.floor(rng() * SPECIES.length)]!;
    const personality = pickWeighted(Object.values(PERSONALITIES), rng);
    const n = this.walk.nodes.get(nodeId)!;
    const [lo, hi] = species.walkSpeed;
    const p: Pedestrian = {
      id: `ped-${this.nextId++}`,
      species,
      personality,
      color: species.colors[Math.floor(rng() * species.colors.length)]!,
      walkSpeed: lo + (hi - lo) * rng(),
      x: n.x,
      y: n.y,
      z: n.z,
      facing: rng() * Math.PI * 2 - Math.PI,
      vx: 0,
      vz: 0,
      plan: 'stroll',
      activity: 'idle',
      reaction: 'none',
      path: [],
      node: nodeId,
      finalTarget: null,
      bench: -1,
      timer: rng() * 1.5,
      reactTimer: 0,
      reactDirX: 0,
      reactDirZ: 0,
      lookX: 0,
      lookZ: 0,
      greetCooldown: 0,
      chatCooldown: 5 + rng() * 10,
      scareCooldown: 0,
      nearPlayer: false,
      crossing: false,
      sleep: 0,
      animTime: rng() * 10,
    };
    return p;
  }
}

function pickWeighted<T extends { weight: number }>(items: readonly T[], rng: () => number): T {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = rng() * total;
  for (const it of items) {
    r -= it.weight;
    if (r <= 0) return it;
  }
  return items[items.length - 1]!;
}
