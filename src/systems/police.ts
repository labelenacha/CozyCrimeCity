import { POLICE, POLICE_LEVELS, WANTED } from '../data/wanted';
import { POPULATION } from '../data/npcs';
import type { WeaponId } from '../data/weapons';
import { isDown, type Pedestrian, type PedestrianSystem } from './pedestrians';
import type { TrafficSystem } from './traffic';

/**
 * Policía (H7): pingüinos policía armados a pie y patrullas que persiguen al criminal según el
 * nivel de búsqueda, le disparan cuando lo tienen a la vista, van a la última posición vista si lo
 * pierden y lo atrapan de cerca.
 * Lógica pura: los policías son peatones con `role: 'police'` y las patrullas, autos del tráfico.
 */

export interface PoliceContext {
  time: number;
  /** Nivel de búsqueda 0–5. */
  level: number;
  /** ¿Algún policía ve al gatito en este paso? */
  seen: boolean;
  /** ¿El jugador está escondido entre arbustos de un parque? */
  hidden?: boolean;
  player: { x: number; z: number; onFoot: boolean; speed: number };
  /** Línea de vista desde un oficial en (ax, az) hacia el criminal dentro de `range` m. */
  canSeePlayer?: (ax: number, az: number, range: number) => boolean;
  /** Crea una patrulla fuera de cámara, ya en el tráfico; devuelve su id o `null` si no hay lugar. */
  spawnCar(): string | null;
}

export type PoliceEvent =
  | { type: 'caught' }
  | { type: 'deploy'; carId: string; officerId: string; x: number; z: number }
  | {
      type: 'shoot';
      officerId: string;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
      weapon: WeaponId;
    };

/** Caído o en llamas: no dispara ni atrapa a nadie. */
const isOut = (p: Pedestrian): boolean => isDown(p) || p.burning > 0;

export class PoliceSystem {
  /** Patrullas (ids de autos del tráfico) que responden a la policía. */
  readonly cars = new Set<string>();
  /** Última posición donde un policía vio al gatito. */
  lastSeen: { x: number; z: number } | null = null;
  private spawnTimer = 0;
  private carTimer = 0;
  private reinforceAt = 0;
  private footCatch = 0;
  private carCatch = 0;
  private catchCooldown = 0;
  /** Policías que bajaron de una patrulla (no cuentan para la dotación a pie). */
  private readonly deployed = new Set<string>();
  /** Policías que ya revisaron la última posición vista (pasean por ahí). */
  private readonly searched = new Set<string>();
  private readonly poofed = new Set<string>();
  private readonly deployReady = new Map<string, number>();

  constructor(
    private readonly peds: PedestrianSystem,
    private readonly traffic: TrafficSystem,
  ) {}

  /** Perritos policía en el mundo. */
  officers(): Pedestrian[] {
    return this.peds.peds.filter((p) => p.role === 'police' && !p.gone);
  }

  /** Se van todos al instante (el gatito fue atrapado). Devuelve las patrullas que había. */
  clear(): string[] {
    for (const p of this.officers()) {
      this.peds.setChase(p, null);
      p.gone = true;
    }
    const cars = [...this.cars];
    for (const id of cars) this.traffic.setChase(id, null);
    this.cars.clear();
    this.reset();
    return cars;
  }

  private reset(): void {
    this.lastSeen = null;
    this.footCatch = 0;
    this.carCatch = 0;
    this.catchCooldown = 0;
    this.deployed.clear();
    this.searched.clear();
    this.deployReady.clear();
  }

  step(dt: number, ctx: PoliceContext): PoliceEvent[] {
    const events: PoliceEvent[] = [];
    const { player } = ctx;
    const def = POLICE_LEVELS[Math.max(0, Math.min(POLICE_LEVELS.length - 1, ctx.level))]!;
    for (const id of [...this.cars]) if (!this.traffic.cars.has(id)) this.cars.delete(id);
    const officers = this.officers();
    for (const p of officers) {
      if (p.reaction === 'poof' && !this.poofed.has(p.id)) {
        this.poofed.add(p.id);
        this.reinforceAt = Math.max(this.reinforceAt, ctx.time + POLICE.reinforceDelay);
      }
    }

    if (ctx.level === 0) {
      for (const p of officers) {
        this.peds.setChase(p, null);
        if (Math.hypot(p.x - player.x, p.z - player.z) >= POLICE.leaveRadius) p.gone = true;
      }
      for (const id of this.cars) this.traffic.setChase(id, null);
      this.cars.clear();
      this.reset();
      return events;
    }

    if (ctx.seen || !this.lastSeen) {
      this.lastSeen = { x: player.x, z: player.z };
      if (ctx.seen) this.searched.clear();
    }
    const target = this.lastSeen;

    // Dotación: sobrantes (al bajar el nivel) se retiran; faltantes llegan fuera de cámara.
    const onFoot = officers.filter((p) => !this.deployed.has(p.id) && p.reaction !== 'poof');
    for (let i = def.officers; i < onFoot.length; i++) this.retire(onFoot[i]!, player);
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = POLICE.spawnPeriod;
      if (ctx.time >= this.reinforceAt) {
        for (let n = onFoot.length; n < def.officers; n++) {
          const p = this.peds.spawnOfficerAround(player.x, player.z, POPULATION.spawnMin, POPULATION.spawnMax);
          if (!p) break;
          officers.push(p);
        }
      }
      const extra = [...this.cars].slice(def.cars);
      for (const id of extra) {
        this.traffic.setChase(id, null);
        this.cars.delete(id);
      }
      while (this.cars.size < def.cars) {
        const id = ctx.spawnCar();
        if (!id) break;
        this.cars.add(id);
        this.carTimer = 0;
      }
    }

    // Objetivos y disparos de los pingüinos policía al ver al criminal.
    const maxShootRange = Math.min(POLICE.shootRange, ctx.hidden ? WANTED.hiddenSight : WANTED.sight);
    for (const p of officers) {
      if (p.gone || p.role !== 'police' || this.retiring(p)) continue;
      if (!ctx.seen && Math.hypot(p.x - target.x, p.z - target.z) < 1.5) this.searched.add(p.id);
      if (this.searched.has(p.id)) this.peds.setChase(p, null);
      else this.peds.setChase(p, target, def.footSpeed);

      p.attackCooldown = Math.max(0, p.attackCooldown - dt);
      if (!p.weapon || isOut(p)) continue;
      const dx = player.x - p.x;
      const dz = player.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < POLICE.shootMinRange || dist > maxShootRange) continue;
      const sees = ctx.canSeePlayer ? ctx.canSeePlayer(p.x, p.z, maxShootRange) : ctx.seen;
      if (!sees) continue;
      const dirX = dx / dist;
      const dirZ = dz / dist;
      p.facing = Math.atan2(dirX, dirZ);
      if (p.attackCooldown <= 0) {
        p.attackCooldown = POLICE.shootCooldown;
        events.push({
          type: 'shoot',
          officerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          dirX,
          dirZ,
          weapon: p.weapon,
        });
      }
    }
    this.carTimer -= dt;
    if (this.carTimer <= 0) {
      this.carTimer = POLICE.spawnPeriod;
      for (const id of this.cars) this.traffic.setChase(id, target, def.carSpeed);
    }

    // La patrulla baja un perrito si el gatito anda a pie cerca o detenido en un vehículo.
    if (player.onFoot || player.speed < POLICE.carCatchSpeed) {
      for (const id of this.cars) {
        const car = this.traffic.cars.get(id)!;
        const pose = this.traffic.pose(car);
        if (Math.hypot(pose.x - player.x, pose.z - player.z) > POLICE.deployRadius) continue;
        if (ctx.time < (this.deployReady.get(id) ?? -Infinity)) continue;
        this.deployReady.set(id, ctx.time + POLICE.deployCooldown);
        this.traffic.startle(id, POLICE.deployStop);
        const cop = this.peds.spawnOfficer(pose.x, pose.z);
        this.deployed.add(cop.id);
        this.peds.setChase(cop, target, def.footSpeed);
        events.push({ type: 'deploy', carId: id, officerId: cop.id, x: cop.x, z: cop.z });
      }
    }

    // Atrapar: un toque sostenido a pie, un policía junto al vehículo casi detenido, o encerrado por patrulla.
    if (this.catchCooldown > 0) {
      this.catchCooldown = Math.max(0, this.catchCooldown - dt);
      this.footCatch = 0;
      this.carCatch = 0;
    } else if (player.onFoot) {
      this.carCatch = 0;
      const near = this.officers().some(
        (p) => !isOut(p) && Math.hypot(p.x - player.x, p.z - player.z) <= POLICE.catchRadius,
      );
      this.footCatch = near ? this.footCatch + dt : Math.max(0, this.footCatch - dt);
    } else {
      const slow = player.speed < POLICE.carCatchSpeed;
      const copNear =
        slow &&
        this.officers().some(
          (p) => !isOut(p) && Math.hypot(p.x - player.x, p.z - player.z) <= POLICE.vehicleCatchRadius,
        );
      this.footCatch = copNear ? this.footCatch + dt : Math.max(0, this.footCatch - dt);
      let carNear = false;
      for (const id of this.cars) {
        const pose = this.traffic.pose(this.traffic.cars.get(id)!);
        if (Math.hypot(pose.x - player.x, pose.z - player.z) <= POLICE.carCatchRadius) carNear = true;
      }
      this.carCatch = carNear && slow ? this.carCatch + dt : 0;
    }
    const footLimit = player.onFoot ? POLICE.catchTime : POLICE.vehicleCatchTime;
    if (this.footCatch >= footLimit - 1e-6 || this.carCatch >= POLICE.carCatchTime - 1e-6) {
      this.footCatch = 0;
      this.carCatch = 0;
      this.catchCooldown = POLICE.caughtFreeze;
      events.push({ type: 'caught' });
    }
    return events;
  }

  private readonly retired = new Set<string>();

  private retiring(p: Pedestrian): boolean {
    return this.retired.has(p.id);
  }

  /** Un policía que sobra deja de perseguir y se va al quedar lejos. */
  private retire(p: Pedestrian, player: { x: number; z: number }): void {
    this.retired.add(p.id);
    this.peds.setChase(p, null);
    if (Math.hypot(p.x - player.x, p.z - player.z) >= POLICE.leaveRadius) p.gone = true;
  }
}
