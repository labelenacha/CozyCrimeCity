import { PLAYER_ATTACK } from '../data/combat';
import { AIM, type WeaponDef } from '../data/weapons';
import { POPULATION, TRAFFIC, TRAFFIC_DRIVER_COLORS } from '../data/npcs';
import { MOTORCYCLE_KINDS, VEHICLES, type VehicleKind, type VehicleSpawnDef } from '../data/vehicles';
import type { Vehicle } from '../entities/vehicle';
import { pickTarget } from '../systems/combat';
import { IncidentBus } from '../systems/incidents';
import { PedestrianSystem, type PedVehicle } from '../systems/pedestrians';
import { ProjectilePool, type ProjectileHit, type ProjectileWorld } from '../systems/projectiles';
import { pickAimTarget } from '../systems/weapons';
import { TrafficSystem, type Obstacle } from '../systems/traffic';
import { LaneNetwork, sampleMovement, type Movement } from './city/lanes';
import type { CityLayout, NavGraph } from './city/types';
import { WalkGraph, benchesFromLayout } from './city/walk';

/** Lo que `CityLife` necesita saber del jugador cada paso. */
export interface PlayerSnapshot {
  x: number;
  z: number;
  onFoot: boolean;
  speed: number;
  /** Vehículo que maneja, si maneja. */
  vehicle: Vehicle | null;
}

/** Otros cuerpos sueltos que el tráfico debe esquivar (p. ej. conductores enojados). */
export interface LooseObstacle {
  x: number;
  z: number;
}

/** Peso de cada paso en la media móvil de la velocidad de los vehículos (~0,25 s a 60 Hz). */
const VELOCITY_SMOOTHING = 0.07;
/** Cada cuánto corre el spawner (s). */
const SPAWN_PERIOD = 0.5;
/** Altura de los proyectiles sobre los pies del gatito y distancia a la que salen del cuerpo (m). */
const MUZZLE_HEIGHT = 0.8;
const MUZZLE_FORWARD = 0.4;
/** Un auto del tráfico frena del susto este tiempo ante el confeti (s). */
const STARTLE_TIME = 1.2;
/** Empujón del confeti a un auto con física (m/s). */
const CONFETTI_NUDGE = 4;
/** Lista vacía compartida de impactos (sin proyectiles en vuelo). */
const NO_HITS: readonly ProjectileHit[] = [];

/**
 * La ciudad viva (H4): une el tráfico y los peatones (lógica pura) con los vehículos de Rapier,
 * mantiene la población alrededor del jugador con pools y publica los incidentes.
 */
export class CityLife {
  readonly incidents = new IncidentBus();
  readonly traffic: TrafficSystem;
  readonly peds: PedestrianSystem;
  readonly lanes: LaneNetwork;
  readonly walk: WalkGraph;
  private readonly straightMovements: Movement[];
  private time = 0;
  private spawnTimer = 0;
  private first = true;
  private nextVehicleId = 0;
  /** Vehículos que creó la ciudad (los iniciales del mapa nunca se reciclan). */
  private readonly owned = new Set<Vehicle>();
  private readonly lastPos = new Map<Vehicle, { x: number; z: number }>();
  private readonly velocities = new Map<Vehicle, { vx: number; vz: number }>();
  /** Proyectiles de las armas de juguete (H6). */
  readonly projectiles = new ProjectilePool();
  /** Impactos del último paso (para los efectos). */
  projectileHits: readonly ProjectileHit[] = NO_HITS;
  /** Rayo contra el mundo estático para los proyectiles (lo pone el juego, con Rapier). */
  rayBlocked: ProjectileWorld['blocked'] = () => null;

  constructor(
    layout: CityLayout,
    nav: NavGraph,
    private readonly rng: () => number,
    /** Lista compartida con el juego: todos los vehículos del mundo. */
    private readonly vehicles: Vehicle[],
    /** Crea un vehículo nuevo (con su modelo) y lo agrega a `vehicles`. */
    private readonly createVehicle: (def: VehicleSpawnDef) => Vehicle,
  ) {
    this.lanes = new LaneNetwork(layout.grid, nav);
    this.walk = new WalkGraph(layout.grid, nav);
    this.traffic = new TrafficSystem(this.lanes, rng);
    this.peds = new PedestrianSystem(this.walk, benchesFromLayout(layout, this.walk), rng);
    this.straightMovements = this.lanes.all().filter((m) => !m.junction);
    const witness = (inc: Parameters<PedestrianSystem['onIncident']>[0]) =>
      this.peds.onIncident(inc, (follow) => this.incidents.emit(follow));
    this.incidents.on('vehicle_stolen', witness);
    this.incidents.on('npc_hit', witness);
    this.incidents.on('npc_run_over', witness);
    this.incidents.on('npc_shot', witness);
  }

  get now(): number {
    return this.time;
  }

  isTraffic(v: Vehicle): boolean {
    return v.ai && this.traffic.cars.has(v.id);
  }

  /** El jugador se lleva un auto: si era del tráfico, vuelve a la física normal. */
  steal(v: Vehicle): void {
    if (this.isTraffic(v)) {
      this.traffic.remove(v.id);
      v.setAi(false);
    }
    this.incidents.emit({
      type: 'vehicle_stolen',
      x: v.currentPos.x,
      z: v.currentPos.z,
      time: this.time,
      actor: 'player',
      target: v.id,
    });
  }

  /**
   * El gatito pega al frente: elige al peatón más cercano en el arco y le aplica el golpe.
   * Devuelve el id del peatón golpeado, o `null` si no había nadie al alcance.
   */
  punch(o: { x: number; z: number; facing: number }, combo: 1 | 2): string | null {
    const targets = this.peds.peds.filter((p) => p.reaction !== 'airborne' && p.reaction !== 'poof');
    const id = pickTarget(o, targets, PLAYER_ATTACK.reach, PLAYER_ATTACK.arcDeg);
    if (!id) return null;
    return this.peds.hit(id, o.x, o.z, combo, { time: this.time, emit: (inc) => this.incidents.emit(inc) }) ? id : null;
  }

  /**
   * El gatito dispara el arma `weapon` desde `o`. Si `aim` es `null`, auto-apunta al peatón más
   * cercano en el cono al frente (o recto al frente). Devuelve la dirección del disparo.
   */
  shoot(o: { x: number; y: number; z: number; facing: number }, weapon: WeaponDef, aim: { x: number; z: number } | null): { dirX: number; dirZ: number } {
    let tx: number;
    let tz: number;
    if (aim) {
      tx = aim.x;
      tz = aim.z;
    } else {
      const targets = this.peds.peds.filter((p) => p.reaction !== 'airborne' && p.reaction !== 'poof');
      const id = pickAimTarget(o, targets, weapon.range, AIM.coneDeg);
      const t = id ? targets.find((p) => p.id === id)! : null;
      tx = t ? t.x : o.x + Math.sin(o.facing);
      tz = t ? t.z : o.z + Math.cos(o.facing);
    }
    let dirX = tx - o.x;
    let dirZ = tz - o.z;
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-3) {
      dirX = Math.sin(o.facing);
      dirZ = Math.cos(o.facing);
    } else {
      dirX /= len;
      dirZ /= len;
    }
    this.projectiles.fire(weapon, o.x + dirX * MUZZLE_FORWARD, o.y + MUZZLE_HEIGHT, o.z + dirZ * MUZZLE_FORWARD, dirX, dirZ);
    this.incidents.emit({ type: 'shot_fired', x: o.x, z: o.z, time: this.time, actor: 'player', detail: weapon.id, dirX, dirZ });
    return { dirX, dirZ };
  }

  /** Avanza los proyectiles y reparte sus impactos entre peatones y autos. */
  private stepProjectiles(dt: number): void {
    // Sin proyectiles en vuelo no se arma el mundo de choque (evita crear objetos en cada paso).
    if (this.projectiles.activeCount() === 0) {
      this.projectileHits = NO_HITS;
      return;
    }
    const peds = this.peds.peds.filter((p) => p.reaction !== 'airborne' && p.reaction !== 'poof');
    const vehicles = this.vehicles
      .filter((v) => v.active)
      .map((v) => ({
        id: v.id,
        x: v.currentPos.x,
        z: v.currentPos.z,
        halfLength: v.spec.length / 2,
        halfWidth: v.spec.width / 2,
        yaw: v.yaw,
      }));
    this.projectileHits = this.projectiles.step(dt, { peds, vehicles, blocked: this.rayBlocked });
    const ctx = { time: this.time, emit: (inc: Parameters<IncidentBus['emit']>[0]) => this.incidents.emit(inc) };
    for (const hit of this.projectileHits) {
      // Desde un poco atrás del impacto: el empujón sale hacia afuera del estallido.
      const fromX = hit.x - hit.dirX * 0.3;
      const fromZ = hit.z - hit.dirZ * 0.3;
      for (const id of hit.targets) this.peds.shoot(id, fromX, fromZ, hit.weapon, ctx);
      for (const id of hit.vehicles) {
        const v = this.vehicles.find((o) => o.id === id);
        if (!v) continue;
        this.incidents.emit({ type: 'vehicle_shot', x: v.currentPos.x, z: v.currentPos.z, time: this.time, actor: 'player', target: id, detail: hit.weapon });
        if (hit.weapon !== 'confetti') continue;
        if (this.isTraffic(v)) {
          this.traffic.startle(id, STARTLE_TIME);
        } else {
          const dx = v.currentPos.x - fromX;
          const dz = v.currentPos.z - fromZ;
          const len = Math.hypot(dx, dz) || 1;
          v.nudge(dx / len, dz / len, CONFETTI_NUDGE);
        }
      }
    }
  }

  /** Antes de `world.step()`: mueve tráfico y peatones y repuebla. */
  step(dt: number, player: PlayerSnapshot, loose: readonly LooseObstacle[]): void {
    this.time += dt;
    this.updateVelocities(dt);

    // Tráfico.
    const external: Obstacle[] = [];
    if (player.onFoot) external.push({ id: 'player', x: player.x, z: player.z, r: 0.4, static: false, ai: false, ped: true });
    for (const v of this.vehicles) {
      if (!v.active || this.isTraffic(v)) continue;
      // Velocidad medida por desplazamiento: la del controlador de Rapier no llega a 0 estacionado.
      const vel = this.velocities.get(v);
      const still = !vel || Math.hypot(vel.vx, vel.vz) < 0.3;
      const yaw = v.yaw;
      const hl = v.spec.length * 0.5;
      for (const k of [-0.75, 0, 0.75]) {
        external.push({
          id: v.id,
          x: v.currentPos.x + Math.sin(yaw) * hl * k,
          z: v.currentPos.z + Math.cos(yaw) * hl * k,
          r: v.spec.width * 0.4,
          static: still,
          ai: false,
        });
      }
    }
    for (const p of this.peds.peds) external.push({ id: p.id, x: p.x, z: p.z, r: 0.35, static: false, ai: false, ped: true });
    for (const o of loose) external.push({ id: 'loose', x: o.x, z: o.z, r: 0.35, static: false, ai: false, ped: true });
    this.traffic.step(dt, external);
    for (const car of this.traffic.cars.values()) {
      const v = this.vehicles.find((x) => x.id === car.id);
      if (!v) continue;
      const pose = this.traffic.pose(car);
      v.driveKinematic(pose.x, pose.z, pose.yaw, pose.speed, dt);
    }

    // Peatones.
    const pedVehicles: PedVehicle[] = [];
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const vel = this.velocities.get(v) ?? { vx: 0, vz: 0 };
      pedVehicles.push({
        id: v.id,
        x: v.currentPos.x,
        z: v.currentPos.z,
        vx: vel.vx,
        vz: vel.vz,
        speed: Math.hypot(vel.vx, vel.vz),
        ai: this.isTraffic(v),
        halfLength: v.spec.length / 2,
        halfWidth: v.spec.width / 2,
      });
    }
    this.peds.step(dt, {
      time: this.time,
      player: { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed },
      vehicles: pedVehicles,
      canCross: (cell, ax, az, bx, bz) => this.canCross(cell, (ax + bx) / 2, (az + bz) / 2, pedVehicles),
      emit: (inc) => this.incidents.emit(inc),
    });

    // Proyectiles (H6).
    this.stepProjectiles(dt);

    // Spawner.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = SPAWN_PERIOD;
      this.maintainPopulation(player, external);
      this.first = false;
    }
  }

  /** Un peatón puede cruzar si nadie reservó el cruce y no hay vehículos en movimiento cerca. */
  private canCross(cell: string, mx: number, mz: number, vehicles: readonly PedVehicle[]): boolean {
    if (this.traffic.reservations.has(cell)) return false;
    for (const v of vehicles) {
      if (v.speed > 0.5 && Math.hypot(v.x - mx, v.z - mz) < TRAFFIC.crosswalkClear) return false;
    }
    return true;
  }

  private updateVelocities(dt: number): void {
    for (const v of this.vehicles) {
      const last = this.lastPos.get(v);
      let vx = last ? (v.currentPos.x - last.x) / dt : 0;
      let vz = last ? (v.currentPos.z - last.z) / dt : 0;
      // Un teletransporte (pool, reaparición) no es velocidad.
      if (Math.hypot(vx, vz) > 40) vx = vz = 0;
      // Media móvil del vector: un auto estacionado vibra en su lugar (la suspensión de Rapier) y
      // esa ida y vuelta se anula; un vehículo en marcha conserva su velocidad.
      const prev = this.velocities.get(v) ?? { vx, vz };
      const k = VELOCITY_SMOOTHING;
      this.velocities.set(v, { vx: prev.vx + (vx - prev.vx) * k, vz: prev.vz + (vz - prev.vz) * k });
      this.lastPos.set(v, { x: v.currentPos.x, z: v.currentPos.z });
    }
  }


  private maintainPopulation(player: PlayerSnapshot, external: readonly Obstacle[]): void {
    const P = POPULATION;
    // Peatones: los lejanos vuelven al pool; se completan en el anillo fuera de cámara.
    this.peds.despawnFar(player.x, player.z, P.despawn);
    const missing = P.pedestrians - this.peds.peds.length;
    if (missing > 0) {
      this.peds.spawnAround(player.x, player.z, missing, this.first ? 3 : P.spawnMin, this.first ? P.despawn : P.spawnMax);
    }

    // Tráfico lejano, o atascado fuera de cámara → pool.
    for (const car of [...this.traffic.cars.values()]) {
      const pose = this.traffic.pose(car);
      const d = Math.hypot(pose.x - player.x, pose.z - player.z);
      if (d > P.despawn || (car.stuck > TRAFFIC.stuckRecycle && d > P.spawnMin)) {
        this.traffic.remove(car.id);
        const v = this.vehicles.find((x) => x.id === car.id);
        if (v) {
          v.setAi(false);
          v.deactivate();
        }
      }
    }
    // Autos abandonados lejos (solo los que creó la ciudad) → pool.
    for (const v of this.owned) {
      if (!v.active || v.ai || v === player.vehicle) continue;
      if (Math.hypot(v.currentPos.x - player.x, v.currentPos.z - player.z) > P.despawn) v.deactivate();
    }

    // Completar el tráfico.
    // Al arrancar se llena toda la ciudad de una vez; después, de a poco y fuera de cámara.
    let tries = 0;
    const maxTries = this.first ? 400 : 12;
    while (this.traffic.cars.size < P.traffic && tries++ < maxTries) {
      const m = this.straightMovements[Math.floor(this.rng() * this.straightMovements.length)]!;
      const s = m.length / 2;
      const p = sampleMovement(m, s);
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      const [lo, hi] = this.first ? [6, P.despawn] : [P.spawnMin, P.spawnMax];
      if (d < lo || d > hi || !this.traffic.canSpawnAt(m, s, external)) continue;
      const kind: VehicleKind =
        this.rng() < TRAFFIC.scooterShare
          ? MOTORCYCLE_KINDS[Math.floor(this.rng() * MOTORCYCLE_KINDS.length)]!
          : TRAFFIC.kind;
      const v = this.takeVehicle(kind, p.x, p.z, Math.atan2(p.tx, p.tz));
      if (!v) break;
      v.setAi(true);
      v.placeAt(p.x, p.z, Math.atan2(p.tx, p.tz));
      const spec = VEHICLES[v.kind];
      const cruise = TRAFFIC.cruiseSpeed * (0.85 + this.rng() * 0.3);
      this.traffic.spawn(v.id, m, s, { halfLength: spec.length / 2, halfWidth: spec.width / 2 }, cruise);
    }
  }

  /** Un vehículo del pool del tipo pedido, o uno nuevo si queda cupo. */
  private takeVehicle(kind: VehicleKind, x: number, z: number, yaw: number): Vehicle | null {
    for (const v of this.owned) if (!v.active && v.kind === kind) return v;
    if (this.vehicles.length >= POPULATION.maxVehicles) {
      // Sin cupo: se recicla cualquiera guardado aunque sea de otro tipo.
      for (const v of this.owned) if (!v.active) return v;
      return null;
    }
    const spec = VEHICLES[kind];
    const def: VehicleSpawnDef = {
      id: `traffic-${this.nextVehicleId++}`,
      kind,
      x,
      z,
      yaw,
      color: spec.colors[Math.floor(this.rng() * spec.colors.length)]!,
      hasDriver: true,
      driverColor: TRAFFIC_DRIVER_COLORS[Math.floor(this.rng() * TRAFFIC_DRIVER_COLORS.length)]!,
    };
    const v = this.createVehicle(def);
    this.owned.add(v);
    return v;
  }
}
