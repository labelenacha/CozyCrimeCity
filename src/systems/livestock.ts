import { wrapAngle } from '../core/math';
import { CURB } from '../data/city-pieces';
import { FIRE, KO, PLAYER_ATTACK, RUN_OVER, WITNESS, WOUND, type RunOverOutcome } from '../data/combat';
import { WEAPONS, type WeaponId } from '../data/weapons';
import { mulberry32 } from '../world/city/rng';
import type { CityLayout } from '../world/city/types';
import type { Incident } from './incidents';
import { HOP_TIME, type PedVehicle } from './pedestrians';

/**
 * Ganado interactivo de la granja (vacas y ovejas dentro de los potreros):
 * comportamiento tipo NPC — pastan, pasean con separación de rebaño, miran o esquivan al gatito,
 * se asustan y huyen ante vehículos rápidos, disparos o violencia cercana, reciben golpes/disparos/
 * explosiones/armas lanzadas/ejecuciones y pueden ser chocados o atropellados por vehículos.
 * Lógica pura: sin Three.js ni Rapier.
 */

export type LivestockSpecies = 'cow' | 'sheep';

export type LivestockActivity = 'graze' | 'walk' | 'flee';

export type LivestockReaction =
  | 'none'
  | 'dodge'
  | 'hop'
  | 'scared'
  | 'dizzy'
  | 'knocked'
  | 'airborne'
  | 'hood'
  | 'squashed'
  | 'shattered'
  | 'getup'
  | 'poof'
  | 'wounded_hit'
  | 'downed';

const DOWN: ReadonlySet<LivestockReaction> = new Set([
  'dizzy',
  'knocked',
  'airborne',
  'hood',
  'squashed',
  'shattered',
  'getup',
  'poof',
  'wounded_hit',
  'downed',
]);

const GROUNDED_KO: ReadonlySet<LivestockReaction> = new Set([
  'knocked',
  'airborne',
  'hood',
  'squashed',
  'shattered',
  'getup',
  'poof',
  'downed',
]);

/** Estados en los que el colisionador sólido se desactiva (caído, volando, aplastado o muerto). */
const PASS_THROUGH: ReadonlySet<LivestockReaction> = new Set([
  'knocked',
  'airborne',
  'hood',
  'squashed',
  'shattered',
  'poof',
  'downed',
]);

export function isLivestockDown(a: Pick<LivestockUnit, 'reaction'>): boolean {
  return DOWN.has(a.reaction);
}

export function isLivestockSolid(a: Pick<LivestockUnit, 'gone' | 'reaction'>): boolean {
  return !a.gone && !PASS_THROUGH.has(a.reaction);
}

export interface LivestockUnit {
  readonly id: string;
  readonly species: LivestockSpecies;
  readonly color: string;
  readonly radius: number;
  readonly homeX: number;
  readonly homeZ: number;
  readonly spawnX: number;
  readonly spawnZ: number;
  readonly spawnYaw: number;
  readonly walkSpeed: number;
  readonly scale: number;
  readonly maxHp: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  vy: number;
  groundY: number;
  bounced: boolean;
  pushX: number;
  pushZ: number;
  targetX: number;
  targetZ: number;
  activity: LivestockActivity;
  reaction: LivestockReaction;
  wait: number;
  fleeTimer: number;
  reactTimer: number;
  reactDirX: number;
  reactDirZ: number;
  lookX: number;
  lookZ: number;
  scareCooldown: number;
  bumpCooldown: number;
  headPitch: number;
  walkPhase: number;
  strideBlend: number;
  phase: number;
  animTime: number;
  lastHit: number;
  hp: number;
  wounded: boolean;
  /** Segundos que le quedan en llamas. */
  burning: number;
  bleedTimer: number;
  hitFlash: number;
  gone: boolean;
  hoodVehicleId: string | null;
  hoodAlong: number;
  hoodLateral: number;
  hoodHeight: number;
}

export interface LivestockContext {
  time: number;
  player: { x: number; z: number; onFoot: boolean; speed: number };
  vehicles: readonly PedVehicle[];
  emit(incident: Incident): void;
}

const PASTURE_HALF_X = 1.95;
const PASTURE_HALF_Z = 1.75;
const FLEE_HALF_X = 2.15;
const FLEE_HALF_Z = 1.95;
const SCARED_TIME = 0.9;
const HOP_SPEED = 3.8;
const FLEE_TIME = 4.5;
const SEPARATION = 0.95;
const BUMP_MIN_SPEED = 0.45;
const BUMP_PUSH = 3.2;

function shortestAngleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

export class LivestockSystem {
  readonly animals: LivestockUnit[] = [];
  private readonly rng: () => number;
  private readonly boundX: number;
  private readonly boundZ: number;

  constructor(layout: CityLayout) {
    this.rng = mulberry32(layout.grid.seed * 3137 + 91);
    const halfW = (layout.grid.cols * layout.grid.cell) / 2;
    const halfH = (layout.grid.rows * layout.grid.cell) / 2;
    this.boundX = Math.max(RUN_OVER.bounds, halfW - 1);
    this.boundZ = Math.max(RUN_OVER.bounds, halfH - 1);

    let nextId = 0;
    for (const inst of layout.instances) {
      if (inst.piece !== 'farm_pasture') continue;
      const count = 2 + (this.rng() < 0.45 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const species: LivestockSpecies = this.rng() < 0.55 ? 'cow' : 'sheep';
        const ox = (this.rng() * 2 - 1) * 1.65;
        const oz = -0.3 + this.rng() * 2.1;
        const x = inst.x + ox;
        const z = inst.z + oz;
        const yaw = this.rng() * Math.PI * 2;
        const scale = 0.94 + this.rng() * 0.14;
        const maxHp = species === 'cow' ? WOUND.maxHp : 70;
        this.animals.push({
          id: `${species}-${nextId++}`,
          species,
          color: species === 'cow' ? '#fcf7ee' : '#faf3e6',
          radius: (species === 'cow' ? 0.42 : 0.34) * scale,
          homeX: inst.x,
          homeZ: inst.z + 0.35,
          spawnX: x,
          spawnZ: z,
          spawnYaw: yaw,
          walkSpeed: species === 'cow' ? 0.55 : 0.72,
          scale,
          maxHp,
          x,
          y: CURB,
          z,
          yaw,
          vx: 0,
          vz: 0,
          vy: 0,
          groundY: CURB,
          bounced: false,
          pushX: 0,
          pushZ: 0,
          targetX: x,
          targetZ: z,
          activity: 'graze',
          reaction: 'none',
          wait: 1 + this.rng() * 3,
          fleeTimer: 0,
          reactTimer: 0,
          reactDirX: 0,
          reactDirZ: 0,
          lookX: x,
          lookZ: z,
          scareCooldown: 0,
          bumpCooldown: 0,
          headPitch: 0,
          walkPhase: this.rng() * Math.PI * 2,
          strideBlend: 0,
          phase: this.rng() * Math.PI * 2,
          animTime: this.rng() * 10,
          lastHit: -Infinity,
          hp: maxHp,
          wounded: false,
          burning: 0,
          bleedTimer: 0,
          hitFlash: 0,
          gone: false,
          hoodVehicleId: null,
          hoodAlong: 0,
          hoodLateral: 0,
          hoodHeight: 0.85,
        });
      }
    }
  }

  /** Cantidad de animales vivos en la granja. */
  aliveCount(): number {
    let n = 0;
    for (const a of this.animals) if (!a.gone) n++;
    return n;
  }

  /** Reacciona a incidentes violentos cercanos (disparos, golpes, atropellos, explosiones): el rebaño se asusta y huye. */
  onIncident(inc: Incident): void {
    const alarming =
      inc.type === 'npc_hit' ||
      inc.type === 'npc_run_over' ||
      inc.type === 'npc_shot' ||
      inc.type === 'npc_ignited' ||
      inc.type === 'vehicle_exploded' ||
      inc.type === 'shot_fired';
    if (!alarming) return;
    for (const a of this.animals) {
      if (a.gone || a.id === inc.target || DOWN.has(a.reaction) || a.scareCooldown > 0) continue;
      if (Math.hypot(a.x - inc.x, a.z - inc.z) > WITNESS.radius) continue;
      this.scare(a, inc.x, inc.z, null);
    }
  }

  /** Alerta acústica (disparo o explosión): asusta al ganado dentro del radio. */
  scareFromSound(sx: number, sz: number, radius: number): number {
    let startled = 0;
    for (const a of this.animals) {
      if (a.gone || DOWN.has(a.reaction) || a.scareCooldown > 0) continue;
      if (Math.hypot(a.x - sx, a.z - sz) > radius) continue;
      this.scare(a, sx, sz, null);
      startled++;
    }
    return startled;
  }

  /** Golpe cuerpo a cuerpo del gatito (`combo`: 1 "¡poc!", 2 "¡bonk!"). */
  hit(
    id: string,
    fromX: number,
    fromZ: number,
    combo: 1 | 2,
    ctx: Pick<LivestockContext, 'time' | 'emit'>,
    lethal = false,
  ): 'dizzy' | 'knocked' | 'poof' | null {
    const a = this.animals.find((o) => o.id === id);
    if (
      !a ||
      a.gone ||
      a.reaction === 'airborne' ||
      a.reaction === 'hood' ||
      a.reaction === 'squashed' ||
      a.reaction === 'shattered' ||
      a.reaction === 'poof' ||
      a.reaction === 'downed'
    ) {
      return null;
    }
    ctx.emit({
      type: 'npc_hit',
      x: a.x,
      z: a.z,
      time: ctx.time,
      actor: 'player',
      target: a.id,
      detail: lethal || combo === 2 ? 'bonk' : 'poc',
    });
    if (a.reaction === 'knocked' || a.reaction === 'getup') return this.poof(a, ctx);
    const ko = lethal || combo === 2 || ctx.time - a.lastHit <= KO.hitMemory;
    this.strike(a, fromX, fromZ, PLAYER_ATTACK.push[lethal ? 1 : combo - 1]!, ctx.time);
    a.hitFlash = 1;
    if (ko) {
      this.knockOut(a, ctx, 'player');
      return 'knocked';
    }
    a.reaction = 'dizzy';
    a.reactTimer = KO.dizzyTime;
    return 'dizzy';
  }

  /** Derriba a un animal al recibir el impacto de un arma lanzada. */
  knockdownFromThrow(
    id: string,
    fromX: number,
    fromZ: number,
    ctx: Pick<LivestockContext, 'time' | 'emit'>,
  ): boolean {
    const a = this.animals.find((o) => o.id === id);
    if (!a || a.gone || DOWN.has(a.reaction)) return false;
    this.strike(a, fromX, fromZ, 4.4, ctx.time);
    a.hitFlash = 1;
    this.knockOut(a, ctx, 'player');
    return true;
  }

  /** Busca el animal caído o mareado más cercano dentro de `reach` m que puede ser ejecutado en el suelo. */
  findExecutable(x: number, z: number, reach: number): LivestockUnit | null {
    let best: LivestockUnit | null = null;
    let bestD = Infinity;
    for (const a of this.animals) {
      if (a.gone) continue;
      if (a.reaction !== 'knocked' && a.reaction !== 'dizzy' && a.reaction !== 'getup' && a.reaction !== 'downed') continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d <= reach && d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  /** Ejecución en el suelo sobre un animal derribado o mareado. */
  execute(
    id: string,
    fromX: number,
    fromZ: number,
    ctx: Pick<LivestockContext, 'time' | 'emit'>,
  ): boolean {
    const a = this.animals.find((o) => o.id === id);
    if (!a || a.gone) return false;
    if (a.reaction !== 'knocked' && a.reaction !== 'dizzy' && a.reaction !== 'getup' && a.reaction !== 'downed') return false;
    const dx = a.x - fromX;
    const dz = a.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    a.hp = 0;
    a.wounded = true;
    a.hitFlash = 1;
    a.reaction = 'poof';
    a.reactTimer = KO.poofTime;
    a.pushX = a.pushZ = 0;
    ctx.emit({
      type: 'npc_executed',
      x: a.x,
      z: a.z,
      time: ctx.time,
      actor: 'player',
      target: a.id,
      dirX: dx / len,
      dirZ: dz / len,
    });
    return true;
  }

  /** Un disparo alcanza a una vaca u oveja: resta vida, sangra, huye herida o muere (downed). */
  shoot(
    id: string,
    fromX: number,
    fromZ: number,
    weapon: WeaponId,
    ctx: Pick<LivestockContext, 'time' | 'emit'>,
  ): 'wounded' | 'downed' | null {
    const a = this.animals.find((o) => o.id === id);
    if (!a || a.gone || a.reaction === 'airborne' || a.reaction === 'hood' || a.reaction === 'shattered' || a.reaction === 'poof') {
      return null;
    }
    const dx = a.x - fromX;
    const dz = a.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    ctx.emit({
      type: 'npc_shot',
      x: a.x,
      z: a.z,
      time: ctx.time,
      actor: 'player',
      target: a.id,
      detail: weapon,
      dirX,
      dirZ,
    });

    if (a.reaction === 'downed' || a.reaction === 'squashed') {
      a.hitFlash = 1;
      ctx.emit({ type: 'npc_bleed', x: a.x, z: a.z, time: ctx.time, target: a.id, dirX, dirZ });
      return 'downed';
    }

    const spec = WEAPONS[weapon];
    a.hp = Math.max(0, a.hp - spec.damage);
    a.wounded = true;
    a.hitFlash = 1;
    a.bleedTimer = WOUND.bleedInterval;
    this.strike(a, fromX, fromZ, spec.knockback, ctx.time);

    if (a.hp <= 0) {
      a.reaction = 'downed';
      a.reactTimer = WOUND.downedTime;
      a.vy = 0;
      ctx.emit({
        type: 'npc_downed',
        x: a.x,
        z: a.z,
        time: ctx.time,
        actor: 'player',
        target: a.id,
        detail: weapon,
        dirX,
        dirZ,
      });
      return 'downed';
    }

    a.reaction = 'wounded_hit';
    a.reactTimer = WOUND.flinchTime;
    ctx.emit({
      type: 'npc_wounded',
      x: a.x,
      z: a.z,
      time: ctx.time,
      actor: 'player',
      target: a.id,
      detail: String(a.hp),
      dirX,
      dirZ,
    });
    return 'wounded';
  }

  /** Prende fuego a un animal (o lo mantiene ardiendo): sale huyendo. */
  ignite(id: string, fromX: number, fromZ: number, ctx: Pick<LivestockContext, 'time' | 'emit'>): void {
    const a = this.animals.find((o) => o.id === id);
    if (!a || a.gone || a.reaction === 'shattered' || a.reaction === 'poof') return;
    const fresh = a.burning <= 0;
    a.burning = FIRE.burnTime;
    if (!fresh || a.hp <= 0) return;
    if (!DOWN.has(a.reaction)) {
      a.reaction = 'none';
      this.startFlee(a, fromX, fromZ);
    }
    ctx.emit({ type: 'npc_ignited', x: a.x, z: a.z, time: ctx.time, actor: 'player', target: a.id });
  }

  private burn(a: LivestockUnit, dt: number, ctx: LivestockContext): void {
    a.burning = Math.max(0, a.burning - dt);
    if (a.hp <= 0) return;
    a.hp = Math.max(0, a.hp - FIRE.burnDps * dt);
    if (a.hp > 0 || a.reaction === 'airborne' || a.reaction === 'hood') return;
    a.reaction = 'downed';
    a.reactTimer = WOUND.downedTime;
    a.vy = 0;
    ctx.emit({ type: 'npc_downed', x: a.x, z: a.z, time: ctx.time, actor: 'player', target: a.id, detail: 'molotov' });
  }

  /** Onda expansiva de una explosión de vehículo: daña, empuja o mata al ganado cercano. */
  blast(
    ex: number,
    ez: number,
    radius: number,
    lethalRadius: number,
    maxDamage: number,
    pushSpeed: number,
    ctx: Pick<LivestockContext, 'time' | 'emit'>,
  ): number {
    let affected = 0;
    for (const a of this.animals) {
      if (a.gone || a.reaction === 'shattered' || a.reaction === 'poof') continue;
      const dx = a.x - ex;
      const dz = a.z - ez;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const len = dist > 1e-3 ? dist : 1;
      const dirX = dist > 1e-3 ? dx / len : 1;
      const dirZ = dist > 1e-3 ? dz / len : 0;
      const falloff = Math.max(0.2, Math.min(1, 1 - dist / radius));
      const dmg = dist <= lethalRadius ? maxDamage : Math.round(maxDamage * falloff);

      a.hp = Math.max(0, a.hp - dmg);
      a.wounded = true;
      a.hitFlash = 1;
      a.bleedTimer = WOUND.bleedInterval;
      this.strike(a, ex, ez, pushSpeed * falloff, ctx.time);
      affected++;

      if (a.hp <= 0) {
        a.reaction = 'downed';
        a.reactTimer = WOUND.downedTime;
        a.vy = 0;
        ctx.emit({
          type: 'npc_downed',
          x: a.x,
          z: a.z,
          time: ctx.time,
          actor: 'explosion',
          target: a.id,
          detail: 'explosion',
          dirX,
          dirZ,
        });
      } else {
        a.reaction = 'wounded_hit';
        a.reactTimer = WOUND.flinchTime;
        ctx.emit({
          type: 'npc_wounded',
          x: a.x,
          z: a.z,
          time: ctx.time,
          actor: 'explosion',
          target: a.id,
          detail: String(a.hp),
          dirX,
          dirZ,
        });
      }
    }
    return affected;
  }

  /** Restaura todo el ganado vivo en sus potreros (reinicio de partida). */
  reset(): void {
    for (const a of this.animals) {
      a.x = a.spawnX;
      a.y = CURB;
      a.z = a.spawnZ;
      a.yaw = a.spawnYaw;
      a.vx = a.vz = a.vy = 0;
      a.groundY = CURB;
      a.bounced = false;
      a.pushX = a.pushZ = 0;
      a.targetX = a.spawnX;
      a.targetZ = a.spawnZ;
      a.activity = 'graze';
      a.reaction = 'none';
      a.wait = 1 + this.rng() * 3;
      a.fleeTimer = 0;
      a.reactTimer = 0;
      a.scareCooldown = 0;
      a.bumpCooldown = 0;
      a.headPitch = 0;
      a.strideBlend = 0;
      a.lastHit = -Infinity;
      a.hp = a.maxHp;
      a.wounded = false;
      a.burning = 0;
      a.bleedTimer = 0;
      a.hitFlash = 0;
      a.gone = false;
      a.hoodVehicleId = null;
    }
  }

  step(dt: number, ctx: LivestockContext): void {
    for (const a of this.animals) {
      if (a.gone) continue;
      a.animTime += dt;
      a.scareCooldown = Math.max(0, a.scareCooldown - dt);
      a.bumpCooldown = Math.max(0, a.bumpCooldown - dt);
      a.hitFlash = Math.max(0, a.hitFlash - dt * 3.5);

      if (a.wounded && !a.gone) {
        a.bleedTimer -= dt;
        if (a.bleedTimer <= 0) {
          a.bleedTimer = WOUND.bleedInterval * (a.reaction === 'downed' || a.reaction === 'squashed' ? 1.5 : 1);
          ctx.emit({ type: 'npc_bleed', x: a.x, z: a.z, time: ctx.time, target: a.id });
        }
      }

      if (a.burning > 0) this.burn(a, dt, ctx);
      this.react(a, ctx);
      this.act(a, dt, ctx);
    }
  }

  /* ---------- Reacciones ---------- */

  private react(a: LivestockUnit, ctx: LivestockContext): void {
    // Atropello o choque con vehículo.
    if (!GROUNDED_KO.has(a.reaction)) {
      for (const v of ctx.vehicles) {
        if (v.ai || v.speed <= BUMP_MIN_SPEED) continue;
        const dx = v.vx / v.speed;
        const dz = v.vz / v.speed;
        const rx = a.x - v.x;
        const rz = a.z - v.z;
        const along = rx * dx + rz * dz;
        const lateral = rx * dz - rz * dx;
        const hl = (v.halfLength ?? 1.1) + RUN_OVER.margin + a.radius * 0.5;
        const hw = (v.halfWidth ?? 0.6) + RUN_OVER.margin + a.radius * 0.5;
        if (Math.abs(along) <= hl && Math.abs(lateral) <= hw) {
          if (v.speed > RUN_OVER.minSpeed) {
            this.runOver(a, v, along, lateral, ctx);
            return;
          }
          // Choque a baja velocidad: empuja al animal y lo asusta.
          if (a.bumpCooldown <= 0) {
            a.bumpCooldown = 0.45;
            this.strike(a, v.x, v.z, Math.min(BUMP_PUSH, v.speed * 1.4), ctx.time);
            this.scare(a, v.x, v.z, { lateral, dx, dz });
            ctx.emit({ type: 'npc_scared', x: a.x, z: a.z, time: ctx.time, actor: v.id, target: a.id });
            return;
          }
        }
      }
    }

    if (a.reaction === 'hop' || a.reaction === 'scared' || DOWN.has(a.reaction)) return;

    // Vehículo rápido acercándose: se asusta y trata de apartarse.
    for (const v of ctx.vehicles) {
      if (v.ai || v.speed < 3 || a.scareCooldown > 0) continue;
      const rx = a.x - v.x;
      const rz = a.z - v.z;
      const dx = v.vx / v.speed;
      const dz = v.vz / v.speed;
      const along = rx * dx + rz * dz;
      const lateral = rx * dz - rz * dx;
      if (along > 0 && along < v.speed * 1.3 + 2 && Math.abs(lateral) < 1.8) {
        this.scare(a, v.x, v.z, { lateral, dx, dz });
        ctx.emit({ type: 'npc_scared', x: a.x, z: a.z, time: ctx.time, actor: v.id, target: a.id });
        return;
      }
    }

    // Reacción al jugador a pie (las ovejas son más tímidas; las vacas se apartan si las chocan).
    const { player } = ctx;
    if (player.onFoot && a.reaction === 'none') {
      const pdx = a.x - player.x;
      const pdz = a.z - player.z;
      const dp = Math.hypot(pdx, pdz);
      const dodgeDist = a.species === 'sheep' ? 1.15 : 0.85;
      if (dp < dodgeDist) {
        const len = dp || 1;
        a.reaction = 'dodge';
        a.reactTimer = 0.42;
        a.reactDirX = dp > 1e-3 ? pdx / len : 1;
        a.reactDirZ = dp > 1e-3 ? pdz / len : 0;
        a.lookX = player.x;
        a.lookZ = player.z;
      }
    }
  }

  private scare(
    a: LivestockUnit,
    fromX: number,
    fromZ: number,
    vehicle: { lateral: number; dx: number; dz: number } | null,
  ): void {
    a.scareCooldown = 2.2;
    a.reaction = 'hop';
    a.reactTimer = HOP_TIME;
    if (vehicle) {
      const side = vehicle.lateral === 0 ? (this.rng() < 0.5 ? -1 : 1) : Math.sign(vehicle.lateral);
      a.reactDirX = vehicle.dz * side;
      a.reactDirZ = -vehicle.dx * side;
    } else {
      const len = Math.hypot(a.x - fromX, a.z - fromZ) || 1;
      a.reactDirX = (a.x - fromX) / len;
      a.reactDirZ = (a.z - fromZ) / len;
    }
    a.lookX = fromX;
    a.lookZ = fromZ;
  }

  private poof(a: LivestockUnit, ctx: Pick<LivestockContext, 'time' | 'emit'>): 'poof' {
    a.hp = 0;
    a.reaction = 'poof';
    a.reactTimer = KO.poofTime;
    a.pushX = a.pushZ = 0;
    ctx.emit({ type: 'npc_poofed', x: a.x, z: a.z, time: ctx.time, actor: 'player', target: a.id });
    return 'poof';
  }

  private strike(a: LivestockUnit, fromX: number, fromZ: number, push: number, time: number): void {
    a.lastHit = time;
    const len = Math.hypot(a.x - fromX, a.z - fromZ) || 1;
    a.pushX = ((a.x - fromX) / len) * push;
    a.pushZ = ((a.z - fromZ) / len) * push;
    a.lookX = fromX;
    a.lookZ = fromZ;
    a.groundY = CURB;
  }

  private knockOut(a: LivestockUnit, ctx: Pick<LivestockContext, 'time' | 'emit'>, actor: string): void {
    a.reaction = 'knocked';
    a.reactTimer = KO.knockedTime;
    a.vy = 0;
    ctx.emit({ type: 'npc_knocked', x: a.x, z: a.z, time: ctx.time, actor, target: a.id });
  }

  private runOver(a: LivestockUnit, v: PedVehicle, along: number, lateral: number, ctx: LivestockContext): void {
    const dx = v.vx / v.speed;
    const dz = v.vz / v.speed;
    const outcome: RunOverOutcome =
      v.speed >= RUN_OVER.shatterSpeed ? 'shattered' : v.speed >= RUN_OVER.squashSpeed ? 'squashed' : 'hood';

    a.lookX = v.x;
    a.lookZ = v.z;
    a.groundY = CURB;
    a.wounded = true;
    a.hitFlash = 1;
    a.bleedTimer = WOUND.bleedInterval;

    if (outcome === 'shattered') {
      a.hp = 0;
      a.vy = 0;
      a.pushX = a.pushZ = 0;
      a.reaction = 'shattered';
      a.reactTimer = 0;
      a.gone = true;
    } else if (outcome === 'squashed') {
      a.hp = 0;
      a.vy = 0;
      const skid = Math.min(v.speed * 0.22, 1.8);
      a.pushX = dx * skid;
      a.pushZ = dz * skid;
      a.reaction = 'squashed';
      a.reactTimer = RUN_OVER.squashedTime;
    } else {
      const hl = v.halfLength ?? 1.1;
      const hw = v.halfWidth ?? 0.6;
      const side = lateral === 0 ? 1 : Math.sign(lateral);
      const carry = Math.min(v.speed * RUN_OVER.carry, RUN_OVER.maxCarry);
      a.hp = Math.max(0, a.hp - RUN_OVER.hoodDamage);
      a.vy = 0;
      a.bounced = false;
      a.reaction = 'hood';
      a.reactTimer = RUN_OVER.hoodTime;
      a.hoodVehicleId = v.id;
      a.hoodAlong = Math.max(-hl * 0.4, Math.min(hl * 0.75, along));
      a.hoodLateral = Math.max(-hw * 0.75, Math.min(hw * 0.75, lateral));
      a.hoodHeight = v.hoodHeight ?? 0.85;
      a.pushX = dx * carry + dz * side * 1.4;
      a.pushZ = dz * carry - dx * side * 1.4;
      a.yaw = Math.atan2(-dx, -dz);
    }

    ctx.emit({
      type: 'npc_run_over',
      x: a.x,
      z: a.z,
      time: ctx.time,
      actor: v.id,
      target: a.id,
      detail: outcome,
      dirX: dx,
      dirZ: dz,
    });
  }

  /* ---------- Movimiento y rutinas ---------- */

  private act(a: LivestockUnit, dt: number, ctx: LivestockContext): void {
    a.vx = 0;
    a.vz = 0;

    if (DOWN.has(a.reaction)) {
      this.actDown(a, dt, ctx);
      return;
    }

    // Empujón residual de un choque lento
    if (a.pushX !== 0 || a.pushZ !== 0) {
      a.x = Math.max(-this.boundX, Math.min(this.boundX, a.x + a.pushX * dt));
      a.z = Math.max(-this.boundZ, Math.min(this.boundZ, a.z + a.pushZ * dt));
      const k = Math.exp(-8 * dt);
      a.pushX *= k;
      a.pushZ *= k;
      if (Math.hypot(a.pushX, a.pushZ) < 0.05) a.pushX = a.pushZ = 0;
    }

    if (a.reaction !== 'none') {
      a.reactTimer -= dt;
      a.headPitch += (0 - a.headPitch) * Math.min(1, dt * 8);
      if (a.reaction === 'hop' || a.reaction === 'dodge') {
        const speed = a.reaction === 'hop' ? HOP_SPEED : 1.7;
        const nx = a.x + a.reactDirX * speed * dt;
        const nz = a.z + a.reactDirZ * speed * dt;
        a.x = this.clampPastureX(a, nx, FLEE_HALF_X);
        a.z = this.clampPastureZ(a, nz, FLEE_HALF_Z);
        a.vx = a.reactDirX * speed;
        a.vz = a.reactDirZ * speed;
        const desiredYaw = Math.atan2(a.reactDirX, a.reactDirZ);
        a.yaw += shortestAngleDiff(a.yaw, desiredYaw) * Math.min(1, dt * 10);
        a.walkPhase += dt * (a.species === 'cow' ? 12 : 14);
        a.strideBlend = Math.min(1, a.strideBlend + dt * 7);
      } else {
        a.strideBlend = Math.max(0, a.strideBlend - dt * 6);
        const lookYaw = Math.atan2(a.lookX - a.x, a.lookZ - a.z);
        a.yaw += shortestAngleDiff(a.yaw, lookYaw) * Math.min(1, dt * 8);
      }
      if (a.reactTimer <= 0) {
        if (a.reaction === 'hop') {
          a.reaction = 'scared';
          a.reactTimer = SCARED_TIME;
        } else {
          const wasScared = a.reaction === 'scared';
          a.reaction = 'none';
          if (wasScared) this.startFlee(a, a.lookX, a.lookZ);
        }
      }
      return;
    }

    // Huida en pánico dentro del potrero
    if (a.activity === 'flee') {
      a.fleeTimer -= dt;
      a.headPitch += (0 - a.headPitch) * Math.min(1, dt * 8);
      const dx = a.targetX - a.x;
      const dz = a.targetZ - a.z;
      const dist = Math.hypot(dx, dz);
      if (a.fleeTimer <= 0) {
        a.activity = 'graze';
        a.wait = 1.2 + this.rng() * 2.4;
        return;
      }
      if (dist < 0.25) {
        this.pickFleeTarget(a, a.lookX, a.lookZ);
        return;
      }
      const fleeSpeed = a.walkSpeed * 2.5 * (a.wounded ? WOUND.limpFactor : 1);
      this.steer(a, dx / dist, dz / dist, Math.min(fleeSpeed, dist / dt), dt, FLEE_HALF_X, FLEE_HALF_Z, true);
      return;
    }

    // Pastoreo tranquilo
    if (a.activity === 'graze') {
      a.wait -= dt;
      a.strideBlend = Math.max(0, a.strideBlend - dt * 5);
      const targetPitch = 0.36 + Math.sin(a.animTime * 2.6 + a.phase) * 0.14;
      a.headPitch += (targetPitch - a.headPitch) * Math.min(1, dt * 6);
      if (a.wait <= 0) {
        a.activity = 'walk';
        a.targetX = a.homeX + (this.rng() * 2 - 1) * 1.85;
        a.targetZ = a.homeZ + (this.rng() * 2 - 1) * 1.6;
      }
      return;
    }

    // Paseo calmo
    a.headPitch += (0 - a.headPitch) * Math.min(1, dt * 7);
    const dx = a.targetX - a.x;
    const dz = a.targetZ - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.15) {
      a.activity = 'graze';
      a.wait = 1.8 + this.rng() * 3.5;
      return;
    }
    const speed = a.walkSpeed * (a.wounded ? WOUND.limpFactor : 1);
    this.steer(a, dx / dist, dz / dist, Math.min(speed, dist / dt), dt, PASTURE_HALF_X, PASTURE_HALF_Z, false);
  }

  private steer(
    a: LivestockUnit,
    dirX: number,
    dirZ: number,
    speed: number,
    dt: number,
    halfX: number,
    halfZ: number,
    running: boolean,
  ): void {
    let vx = dirX * speed;
    let vz = dirZ * speed;
    // Separación suave del rebaño para que no se superpongan.
    for (const o of this.animals) {
      if (o === a || o.gone || PASS_THROUGH.has(o.reaction)) continue;
      const ox = a.x - o.x;
      const oz = a.z - o.z;
      const od = Math.hypot(ox, oz);
      if (od < SEPARATION && od > 1e-3) {
        const k = ((SEPARATION - od) / SEPARATION) * speed * 0.9;
        vx += (ox / od) * k;
        vz += (oz / od) * k;
      }
    }
    a.x = this.clampPastureX(a, a.x + vx * dt, halfX);
    a.z = this.clampPastureZ(a, a.z + vz * dt, halfZ);
    a.vx = vx;
    a.vz = vz;
    if (Math.hypot(vx, vz) > 0.05) {
      const desiredYaw = Math.atan2(vx, vz);
      a.yaw += shortestAngleDiff(a.yaw, desiredYaw) * Math.min(1, dt * (running ? 9 : 6));
    }
    const baseRate = a.species === 'cow' ? 7.2 : 9.2;
    a.walkPhase += dt * (running ? baseRate * 1.65 : baseRate);
    a.strideBlend = Math.min(1, a.strideBlend + dt * 5);
  }

  private clampPastureX(a: LivestockUnit, x: number, halfX: number): number {
    // Si ya fue empujado lejos del potrero, solo lo contenemos dentro del mapa.
    if (Math.abs(a.x - a.homeX) > halfX + 0.6) return Math.max(-this.boundX, Math.min(this.boundX, x));
    return Math.max(a.homeX - halfX, Math.min(a.homeX + halfX, x));
  }

  private clampPastureZ(a: LivestockUnit, z: number, halfZ: number): number {
    if (Math.abs(a.z - a.homeZ) > halfZ + 0.6) return Math.max(-this.boundZ, Math.min(this.boundZ, z));
    return Math.max(a.homeZ - halfZ, Math.min(a.homeZ + halfZ, z));
  }

  private startFlee(a: LivestockUnit, fromX: number, fromZ: number): void {
    a.activity = 'flee';
    a.fleeTimer = FLEE_TIME;
    a.lookX = fromX;
    a.lookZ = fromZ;
    this.pickFleeTarget(a, fromX, fromZ);
  }

  private pickFleeTarget(a: LivestockUnit, fromX: number, fromZ: number): void {
    let bestX = a.homeX;
    let bestZ = a.homeZ;
    let bestD = -1;
    for (let i = 0; i < 6; i++) {
      const tx = a.homeX + (this.rng() * 2 - 1) * FLEE_HALF_X;
      const tz = a.homeZ + (this.rng() * 2 - 1) * FLEE_HALF_Z;
      const d = Math.hypot(tx - fromX, tz - fromZ);
      if (d > bestD) {
        bestD = d;
        bestX = tx;
        bestZ = tz;
      }
    }
    a.targetX = bestX;
    a.targetZ = bestZ;
  }

  private actDown(a: LivestockUnit, dt: number, ctx: LivestockContext): void {
    const bx = this.boundX;
    const bz = this.boundZ;
    a.strideBlend = Math.max(0, a.strideBlend - dt * 8);

    if (a.reaction === 'hood') {
      a.reactTimer -= dt;
      const u = 1 - Math.max(0, a.reactTimer) / RUN_OVER.hoodTime;
      const liftK = Math.min(1, u / 0.28);
      a.y = a.groundY + (a.hoodHeight - a.groundY) * liftK;
      const v = a.hoodVehicleId ? ctx.vehicles.find((o) => o.id === a.hoodVehicleId) : undefined;
      if (v) {
        const hasVel = v.speed > 0.2;
        const fx = hasVel ? v.vx / v.speed : v.yaw !== undefined ? Math.sin(v.yaw) : 0;
        const fz = hasVel ? v.vz / v.speed : v.yaw !== undefined ? Math.cos(v.yaw) : 1;
        const side = a.hoodLateral === 0 ? 1 : Math.sign(a.hoodLateral);
        a.hoodAlong -= 0.7 * dt;
        a.hoodLateral += side * 0.9 * dt;
        a.x = Math.max(-bx, Math.min(bx, v.x + fx * a.hoodAlong + fz * a.hoodLateral));
        a.z = Math.max(-bz, Math.min(bz, v.z + fz * a.hoodAlong - fx * a.hoodLateral));
        const carry = Math.min(v.speed * RUN_OVER.carry, RUN_OVER.maxCarry);
        a.pushX = fx * carry + fz * side * 1.4;
        a.pushZ = fz * carry - fx * side * 1.4;
        a.yaw = Math.atan2(-fx, -fz);
      } else {
        a.x = Math.max(-bx, Math.min(bx, a.x + a.pushX * dt));
        a.z = Math.max(-bz, Math.min(bz, a.z + a.pushZ * dt));
        a.reactTimer = 0;
      }
      if (a.reactTimer <= 0) {
        a.hoodVehicleId = null;
        a.reaction = 'airborne';
        a.vy = RUN_OVER.launchUp[0];
        a.bounced = false;
        a.reactTimer = 0;
      }
      return;
    }

    if (a.reaction === 'airborne') {
      a.x = Math.max(-bx, Math.min(bx, a.x + a.pushX * dt));
      a.z = Math.max(-bz, Math.min(bz, a.z + a.pushZ * dt));
      a.vy += RUN_OVER.gravity * dt;
      a.y += a.vy * dt;
      a.yaw = wrapAngle(a.yaw + 8 * dt);
      if (a.y <= a.groundY && a.vy < 0) {
        a.y = a.groundY;
        if (!a.bounced) {
          a.bounced = true;
          a.vy = -a.vy * RUN_OVER.bounce;
          a.pushX *= 0.5;
          a.pushZ *= 0.5;
        } else {
          a.pushX *= 0.3;
          a.pushZ *= 0.3;
          if (a.hp <= 0) {
            a.reaction = 'downed';
            a.reactTimer = WOUND.downedTime;
            a.vy = 0;
            ctx.emit({ type: 'npc_downed', x: a.x, z: a.z, time: ctx.time, actor: 'landing', target: a.id });
          } else {
            this.knockOut(a, ctx, 'landing');
          }
        }
      }
      return;
    }

    // Empujón horizontal
    if (a.pushX !== 0 || a.pushZ !== 0) {
      a.x = Math.max(-bx, Math.min(bx, a.x + a.pushX * dt));
      a.z = Math.max(-bz, Math.min(bz, a.z + a.pushZ * dt));
      const k = Math.exp(-8 * dt);
      a.pushX *= k;
      a.pushZ *= k;
      if (Math.hypot(a.pushX, a.pushZ) < 0.05) a.pushX = a.pushZ = 0;
    }
    a.reactTimer -= dt;

    switch (a.reaction) {
      case 'wounded_hit':
      case 'dizzy':
        if (a.reactTimer > 0) return;
        a.reaction = 'none';
        a.pushX = a.pushZ = 0;
        this.startFlee(a, a.lookX, a.lookZ);
        return;
      case 'knocked':
        if (a.reactTimer > 0) return;
        a.reaction = 'getup';
        a.reactTimer = KO.getupTime;
        return;
      case 'getup':
        if (a.reactTimer > 0) return;
        a.y = a.groundY;
        a.reaction = 'none';
        a.pushX = a.pushZ = 0;
        this.startFlee(a, a.lookX, a.lookZ);
        return;
      case 'downed':
      case 'squashed':
      case 'poof':
        if (a.reactTimer <= 0) a.gone = true;
        return;
      case 'shattered':
        a.gone = true;
        return;
    }
  }
}
