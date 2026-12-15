import { wrapAngle } from '../core/math';
import { BUBBLE, CONFETTI_PUSH, KO, PLAYER_ATTACK, RETALIATE, RUN_OVER, WITNESS } from '../data/combat';
import { PERSONALITIES, POPULATION, SPECIES, type PersonalityDef, type SpeciesDef } from '../data/npcs';
import { POLICE } from '../data/wanted';
import { walkHeight, type Bench, type WalkGraph } from '../world/city/walk';
import type { WeaponId } from '../data/weapons';
import type { Incident } from './incidents';

/**
 * Peatones animalitos (H4): pasean por los senderos, cruzan en los cruces peatonales cuando no
 * viene nadie, se sientan en bancas, miran vitrinas y conversan. Reaccionan al gatito (se apartan,
 * saludan) y a los vehículos que se les vienen encima (saltan a un lado y se asustan).
 * H5: reciben golpes (mareo → K.O. → se levantan, o *puff*), salen volando si los atropellan,
 * los valientes devuelven el empujón y los testigos huyen o llaman a la policía.
 * Lógica pura: sin Three.js ni Rapier.
 */

export type PedAnim =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'wave'
  | 'scared'
  | 'chat'
  | 'look'
  | 'dizzy'
  | 'knocked'
  | 'airborne'
  | 'getup'
  | 'bubbled';
type Activity = 'walk' | 'wait' | 'sit' | 'window' | 'chat' | 'idle';
type Reaction =
  | 'none'
  | 'dodge'
  | 'hop'
  | 'scared'
  | 'greet'
  | 'look'
  | 'dizzy'
  | 'knocked'
  | 'airborne'
  | 'getup'
  | 'shove'
  | 'poof'
  | 'bubbled';

/** Reacciones de travesura: mientras dura una, el peatón no hace caso a nada más. */
const DOWN: ReadonlySet<Reaction> = new Set(['dizzy', 'knocked', 'airborne', 'getup', 'shove', 'poof', 'bubbled']);
/** ¿Está mareado, K.O., volando o en una burbuja (no puede hacer nada más)? */
export function isDown(p: Pick<Pedestrian, 'reaction'>): boolean {
  return DOWN.has(p.reaction);
}
/** En estas no se lo puede volver a atropellar. */
const GROUNDED_KO: ReadonlySet<Reaction> = new Set(['knocked', 'airborne', 'getup', 'poof']);
type Plan = 'stroll' | 'bench' | 'window' | 'flee' | 'chase';
/** Civil o perrito policía (H7). */
export type PedRole = 'civilian' | 'police';

export interface Pedestrian {
  readonly id: string;
  /** Civil o perrito policía (H7). */
  readonly role: PedRole;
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
  /** Velocidad vertical durante un vuelo (m/s). */
  vy: number;
  /** Ya rebotó una vez en el vuelo actual. */
  bounced: boolean;
  /** Altura del suelo donde aterriza tras un vuelo (m). */
  groundY: number;
  /** Empujón horizontal de un golpe o atropello (m/s). */
  pushX: number;
  pushZ: number;
  /** Momento del último golpe (s de juego). */
  lastHit: number;
  /** Al terminar el mareo devuelve el empujón (solo valientes). */
  retaliate: boolean;
  /** Último aviso a la policía (s de juego). */
  lastPoliceCall: number;
  /** Terminó su *puff*: se quita en este paso. */
  gone: boolean;
  /** Policía (H7): hacia dónde persigue (`null` = no persigue), a qué velocidad y cuándo replanifica. */
  chase: { x: number; z: number } | null;
  chaseSpeed: number;
  chaseReplan: number;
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
  /** Medio largo y medio ancho de la carrocería (m); por defecto, los del auto compacto. */
  halfLength?: number;
  halfWidth?: number;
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

  /** Civiles (los policías no cuentan para la población). */
  civilianCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.role === 'civilian') n++;
    return n;
  }

  /** Crea un perrito policía en el nodo caminable más cercano a (x, z). */
  spawnOfficer(x: number, z: number): Pedestrian {
    const p = this.create(this.walk.nearest(x, z).id, 'police');
    this.peds.push(p);
    return p;
  }

  /** Crea un perrito policía en un nodo a distancia [minR, maxR] del punto, o `null` si no hay lugar. */
  spawnOfficerAround(px: number, pz: number, minR: number, maxR: number): Pedestrian | null {
    const candidates = this.walkIds.filter((id) => {
      const n = this.walk.nodes.get(id)!;
      const d = Math.hypot(n.x - px, n.z - pz);
      return d >= minR && d <= maxR;
    });
    for (let tries = 0; tries < 8 && candidates.length > 0; tries++) {
      const id = candidates[Math.floor(this.rng() * candidates.length)]!;
      const n = this.walk.nodes.get(id)!;
      if (this.peds.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < 1)) continue;
      const p = this.create(id, 'police');
      this.peds.push(p);
      return p;
    }
    return null;
  }

  /**
   * Policía (H7): persigue a `target` a `speed` m/s, o deja de perseguir con `null` y vuelve a pasear.
   * Se puede llamar seguido: solo cambia el objetivo.
   */
  setChase(p: Pedestrian, target: { x: number; z: number } | null, speed = p.walkSpeed): void {
    if (target) {
      p.chase = { x: target.x, z: target.z };
      p.chaseSpeed = speed;
      if (p.plan !== 'chase') {
        if (p.activity === 'sit') this.standUp(p);
        this.freeBench(p);
        p.plan = 'chase';
        p.path = [];
        p.finalTarget = null;
        p.chaseReplan = 0;
        if (p.activity !== 'walk' && p.activity !== 'wait') p.activity = 'walk';
      }
      return;
    }
    if (p.plan !== 'chase') return;
    p.chase = null;
    p.plan = 'stroll';
    p.node = this.walk.nearest(p.x, p.z).id;
    p.path = [];
    p.finalTarget = null;
    p.crossing = false;
    if (!DOWN.has(p.reaction)) this.newPlan(p);
  }

  /** Devuelve al pool a los que están lejos del jugador. Devuelve cuántos se fueron. */
  despawnFar(px: number, pz: number, radius: number): number {
    let removed = 0;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!;
      if (p.gone || Math.hypot(p.x - px, p.z - pz) > radius) {
        this.freeBench(p);
        this.peds.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Reacciona a un incidente cercano (robo de auto, golpe, atropello). Los testigos tímidos
   * huyen y los chismosos se quedan mirando; ante una travesura, además llaman a la policía.
   */
  onIncident(inc: Incident, emit?: (incident: Incident) => void): void {
    const mischief = inc.type === 'npc_hit' || inc.type === 'npc_run_over' || inc.type === 'npc_shot';
    if (inc.type !== 'vehicle_stolen' && !mischief) return;
    for (const p of this.peds) {
      if (p.id === inc.target || p.role === 'police' || DOWN.has(p.reaction)) continue;
      if (Math.hypot(p.x - inc.x, p.z - inc.z) > WITNESS.radius) continue;
      const mode = p.personality.onCrime;
      if (mode === 'ignore') continue;
      if (mode === 'look') {
        this.startLook(p, inc.x, inc.z, 2.5);
        if (mischief && emit && inc.time - p.lastPoliceCall >= WITNESS.policeCooldown) {
          p.lastPoliceCall = inc.time;
          emit({ type: 'police_called', x: p.x, z: p.z, time: inc.time, actor: p.id, target: inc.target });
        }
      } else {
        this.scare(p, inc.x, inc.z, null);
      }
    }
  }

  /** ¿La banca `i` está libre? */
  isBenchFree(i: number): boolean {
    return this.benchTaken[i] === null;
  }

  /**
   * El gatito le pega a un peatón desde (fromX, fromZ). Devuelve en qué quedó, o `null` si no
   * existe o no se le puede pegar (vuela o ya hace *puff*).
   */
  hit(
    id: string,
    fromX: number,
    fromZ: number,
    combo: 1 | 2,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): 'dizzy' | 'knocked' | 'poof' | null {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.reaction === 'airborne' || p.reaction === 'poof') return null;
    ctx.emit({
      type: 'npc_hit',
      x: p.x,
      z: p.z,
      time: ctx.time,
      actor: 'player',
      target: p.id,
      detail: combo === 2 ? 'bonk' : 'poc',
    });
    if (p.reaction === 'knocked' || p.reaction === 'getup') return this.poof(p, ctx);
    const ko = combo === 2 || ctx.time - p.lastHit <= KO.hitMemory;
    this.strike(p, fromX, fromZ, PLAYER_ATTACK.push[combo - 1]!, ctx.time);
    if (ko) {
      this.knockOut(p, ctx, 'player');
      return 'knocked';
    }
    this.daze(p);
    return 'dizzy';
  }

  /**
   * Un proyectil del gatito alcanza a un peatón (disparado desde fromX, fromZ). La burbuja lo
   * envuelve y flota; el confeti, o una burbuja estando mareado, lo deja K.O.; estando K.O., *puff*.
   */
  shoot(
    id: string,
    fromX: number,
    fromZ: number,
    weapon: WeaponId,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): 'bubbled' | 'dizzy' | 'knocked' | 'poof' | null {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.reaction === 'airborne' || p.reaction === 'poof') return null;
    ctx.emit({ type: 'npc_shot', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: weapon });
    if (p.reaction === 'knocked' || p.reaction === 'getup') return this.poof(p, ctx);
    const wasDown = p.reaction === 'bubbled' || p.reaction === 'dizzy';
    const ko = weapon === 'confetti' || wasDown || ctx.time - p.lastHit <= KO.hitMemory;
    this.strike(p, fromX, fromZ, weapon === 'confetti' ? CONFETTI_PUSH : BUBBLE.push, ctx.time);
    if (ko) {
      this.knockOut(p, ctx, 'player');
      return 'knocked';
    }
    p.reaction = 'bubbled';
    p.reactTimer = BUBBLE.floatTime;
    p.retaliate = p.role === 'civilian' && p.personality.id === 'brave' && this.rng() < RETALIATE.chance;
    return 'bubbled';
  }

  /** Pegarle a alguien en el suelo: desaparece en un *puff* (nunca queda tirado). */
  private poof(p: Pedestrian, ctx: Pick<PedContext, 'time' | 'emit'>): 'poof' {
    p.reaction = 'poof';
    p.reactTimer = KO.poofTime;
    p.pushX = p.pushZ = 0;
    this.freeBench(p);
    ctx.emit({ type: 'npc_poofed', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id });
    return 'poof';
  }

  /** Interrumpe lo que hacía y lo empuja lejos de (fromX, fromZ). */
  private strike(p: Pedestrian, fromX: number, fromZ: number, push: number, time: number): void {
    this.settle(p);
    if (p.activity === 'sit') this.standUp(p);
    if (p.activity === 'chat' || p.activity === 'window' || p.activity === 'wait') p.activity = 'idle';
    p.lastHit = time;
    const len = Math.hypot(p.x - fromX, p.z - fromZ) || 1;
    p.pushX = ((p.x - fromX) / len) * push;
    p.pushZ = ((p.z - fromZ) / len) * push;
    p.lookX = fromX;
    p.lookZ = fromZ;
    p.groundY = p.y;
  }

  /** Si flotaba en su burbuja, vuelve a su suelo de antes (nunca queda K.O. en el aire). */
  private settle(p: Pedestrian): void {
    if (p.reaction === 'bubbled') p.y = p.groundY;
  }

  /** Mareado con pajaritos; los valientes pueden devolver el empujón al terminar. */
  private daze(p: Pedestrian): void {
    p.reaction = 'dizzy';
    p.reactTimer = KO.dizzyTime;
    p.retaliate = p.role === 'civilian' && p.personality.id === 'brave' && this.rng() < RETALIATE.chance;
  }

  private knockOut(p: Pedestrian, ctx: Pick<PedContext, 'time' | 'emit'>, actor: string): void {
    p.reaction = 'knocked';
    p.reactTimer = KO.knockedTime;
    p.retaliate = false;
    p.vy = 0;
    ctx.emit({ type: 'npc_knocked', x: p.x, z: p.z, time: ctx.time, actor, target: p.id });
  }

  /** Un vehículo rápido se lo llevó por delante: sale volando en arco. */
  private launch(p: Pedestrian, v: PedVehicle, lateral: number, ctx: PedContext): void {
    if (p.activity === 'sit') this.standUp(p);
    if (p.activity === 'chat' || p.activity === 'window' || p.activity === 'wait') p.activity = 'idle';
    const dx = v.vx / v.speed;
    const dz = v.vz / v.speed;
    const carry = Math.min(v.speed * RUN_OVER.carry, RUN_OVER.maxCarry);
    // Un empujoncito hacia el costado donde estaba, para que no caiga justo delante del auto.
    const side = lateral === 0 ? 0 : Math.sign(lateral);
    p.pushX = dx * carry + dz * side;
    p.pushZ = dz * carry - dx * side;
    const k = Math.min(1, v.speed / 12);
    const [lo, hi] = RUN_OVER.launchUp;
    p.vy = lo + (hi - lo) * k;
    p.bounced = false;
    this.settle(p);
    p.groundY = p.y;
    p.reaction = 'airborne';
    p.reactTimer = 0;
    p.retaliate = false;
    p.lookX = v.x;
    p.lookZ = v.z;
    ctx.emit({ type: 'npc_run_over', x: p.x, z: p.z, time: ctx.time, actor: v.id, target: p.id });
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
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!;
      if (!p.gone) continue;
      this.freeBench(p);
      this.peds.splice(i, 1);
    }
  }

  /** Animación que corresponde al estado actual. */
  anim(p: Pedestrian): PedAnim {
    switch (p.reaction) {
      case 'hop':
      case 'scared':
        return 'scared';
      case 'dizzy':
        return 'dizzy';
      case 'knocked':
      case 'poof':
        return 'knocked';
      case 'airborne':
        return 'airborne';
      case 'getup':
        return 'getup';
      case 'bubbled':
        return 'bubbled';
      case 'shove':
        return 'wave';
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
    // Atropello: un vehículo rápido cuya carrocería lo toca. El tráfico ya frena por su cuenta:
    // solo atropellan los vehículos que maneja alguien (el gatito).
    if (!GROUNDED_KO.has(p.reaction)) {
      for (const v of ctx.vehicles) {
        if (v.ai || v.speed <= RUN_OVER.minSpeed) continue;
        const dx = v.vx / v.speed;
        const dz = v.vz / v.speed;
        const rx = p.x - v.x;
        const rz = p.z - v.z;
        const along = rx * dx + rz * dz;
        const lateral = rx * dz - rz * dx;
        const hl = (v.halfLength ?? 1.1) + RUN_OVER.margin;
        const hw = (v.halfWidth ?? 0.6) + RUN_OVER.margin;
        if (Math.abs(along) <= hl && Math.abs(lateral) <= hw) {
          this.launch(p, v, lateral, ctx);
          return;
        }
      }
    }
    if (p.reaction === 'hop' || p.reaction === 'scared' || DOWN.has(p.reaction)) return;
    // Los perritos policía no se asustan, ni saludan, ni conversan: están de servicio.
    if (p.role === 'police') return;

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
        if (this.rng() < p.personality.dodgeChance) {
          this.scare(p, v.x, v.z, { lateral, dx, dz });
          ctx.emit({ type: 'near_miss', x: p.x, z: p.z, time: ctx.time, actor: v.id, target: p.id });
        } else {
          // Se congela del susto: si el auto no frena, se lo lleva puesto (H5).
          if (p.activity === 'sit') this.standUp(p);
          p.scareCooldown = 3;
          p.reaction = 'scared';
          p.reactTimer = SCARED_TIME;
          p.lookX = v.x;
          p.lookZ = v.z;
        }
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

    if (DOWN.has(p.reaction)) {
      this.actDown(p, dt, ctx);
      return;
    }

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

    if (p.plan === 'chase' && p.chase && p.activity !== 'wait') {
      this.chaseStep(p, dt, ctx, far);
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

  /** Mareo, K.O., vuelo, levantarse, empujón y *puff*. */
  private actDown(p: Pedestrian, dt: number, ctx: PedContext): void {
    const b = RUN_OVER.bounds;
    if (p.reaction === 'airborne') {
      p.x = Math.max(-b, Math.min(b, p.x + p.pushX * dt));
      p.z = Math.max(-b, Math.min(b, p.z + p.pushZ * dt));
      p.vy += RUN_OVER.gravity * dt;
      p.y += p.vy * dt;
      p.facing = wrapAngle(p.facing + 9 * dt);
      if (p.y <= p.groundY && p.vy < 0) {
        p.y = p.groundY;
        if (!p.bounced) {
          p.bounced = true;
          p.vy = -p.vy * RUN_OVER.bounce;
          p.pushX *= 0.5;
          p.pushZ *= 0.5;
        } else {
          p.pushX *= 0.3;
          p.pushZ *= 0.3;
          this.knockOut(p, ctx, 'landing');
        }
      }
      return;
    }

    // Empujón del golpe, que se frena enseguida.
    if (p.pushX !== 0 || p.pushZ !== 0) {
      p.x = Math.max(-b, Math.min(b, p.x + p.pushX * dt));
      p.z = Math.max(-b, Math.min(b, p.z + p.pushZ * dt));
      const k = Math.exp(-8 * dt);
      p.pushX *= k;
      p.pushZ *= k;
      if (Math.hypot(p.pushX, p.pushZ) < 0.05) p.pushX = p.pushZ = 0;
    }
    p.reactTimer -= dt;

    switch (p.reaction) {
      case 'bubbled':
        if (p.reactTimer > 0) {
          p.y = Math.min(p.groundY + BUBBLE.floatHeight, p.y + BUBBLE.riseSpeed * dt);
          return;
        }
        // Revienta: vuelve a su suelo, mareado.
        p.y = p.groundY;
        ctx.emit({ type: 'bubble_popped', x: p.x, z: p.z, time: ctx.time, target: p.id });
        p.reaction = 'dizzy';
        p.reactTimer = KO.dizzyTime;
        return;
      case 'dizzy':
        if (p.reactTimer > 0) return;
        if (p.retaliate && ctx.player.onFoot) {
          const d = Math.hypot(ctx.player.x - p.x, ctx.player.z - p.z);
          if (d <= RETALIATE.reach) {
            p.reaction = 'shove';
            p.reactTimer = RETALIATE.windup;
            return;
          }
        }
        this.recover(p);
        return;
      case 'shove': {
        const dx = ctx.player.x - p.x;
        const dz = ctx.player.z - p.z;
        this.turnTowards(p, Math.atan2(dx, dz), dt);
        if (p.reactTimer > 0) return;
        const len = Math.hypot(dx, dz) || 1;
        if (ctx.player.onFoot && len <= RETALIATE.reach * 1.5) {
          ctx.emit({ type: 'player_hit', x: p.x, z: p.z, time: ctx.time, actor: p.id, dirX: dx / len, dirZ: dz / len });
        }
        p.retaliate = false;
        this.recover(p);
        return;
      }
      case 'knocked':
        if (p.reactTimer > 0) return;
        p.reaction = 'getup';
        p.reactTimer = KO.getupTime;
        return;
      case 'getup':
        if (p.reactTimer > 0) return;
        p.y = p.groundY;
        this.recover(p);
        return;
      case 'poof':
        if (p.reactTimer <= 0) p.gone = true;
        return;
    }
  }

  /** Vuelve a la normalidad tras una travesura: los tímidos salen corriendo. */
  private recover(p: Pedestrian): void {
    p.reaction = 'none';
    p.pushX = p.pushZ = 0;
    if (p.plan === 'chase') {
      // El policía se levanta y sigue persiguiendo desde donde quedó.
      p.path = [];
      p.finalTarget = null;
      p.crossing = false;
      p.activity = 'walk';
      p.chaseReplan = 0;
      return;
    }
    if (p.personality.onCrime === 'flee') this.planFlee(p, p.lookX, p.lookZ);
    else this.resumePath(p);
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
    const speed = p.plan === 'chase' ? p.chaseSpeed : p.walkSpeed * (p.plan === 'flee' ? RUN_FACTOR : 1);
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
      if (player.onFoot && p.role === 'civilian' && pd < avoid && pd > 1e-3) {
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

  /**
   * Policía persiguiendo: por el grafo de senderos hasta el nodo más cercano al objetivo
   * (replanificado cada `POLICE.replan` s) y en línea recta los últimos metros.
   */
  private chaseStep(p: Pedestrian, dt: number, ctx: PedContext, far: boolean): void {
    const t = p.chase!;
    p.activity = 'walk';
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d <= POLICE.directRadius && !p.crossing) {
      p.path = [];
      p.finalTarget = null;
      p.chaseReplan = 0;
      if (d < 0.05) return;
      const step = Math.min(p.chaseSpeed, d / dt);
      this.move(p, (dx / d) * step, (dz / d) * step, dt, true);
      p.y = walkHeight(false, 0);
      return;
    }
    p.chaseReplan -= dt;
    if (p.chaseReplan <= 0 && !p.crossing) {
      p.chaseReplan = POLICE.replan;
      const start = this.walk.nearest(p.x, p.z);
      const goal = this.walk.nearest(t.x, t.z);
      const path = this.walk.path(start.id, goal.id) ?? [];
      p.node = start.id;
      // Sin volver atrás: si ya va pasado el nodo más cercano rumbo al siguiente, lo saltea.
      const next = path[0] ? this.walk.nodes.get(path[0])! : null;
      const past = next !== null && Math.hypot(p.x - next.x, p.z - next.z) < Math.hypot(start.x - next.x, start.z - next.z);
      p.path = past || Math.hypot(p.x - start.x, p.z - start.z) <= 0.5 ? path : [start.id, ...path];
    }
    // Después de los nodos, recto hacia el objetivo.
    p.finalTarget = { x: t.x, z: t.z };
    this.walkStep(p, dt, ctx, far);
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

  private create(nodeId: string, role: PedRole = 'civilian'): Pedestrian {
    const rng = this.rng;
    const police = role === 'police';
    const species = police ? SPECIES.find((sp) => sp.id === 'puppy')! : SPECIES[Math.floor(rng() * SPECIES.length)]!;
    const personality = police ? PERSONALITIES.brave : pickWeighted(Object.values(PERSONALITIES), rng);
    const n = this.walk.nodes.get(nodeId)!;
    const [lo, hi] = species.walkSpeed;
    const p: Pedestrian = {
      id: `${police ? 'cop' : 'ped'}-${this.nextId++}`,
      role,
      species,
      personality,
      color: police ? POLICE.color : species.colors[Math.floor(rng() * species.colors.length)]!,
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
      vy: 0,
      bounced: false,
      groundY: n.y,
      pushX: 0,
      pushZ: 0,
      lastHit: -Infinity,
      retaliate: false,
      lastPoliceCall: -Infinity,
      gone: false,
      chase: null,
      chaseSpeed: 0,
      chaseReplan: 0,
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
