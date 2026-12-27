import { ACOUSTIC, EXECUTION } from '../data/hotline';
import { FIRE, PLAYER_ATTACK } from '../data/combat';
import { AIM, SLASH_ARC_DEG, WEAPONS, type WeaponDef, type WeaponId } from '../data/weapons';
import { POPULATION, TRAFFIC } from '../data/npcs';
import { CAR_KINDS, MOTORCYCLE_KINDS, VEHICLES, type VehicleKind, type VehicleSpawnDef } from '../data/vehicles';
import type { Vehicle } from '../entities/vehicle';
import { BeachVolleyballSystem } from '../systems/beach-volleyball';
import { pickTarget } from '../systems/combat';
import { FireSystem } from '../systems/fire';
import { IncidentBus } from '../systems/incidents';
import { isLivestockDown, isLivestockSolid, LivestockSystem } from '../systems/livestock';
import { PedestrianSystem, type Pedestrian, type PedVehicle } from '../systems/pedestrians';
import { ProjectilePool, type ProjectileHit, type ProjectileWorld } from '../systems/projectiles';
import { ThrowableSystem } from '../systems/throwables';
import { pickAimTarget } from '../systems/weapons';
import { TrafficSystem, type Obstacle } from '../systems/traffic';
import { worldDirToVehicleLocal, worldPointToVehicleLocal } from '../systems/vehicle-damage';
import { CRIME_POINTS, POLICE, POLICE_LEVELS, POLICE_VICTIM_BONUS, WANTED } from '../data/wanted';
import { WITNESS } from '../data/combat';
import { isDown } from '../systems/pedestrians';
import { PoliceSystem } from '../systems/police';
import {
  createWanted,
  reportCrime,
  reportPoliceCall,
  setWantedLevel,
  stepWanted,
  type WantedState,
} from '../systems/wanted';
import type { Incident } from '../systems/incidents';
import { cellCenter, kindAt } from './city/map';
import { LaneNetwork, sampleMovement, type Movement } from './city/lanes';
import type { CityGrid, CityLayout, NavGraph } from './city/types';
import { WalkGraph, benchesFromLayout, towelsFromLayout, volleyballCourtsFromLayout } from './city/walk';

/** Lo que `CityLife` necesita saber del jugador cada paso. */
export interface PlayerSnapshot {
  x: number;
  z: number;
  onFoot: boolean;
  speed: number;
  /** Vehículo que maneja, si maneja. */
  vehicle: Vehicle | null;
}

/** Peso de cada paso en la media móvil de la velocidad de los vehículos (~0,25 s a 60 Hz). */
const VELOCITY_SMOOTHING = 0.07;
/** Cada cuánto corre el spawner (s). */
const SPAWN_PERIOD = 0.5;
/** Altura de los proyectiles sobre los pies del gatito y distancia a la que salen del cuerpo (m). */
const MUZZLE_HEIGHT = 0.62;
const MUZZLE_FORWARD = 0.56;
/** Un auto del tráfico frena del susto este tiempo ante un disparo (s). */
const STARTLE_TIME = 1.2;
/** Pequeño sacudón al impactar una bala en un auto estacionado (m/s). */
const BULLET_CAR_NUDGE = 1.2;
/** Empujón fuerte al estallar un cohete cerca de un auto estacionado (m/s). */
const EXPLOSION_CAR_NUDGE = 7.5;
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
  readonly livestock: LivestockSystem;
  readonly beachVolleyball: BeachVolleyballSystem;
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
  /** Proyectiles de las armas de fuego (H6). */
  readonly projectiles = new ProjectilePool();
  /** Armas lanzadas estilo Hotline Miami (en vuelo o en el suelo). */
  readonly throwables = new ThrowableSystem();
  /** Radio extra de aturdimiento al lanzar un arma (máscara Don Juan). */
  throwSplashRadius = 0;
  /** Charcos en llamas de las molotov. */
  readonly fire = new FireSystem();
  private playerBurnCooldown = 0;
  /** Impactos del último paso (para los efectos). */
  projectileHits: readonly ProjectileHit[] = NO_HITS;
  /** En línea: los demás jugadores y los peatones del servidor, como blanco. Si no es `null`, no hay NPCs locales y los impactos los decide el servidor. */
  remoteTargets: readonly { id: string; x: number; z: number }[] | null = null;
  /** Rayo contra el mundo estático para los proyectiles (lo pone el juego, con Rapier). */
  rayBlocked: ProjectileWorld['blocked'] = () => null;
  /** Búsqueda y policía (H7). */
  readonly wanted: WantedState = createWanted();
  readonly police: PoliceSystem;
  /** ¿La policía vio al gatito en el último paso? ¿Está escondido? */
  policeSees = false;
  playerHidden = false;
  /** Veces que lo atraparon. */
  caughtCount = 0;
  private readonly grid: CityGrid;
  private nextPoliceId = 0;
  private readonly policeVehicles = new Set<Vehicle>();
  private lastPlayer: PlayerSnapshot | null = null;
  /** NPC que maneja cada vehículo (por id de vehículo); se crean al pedirlos. */
  private readonly drivers = new Map<string, Pedestrian>();
  /** Autos que su dueño recuperó y esperan un hueco para volver al tráfico. */
  private readonly reclaimed = new Set<Vehicle>();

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
    const towels = towelsFromLayout(layout, this.walk);
    const courts = volleyballCourtsFromLayout(layout, this.walk);
    this.peds = new PedestrianSystem(this.walk, benchesFromLayout(layout, this.walk), rng, towels, courts);
    this.beachVolleyball = new BeachVolleyballSystem(courts, towels, rng, {
      maxX: (layout.grid.cols * layout.grid.cell) / 2 - 1,
      maxZ: (layout.grid.rows * layout.grid.cell) / 2 - 1,
    });
    this.livestock = new LivestockSystem(layout);
    this.straightMovements = this.lanes.all().filter((m) => !m.junction);
    this.grid = layout.grid;
    this.police = new PoliceSystem(this.peds, this.traffic);
    const witness = (inc: Parameters<PedestrianSystem['onIncident']>[0]) => {
      this.peds.onIncident(inc, (follow) => this.incidents.emit(follow));
      this.livestock.onIncident(inc);
    };
    this.incidents.on('vehicle_stolen', witness);
    this.incidents.on('npc_hit', witness);
    this.incidents.on('npc_run_over', witness);
    this.incidents.on('npc_shot', witness);
    this.incidents.on('npc_ignited', witness);
    this.incidents.on('vehicle_exploded', witness);
    this.incidents.on('shot_fired', (inc) => this.livestock.onIncident(inc));
    // Búsqueda (H7): los delitos vistos suman puntos; un chismoso que llama sube a 1.
    this.incidents.on('*', (inc) => this.onCrime(inc));
    this.incidents.on('police_called', () => this.applyWanted(reportPoliceCall(this.wanted)));
  }

  /** ¿Es un policía (a pie) o una patrulla? */
  isPolice(id: string | undefined): boolean {
    if (!id) return false;
    if (id.startsWith('police-')) return true;
    return this.peds.peds.some((p) => p.id === id && p.role === 'police');
  }

  private onCrime(inc: Incident): void {
    const base = CRIME_POINTS[inc.type];
    if (base === undefined) return;
    const victimCop = this.isPolice(inc.target);
    if (!victimCop && !this.witnessed(inc.x, inc.z, inc.target)) return;
    this.applyWanted(reportCrime(this.wanted, base + (victimCop ? POLICE_VICTIM_BONUS : 0)));
  }

  private applyWanted(level: number | null): void {
    if (level === null) return;
    this.incidents.emit({ type: 'wanted_changed', x: 0, z: 0, time: this.time, detail: String(level) });
  }

  /** Fija el nivel de búsqueda (depuración). */
  setWanted(level: number): void {
    this.applyWanted(setWantedLevel(this.wanted, level));
  }

  /**
   * ¿Alguien vio lo que pasó en (x, z)? Un civil en pie cerca (que no sea la víctima) o un
   * policía/patrulla con línea de vista.
   */
  witnessed(x: number, z: number, victim?: string): boolean {
    for (const p of this.peds.peds) {
      if (p.id === victim || p.gone || isDown(p)) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (p.role === 'civilian' && d <= WITNESS.radius) return true;
      if (p.role === 'police' && this.canSee(p.x, p.z, x, z, WANTED.sight)) return true;
    }
    for (const id of this.police.cars) {
      const car = this.traffic.cars.get(id);
      if (!car) continue;
      const pose = this.traffic.pose(car);
      if (this.canSee(pose.x, pose.z, x, z, WANTED.sight)) return true;
    }
    return false;
  }

  /** Línea de vista de (ax, az) a (bx, bz) dentro de `range` metros, sin paredes en medio. */
  private canSee(ax: number, az: number, bx: number, bz: number, range: number): boolean {
    if (Math.hypot(bx - ax, bz - az) > range) return false;
    return this.rayBlocked(ax, az, bx, bz, 0.8) === null;
  }

  /** ¿Algún policía en pie o patrulla ve al gatito? */
  private policeSeesPlayer(x: number, z: number, hidden: boolean): boolean {
    const range = hidden ? WANTED.hiddenSight : WANTED.sight;
    for (const p of this.peds.peds) {
      if (p.role !== 'police' || p.gone || isDown(p)) continue;
      if (this.canSee(p.x, p.z, x, z, range)) return true;
    }
    for (const id of this.police.cars) {
      const car = this.traffic.cars.get(id);
      if (car && this.canSee(this.traffic.pose(car).x, this.traffic.pose(car).z, x, z, range)) return true;
    }
    return false;
  }

  /** Tipo de celda bajo un punto del mundo. */
  private kindUnder(x: number, z: number): ReturnType<typeof kindAt> {
    const o = cellCenter(this.grid, 0, 0);
    const col = Math.round((x - o.x) / this.grid.cell);
    const row = Math.round((z - o.z) / this.grid.cell);
    return kindAt(this.grid, col, row);
  }

  /** El gatito fue atrapado: se van todos los policías y patrullas, y el nivel vuelve a 0. */
  resetPolice(): void {
    for (const id of this.police.clear()) {
      this.traffic.remove(id);
      const v = this.vehicles.find((o) => o.id === id);
      if (v && v !== this.lastPlayer?.vehicle) {
        v.setAi(false);
        v.deactivate();
      }
    }
    this.applyWanted(setWantedLevel(this.wanted, 0));
  }

  /** Crea (o recicla) una patrulla en un carril fuera de cámara y la suma al tráfico. */
  private spawnPatrol(player: PlayerSnapshot, level: number): string | null {
    const external = this.vehicles.filter((v) => v.active && !this.isTraffic(v)).map((v) => ({
      id: v.id,
      x: v.currentPos.x,
      z: v.currentPos.z,
      r: 1.5,
      static: true,
      ai: false,
    }));
    for (let tries = 0; tries < 40; tries++) {
      const m = this.straightMovements[Math.floor(this.rng() * this.straightMovements.length)]!;
      const s = m.length / 2;
      const p = sampleMovement(m, s);
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      if (d < POPULATION.spawnMin || d > POPULATION.spawnMax || !this.traffic.canSpawnAt(m, s, external)) continue;
      const yaw = Math.atan2(p.tx, p.tz);
      let v: Vehicle | undefined;
      for (const o of this.policeVehicles) if (!o.active) v = o;
      if (!v) {
        v = this.createVehicle({
          id: `police-${this.nextPoliceId++}`,
          kind: 'police',
          x: p.x,
          z: p.z,
          yaw,
          color: POLICE.carColor,
          hasDriver: true,
          police: true,
        });
        this.policeVehicles.add(v);
      }
      v.setAi(true);
      v.occupiedBy = 'npc';
      v.placeAt(p.x, p.z, yaw);
      const spec = VEHICLES[v.kind];
      this.traffic.spawn(v.id, m, s, { halfLength: spec.length / 2, halfWidth: spec.width / 2 }, POLICE_LEVELS[level]!.carSpeed);
      return v.id;
    }
    return null;
  }

  /** Búsqueda y policía: quién ve al gatito, bajada del nivel, persecución, disparos y atrapar. */
  private stepPolice(dt: number, player: PlayerSnapshot): void {
    this.playerHidden = player.onFoot && player.speed < WANTED.hideSpeed && this.kindUnder(player.x, player.z) === 'park';
    this.policeSees = this.wanted.level > 0 && this.policeSeesPlayer(player.x, player.z, this.playerHidden);
    this.applyWanted(stepWanted(this.wanted, dt, { seen: this.policeSees, hidden: this.playerHidden }));
    const events = this.police.step(dt, {
      time: this.time,
      level: this.wanted.level,
      seen: this.policeSees,
      hidden: this.playerHidden,
      player: { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed },
      canSeePlayer: (ax, az, range) => this.canSee(ax, az, player.x, player.z, range),
      spawnCar: () => this.spawnPatrol(player, this.wanted.level),
    });
    for (const e of events) {
      if (e.type === 'deploy') {
        this.incidents.emit({ type: 'police_deployed', x: e.x, z: e.z, time: this.time, actor: e.carId, target: e.officerId });
      } else if (e.type === 'shoot') {
        this.fireNpcWeapon(e.officerId, e.weapon, e.x, e.y, e.z, e.dirX, e.dirZ);
      } else {
        this.caughtCount++;
        this.incidents.emit({ type: 'player_caught', x: player.x, z: player.z, time: this.time });
      }
    }
  }

  /** Disparo de un NPC armado (civil valiente o pingüino policía). */
  private fireNpcWeapon(actor: string, weapon: WeaponId, x: number, y: number, z: number, dirX: number, dirZ: number): void {
    const spec = WEAPONS[weapon];
    const npcSpec = { ...spec, speed: Math.min(spec.speed, 19) };
    const mx = x + dirX * MUZZLE_FORWARD;
    const mz = z + dirZ * MUZZLE_FORWARD;
    this.projectiles.fire(npcSpec, mx, y + MUZZLE_HEIGHT, mz, dirX, dirZ, 'npc', actor);
    this.incidents.emit({
      type: 'shot_fired',
      x,
      z,
      time: this.time,
      actor,
      dirX,
      dirZ,
      detail: weapon,
    });
  }

  get now(): number {
    return this.time;
  }

  isTraffic(v: Vehicle): boolean {
    return v.ai && this.traffic.cars.has(v.id);
  }

  /** Suelta un vehículo del tráfico IA para que pase a física dinámica (robo o choque fuerte). */
  releaseFromTraffic(v: Vehicle): void {
    if (this.isTraffic(v)) {
      this.traffic.remove(v.id);
      v.setAi(false);
    }
  }

  /** El NPC al volante de `v`, o `null` si no maneja ninguno. */
  driverOf(v: Vehicle): Pedestrian | null {
    if (!v.active || v.isExploded || v.occupiedBy !== 'npc') {
      this.drivers.delete(v.id);
      return null;
    }
    let driver = this.drivers.get(v.id);
    if (!driver) {
      driver = this.peds.createDriver(v.kind === 'police' ? 'police' : 'civilian');
      this.drivers.set(v.id, driver);
    }
    return driver;
  }

  /** El dueño se sube de nuevo a su auto recuperado. */
  private boardCar(p: Pedestrian, carId: string): void {
    const v = this.vehicles.find((o) => o.id === carId);
    if (!v) return;
    v.occupiedBy = 'npc';
    this.drivers.set(v.id, p);
    // Los del mapa no circulan (nunca se reciclan): el dueño se queda sentado en él.
    if (this.owned.has(v)) this.reclaimed.add(v);
  }

  /** Devuelve al tráfico los autos recuperados que estén sobre un carril libre y bien orientados. */
  private rejoinTraffic(): void {
    for (const v of this.reclaimed) {
      if (!v.active || v.ai || v.isExploded || v.occupiedBy !== 'npc') {
        this.reclaimed.delete(v);
        continue;
      }
      const { x, z } = v.currentPos;
      for (const m of this.straightMovements) {
        const start = sampleMovement(m, 0);
        const s = (x - start.x) * start.tx + (z - start.z) * start.tz;
        if (s < 0 || s > m.length) continue;
        const p = sampleMovement(m, s);
        const lateral = (x - p.x) * p.tz - (z - p.z) * p.tx;
        const aligned = Math.sin(v.yaw) * p.tx + Math.cos(v.yaw) * p.tz;
        if (Math.abs(lateral) > 2 || aligned < 0.8 || !this.traffic.canSpawnAt(m, s, [], 3)) continue;
        this.reclaimed.delete(v);
        v.setAi(true);
        const size = { halfLength: v.spec.length / 2, halfWidth: v.spec.width / 2 };
        // Arranca desde donde quedó y se acomoda solo en el carril.
        this.traffic.spawn(v.id, m, s, size).lateral = lateral;
        break;
      }
    }
  }

  /** El jugador se lleva un auto ocupado: vuelve a la física normal y su conductor cae en `exit`. */
  steal(v: Vehicle, exit: { x: number; y: number; z: number }): void {
    const driver = this.driverOf(v);
    this.drivers.delete(v.id);
    this.releaseFromTraffic(v);
    this.incidents.emit({
      type: 'vehicle_stolen',
      x: v.currentPos.x,
      z: v.currentPos.z,
      time: this.time,
      actor: 'player',
      target: v.id,
    });
    // Después del aviso: el dueño no cuenta como testigo de su propio robo.
    if (driver) this.peds.eject(driver, exit, { id: v.id, x: v.currentPos.x, z: v.currentPos.z });
  }

  /**
   * El gatito pega al frente: elige al peatón más cercano en el arco y le aplica el golpe.
   * Devuelve el id del peatón golpeado, o `null` si no había nadie al alcance.
   */
  punch(
    o: { x: number; z: number; facing: number },
    combo: 1 | 2,
    opts?: { reachMult?: number; lethal?: boolean },
  ): string | null {
    const targets: Array<{ id: string; x: number; z: number }> = [
      ...this.peds.peds.filter(
        (p) => p.reaction !== 'airborne' && p.reaction !== 'hood' && p.reaction !== 'squashed' && p.reaction !== 'shattered' && p.reaction !== 'poof',
      ),
      ...this.livestock.animals.filter(
        (a) => !a.gone && a.reaction !== 'airborne' && a.reaction !== 'hood' && a.reaction !== 'squashed' && a.reaction !== 'shattered' && a.reaction !== 'poof',
      ),
    ];
    const reach = PLAYER_ATTACK.reach * (opts?.reachMult ?? 1);
    const id = pickTarget(o, targets, reach, PLAYER_ATTACK.arcDeg);
    if (!id) return null;
    const ctx = { time: this.time, emit: (inc: Parameters<IncidentBus['emit']>[0]) => this.incidents.emit(inc) };
    const hitRes = this.livestock.animals.some((a) => a.id === id)
      ? this.livestock.hit(id, o.x, o.z, combo, ctx, opts?.lethal ?? false)
      : this.peds.hit(id, o.x, o.z, combo, ctx, opts?.lethal ?? false);
    return hitRes ? id : null;
  }

  /** Busca el NPC o animal de granja caído/mareado más cercano ejecutable dentro de `reach` m. */
  findExecutable(x: number, z: number, reach = EXECUTION.reach): { id: string; x: number; z: number; livestock: boolean } | null {
    const ped = this.peds.findExecutable(x, z, reach);
    const animal = this.livestock.findExecutable(x, z, reach);
    if (!ped && !animal) return null;
    if (ped && !animal) return { id: ped.id, x: ped.x, z: ped.z, livestock: false };
    if (animal && !ped) return { id: animal.id, x: animal.x, z: animal.z, livestock: true };
    const dp = Math.hypot(ped!.x - x, ped!.z - z);
    const da = Math.hypot(animal!.x - x, animal!.z - z);
    return da < dp
      ? { id: animal!.id, x: animal!.x, z: animal!.z, livestock: true }
      : { id: ped!.id, x: ped!.x, z: ped!.z, livestock: false };
  }

  /** Ejecuta al NPC o animal caído/mareado más cercano dentro del alcance (Hotline Miami). */
  executeNear(o: { x: number; z: number }, reach = EXECUTION.reach): string | null {
    const target = this.findExecutable(o.x, o.z, reach);
    if (!target) return null;
    const ctx = { time: this.time, emit: (inc: Parameters<IncidentBus['emit']>[0]) => this.incidents.emit(inc) };
    const ok = target.livestock
      ? this.livestock.execute(target.id, o.x, o.z, ctx)
      : this.peds.execute(target.id, o.x, o.z, ctx);
    return ok ? target.id : null;
  }

  /** Lanza el arma equipada girando hacia el punto de mira para derribar enemigos a distancia. */
  throwWeapon(
    o: { x: number; y: number; z: number; facing: number },
    weaponId: WeaponId,
    aim: { x: number; z: number } | null,
    ammo: { mag: number; reserve: number },
  ): { dirX: number; dirZ: number } {
    let dirX = aim ? aim.x - o.x : Math.sin(o.facing);
    let dirZ = aim ? aim.z - o.z : Math.cos(o.facing);
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-3) {
      dirX = Math.sin(o.facing);
      dirZ = Math.cos(o.facing);
    } else {
      dirX /= len;
      dirZ /= len;
    }
    this.throwables.spawn(weaponId, o, dirX, dirZ, ammo);
    this.incidents.emit({
      type: 'weapon_thrown',
      x: o.x,
      z: o.z,
      time: this.time,
      actor: 'player',
      detail: weaponId,
      dirX,
      dirZ,
    });
    return { dirX, dirZ };
  }

  /** Reinicio instantáneo de amenazas, proyectiles y armas lanzadas para el ciclo Hotline. */
  resetForRestart(): void {
    this.resetPolice();
    this.peds.calmOwners();
    this.livestock.reset();
    this.throwables.clear();
    this.fire.clear();
    for (const p of this.projectiles.items) p.active = false;
    this.projectileHits = NO_HITS;
  }

  /** Tajo de katana: corta a todos los que estén en el arco al frente. Devuelve la dirección. */
  slash(o: { x: number; z: number; facing: number }, weapon: WeaponDef, aim: { x: number; z: number } | null): { dirX: number; dirZ: number } {
    const facing = aim ? Math.atan2(aim.x - o.x, aim.z - o.z) : o.facing;
    const dir = { dirX: Math.sin(facing), dirZ: Math.cos(facing) };
    this.incidents.emit({ type: 'katana_slash', x: o.x, z: o.z, time: this.time, actor: 'player', ...dir });
    const ctx = { time: this.time, emit: (inc: Incident) => this.incidents.emit(inc) };
    let targets: { id: string; x: number; z: number }[] = [...this.peds.peds, ...this.livestock.animals.filter((a) => !a.gone)];
    for (let id = pickTarget({ ...o, facing }, targets, weapon.range, SLASH_ARC_DEG); id; ) {
      const hit = id;
      if (this.livestock.animals.some((a) => a.id === hit)) this.livestock.shoot(hit, o.x, o.z, weapon.id, ctx);
      else this.peds.shoot(hit, o.x, o.z, weapon.id, ctx);
      targets = targets.filter((t) => t.id !== hit);
      id = pickTarget({ ...o, facing }, targets, weapon.range, SLASH_ARC_DEG);
    }
    return dir;
  }

  /** Quema a quien pise las llamas: peatones, ganado y el propio gatito. */
  private stepFire(dt: number, player: PlayerSnapshot): void {
    this.fire.step(dt);
    this.playerBurnCooldown = Math.max(0, this.playerBurnCooldown - dt);
    if (this.fire.patches.length === 0) return;
    const ctx = { time: this.time, emit: (inc: Incident) => this.incidents.emit(inc) };
    // Copia: un testigo o la policía pueden cambiar la lista al enterarse.
    for (const p of [...this.peds.peds]) {
      const f = p.reaction === 'airborne' || p.reaction === 'hood' ? null : this.fire.at(p.x, p.z);
      if (f) this.peds.ignite(p.id, f.x, f.z, ctx);
    }
    for (const a of this.livestock.animals) {
      const f = a.gone ? null : this.fire.at(a.x, a.z);
      if (f) this.livestock.ignite(a.id, f.x, f.z, ctx);
    }
    const f = player.onFoot && this.playerBurnCooldown === 0 ? this.fire.at(player.x, player.z) : null;
    if (!f) return;
    this.playerBurnCooldown = FIRE.playerCooldown;
    const len = Math.hypot(player.x - f.x, player.z - f.z);
    this.incidents.emit({
      type: 'player_hit',
      x: player.x,
      z: player.z,
      time: this.time,
      actor: 'fire',
      detail: 'molotov',
      dirX: len > 1e-3 ? (player.x - f.x) / len : 1,
      dirZ: len > 1e-3 ? (player.z - f.z) / len : 0,
    });
  }

  /**
   * El gatito dispara (o lanza) el arma `weapon` desde `o`. Si `aim` es `null`, auto-apunta al peatón más
   * cercano en el cono al frente (o recto al frente). Devuelve la dirección del disparo.
   */
  shoot(o: { x: number; y: number; z: number; facing: number }, weapon: WeaponDef, aim: { x: number; z: number } | null): { dirX: number; dirZ: number } {
    let tx: number;
    let tz: number;
    let lob: number = FIRE.defaultThrow;
    if (aim) {
      tx = aim.x;
      tz = aim.z;
      lob = Math.hypot(tx - o.x, tz - o.z);
    } else {
      const targets: Array<{ id: string; x: number; z: number }> = [
        ...this.peds.peds.filter(
          (p) =>
            p.reaction !== 'airborne' &&
            p.reaction !== 'hood' &&
            p.reaction !== 'squashed' &&
            p.reaction !== 'shattered' &&
            p.reaction !== 'poof' &&
            p.reaction !== 'downed',
        ),
        ...this.livestock.animals.filter(
          (a) =>
            !a.gone &&
            a.reaction !== 'airborne' &&
            a.reaction !== 'hood' &&
            a.reaction !== 'squashed' &&
            a.reaction !== 'shattered' &&
            a.reaction !== 'poof' &&
            a.reaction !== 'downed',
        ),
        ...(this.remoteTargets ?? []),
      ];
      const id = pickAimTarget(o, targets, weapon.range, AIM.coneDeg);
      const t = id ? targets.find((p) => p.id === id)! : null;
      tx = t ? t.x : o.x + Math.sin(o.facing);
      tz = t ? t.z : o.z + Math.cos(o.facing);
      if (t) lob = Math.hypot(tx - o.x, tz - o.z);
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
    if (weapon.kind === 'thrown') {
      // La botella cae donde se apunta, no al final del alcance.
      const range = Math.max(1.5, Math.min(weapon.range, lob - MUZZLE_FORWARD));
      this.projectiles.fire({ ...weapon, range }, o.x + dirX * MUZZLE_FORWARD, o.y + MUZZLE_HEIGHT, o.z + dirZ * MUZZLE_FORWARD, dirX, dirZ);
      this.incidents.emit({ type: 'weapon_thrown', x: o.x, z: o.z, time: this.time, actor: 'player', detail: weapon.id, dirX, dirZ });
      return { dirX, dirZ };
    }
    this.projectiles.fire(weapon, o.x + dirX * MUZZLE_FORWARD, o.y + MUZZLE_HEIGHT, o.z + dirZ * MUZZLE_FORWARD, dirX, dirZ);
    this.incidents.emit({ type: 'shot_fired', x: o.x, z: o.z, time: this.time, actor: 'player', detail: weapon.id, dirX, dirZ });
    // Cebo acústico: las armas de fuego atraen a policías y valientes cercanos hacia el disparo y asustan al ganado.
    const acousticRadius = weapon.id === 'bazooka' ? ACOUSTIC.bazookaRadius : weapon.id === 'ak47' ? ACOUSTIC.ak47Radius : ACOUSTIC.pistolRadius;
    this.peds.investigateSound(o.x, o.z, acousticRadius);
    this.livestock.scareFromSound(o.x, o.z, acousticRadius);
    this.incidents.emit({ type: 'sound_alert', x: o.x, z: o.z, time: this.time, actor: 'player', detail: String(acousticRadius) });
    return { dirX, dirZ };
  }

  /** Avanza los proyectiles y reparte sus impactos entre peatones, ganado y autos. */
  private stepProjectiles(dt: number): void {
    // Sin proyectiles en vuelo no se arma el mundo de choque (evita crear objetos en cada paso).
    if (this.projectiles.activeCount() === 0) {
      this.projectileHits = NO_HITS;
      return;
    }
    const peds: Array<{ id: string; x: number; z: number }> = [
      ...this.peds.peds.filter(
        (p) => p.reaction !== 'airborne' && p.reaction !== 'hood' && p.reaction !== 'shattered' && p.reaction !== 'poof',
      ),
      ...this.livestock.animals.filter(
        (a) => !a.gone && a.reaction !== 'airborne' && a.reaction !== 'hood' && a.reaction !== 'shattered' && a.reaction !== 'poof',
      ),
      ...(this.remoteTargets ?? []),
    ];
    const vehicles = this.vehicles
      .filter((v) => v.active && !v.airborne)
      .map((v) => ({
        id: v.id,
        x: v.currentPos.x,
        z: v.currentPos.z,
        halfLength: v.spec.length / 2,
        halfWidth: v.spec.width / 2,
        yaw: v.yaw,
      }));
    this.projectileHits = this.projectiles.step(dt, {
      peds,
      vehicles,
      player: this.lastPlayer?.onFoot ? { x: this.lastPlayer.x, z: this.lastPlayer.z } : null,
      blocked: this.rayBlocked,
    });
    if (this.remoteTargets) return;
    const ctx = { time: this.time, emit: (inc: Parameters<IncidentBus['emit']>[0]) => this.incidents.emit(inc) };
    for (const hit of this.projectileHits) {
      // Desde un poco atrás del impacto: el empujón sale hacia afuera del estallido.
      const fromX = hit.x - hit.dirX * 0.3;
      const fromZ = hit.z - hit.dirZ * 0.3;
      if (hit.hitPlayer) {
        this.incidents.emit({
          type: 'player_hit',
          x: hit.x,
          z: hit.z,
          time: this.time,
          actor: hit.actor ?? 'npc-shot',
          dirX: hit.dirX,
          dirZ: hit.dirZ,
          detail: hit.weapon,
        });
      }
      const molotov = WEAPONS[hit.weapon].kind === 'thrown';
      if (molotov) {
        this.fire.start(hit.x, hit.z, WEAPONS[hit.weapon].burstRadius);
        this.incidents.emit({ type: 'fire_started', x: hit.x, z: hit.z, time: this.time, actor: 'player' });
      }
      // A los que están en el charco de la molotov los quema `stepFire`.
      for (const id of molotov ? [] : hit.targets) {
        if (this.livestock.animals.some((a) => a.id === id)) {
          this.livestock.shoot(id, fromX, fromZ, hit.weapon, ctx);
        } else {
          this.peds.shoot(id, fromX, fromZ, hit.weapon, ctx);
        }
      }
      for (const id of hit.vehicles) {
        const v = this.vehicles.find((o) => o.id === id);
        if (!v) continue;
        const isBlast = !molotov && WEAPONS[hit.weapon].burstRadius > 0;
        const shooter = hit.owner === 'npc' ? (hit.actor ?? 'npc-shot') : 'player';
        this.incidents.emit({ type: 'vehicle_shot', x: v.currentPos.x, z: v.currentPos.z, time: this.time, actor: shooter, target: id, detail: hit.weapon });
        const localPt = worldPointToVehicleLocal(
          hit.x,
          v.currentPos.y,
          hit.z,
          v.currentPos.x,
          v.currentPos.y,
          v.currentPos.z,
          v.yaw,
        );
        const localDir = worldDirToVehicleLocal(hit.dirX, 0, hit.dirZ, v.yaw);
        const dmgRes = v.applyImpact({
          damage: isBlast ? 85 : molotov ? FIRE.vehicleDamage : 8,
          lx: localPt.x,
          ly: localPt.y,
          lz: localPt.z,
          nx: localDir.x,
          ny: 0.05,
          nz: localDir.z,
          radius: isBlast ? 1.0 : 0.36,
          depth: isBlast ? 0.22 : 0.05,
          explosive: isBlast,
        });
        if (dmgRes.justIgnited) {
          this.incidents.emit({ type: 'vehicle_burning', x: v.currentPos.x, z: v.currentPos.z, time: this.time, target: v.id });
        }
        if (dmgRes.justExploded) {
          this.incidents.emit({ type: 'vehicle_exploded', x: v.currentPos.x, z: v.currentPos.z, time: this.time, target: v.id });
        }
        if (this.isTraffic(v)) {
          this.traffic.startle(id, isBlast ? STARTLE_TIME * 2 : STARTLE_TIME);
        } else {
          const dx = v.currentPos.x - fromX;
          const dz = v.currentPos.z - fromZ;
          const len = Math.hypot(dx, dz) || 1;
          v.nudge(dx / len, dz / len, isBlast ? EXPLOSION_CAR_NUDGE : BULLET_CAR_NUDGE);
        }
      }
    }
  }

  /** Antes de `world.step()`: mueve tráfico y peatones y repuebla. */
  step(dt: number, player: PlayerSnapshot): void {
    this.time += dt;
    this.lastPlayer = player;
    if (this.remoteTargets) {
      this.stepProjectiles(dt);
      this.fire.step(dt);
      return;
    }
    this.updateVelocities(dt);

    // Tráfico.
    const external: Obstacle[] = [];
    if (player.onFoot) external.push({ id: 'player', x: player.x, z: player.z, r: 0.4, static: false, ai: false, ped: true });
    for (const v of this.vehicles) {
      if (!v.active || v.airborne || this.isTraffic(v)) continue;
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
    for (const a of this.livestock.animals) {
      if (isLivestockSolid(a)) external.push({ id: a.id, x: a.x, z: a.z, r: a.radius, static: false, ai: false, ped: true });
    }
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
      if (!v.active || v.airborne) continue;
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
        hoodHeight: v.spec.groundClearance + v.spec.height * 0.85,
        yaw: v.yaw,
        wrecked: v.isExploded,
      });
    }
    this.peds.step(dt, {
      time: this.time,
      player: { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed, vehicleId: player.vehicle?.id },
      vehicles: pedVehicles,
      canCross: (cell, ax, az, bx, bz) => this.canCross(cell, (ax + bx) / 2, (az + bz) / 2, pedVehicles),
      emit: (inc) => this.incidents.emit(inc),
      npcShoot: (ped, dirX, dirZ) => {
        if (!ped.weapon) return;
        this.fireNpcWeapon(ped.id, ped.weapon, ped.x, ped.y, ped.z, dirX, dirZ);
      },
      boardCar: (ped, carId) => this.boardCar(ped, carId),
    });

    this.livestock.step(dt, {
      time: this.time,
      player: { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed },
      vehicles: pedVehicles,
      emit: (inc) => this.incidents.emit(inc),
    });

    this.beachVolleyball.step(dt, {
      player: { x: player.x, z: player.z, onFoot: player.onFoot, speed: player.speed },
      vehicles: pedVehicles,
      players: this.peds.activeVolleyballPlayers(),
      onNpcHit: (pedId) => this.peds.triggerVolleyHit(pedId),
      onAimTarget: (pedId, x, z) => this.peds.setVolleyAim(pedId, x, z),
    });

    // Proyectiles (H6).
    this.stepProjectiles(dt);
    this.stepFire(dt, player);

    // Armas lanzadas (Hotline Miami).
    if (this.throwables.items.length > 0) {
      const throwTargets = [
        ...this.peds.peds.map((p) => ({
          id: p.id,
          x: p.x,
          z: p.z,
          down: p.gone || isDown(p),
        })),
        ...this.livestock.animals.map((a) => ({
          id: a.id,
          x: a.x,
          z: a.z,
          down: a.gone || isLivestockDown(a),
        })),
      ];
      const throwHits = this.throwables.step(dt, throwTargets, this.rayBlocked, this.throwSplashRadius);
      const ctx = { time: this.time, emit: (inc: Parameters<IncidentBus['emit']>[0]) => this.incidents.emit(inc) };
      for (const hit of throwHits) {
        for (const id of hit.targets) {
          if (this.livestock.animals.some((a) => a.id === id)) {
            this.livestock.knockdownFromThrow(id, hit.x - hit.dirX, hit.z - hit.dirZ, ctx);
          } else {
            this.peds.knockdownFromThrow(id, hit.x - hit.dirX, hit.z - hit.dirZ, ctx);
          }
        }
      }
    }

    // Búsqueda y policía (H7).
    this.stepPolice(dt, player);

    // Spawner.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = SPAWN_PERIOD;
      this.maintainPopulation(player, external);
      this.rejoinTraffic();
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
    const missing = P.pedestrians - this.peds.civilianCount();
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
    // Autos abandonados lejos (solo los que creó la ciudad, patrullas incluidas) → pool.
    for (const v of [...this.owned, ...this.policeVehicles]) {
      if (!v.active || v.ai || v === player.vehicle) continue;
      if (Math.hypot(v.currentPos.x - player.x, v.currentPos.z - player.z) > P.despawn) v.deactivate();
    }

    // Completar el tráfico.
    // Al arrancar se llena toda la ciudad de una vez; después, de a poco y fuera de cámara.
    let tries = 0;
    const maxTries = this.first ? 400 : 12;
    while (this.traffic.cars.size - this.police.cars.size < P.traffic && tries++ < maxTries) {
      const m = this.straightMovements[Math.floor(this.rng() * this.straightMovements.length)]!;
      const s = m.length / 2;
      const p = sampleMovement(m, s);
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      const [lo, hi] = this.first ? [6, P.despawn] : [P.spawnMin, P.spawnMax];
      if (d < lo || d > hi || !this.traffic.canSpawnAt(m, s, external)) continue;
      const kind: VehicleKind =
        this.rng() < TRAFFIC.scooterShare
          ? MOTORCYCLE_KINDS[Math.floor(this.rng() * MOTORCYCLE_KINDS.length)]!
          : CAR_KINDS[Math.floor(this.rng() * CAR_KINDS.length)]!;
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
    };
    const v = this.createVehicle(def);
    this.owned.add(v);
    return v;
  }
}
