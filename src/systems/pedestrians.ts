import { wrapAngle } from '../core/math';
import { DISMEMBER, FIRE, KO, OWNER, PLAYER_ATTACK, RETALIATE, RUN_OVER, WITNESS, WOUND, type BodyZone, type RunOverOutcome } from '../data/combat';
import { PERSONALITIES, POLICE_SPECIES, POPULATION, SPECIES, type PersonalityDef, type SpeciesDef } from '../data/npcs';
import { POLICE } from '../data/wanted';
import { walkHeight, type BeachTowel, type Bench, type VolleyballCourt, type WalkGraph } from '../world/city/walk';
import { VOLLEY_HOP_TIME, type VolleyPlayerRef } from './beach-volleyball';
import { BASIC_WEAPON, WEAPONS, type WeaponId } from '../data/weapons';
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
  | 'sunbathe'
  | 'volleyball'
  | 'volleyball_hit'
  | 'wave'
  | 'scared'
  | 'chat'
  | 'look'
  | 'dizzy'
  | 'knocked'
  | 'airborne'
  | 'hood'
  | 'squashed'
  | 'getup'
  | 'wounded_hit'
  | 'burning'
  | 'downed';
type Activity = 'walk' | 'wait' | 'sit' | 'sunbathe' | 'volleyball' | 'window' | 'chat' | 'idle';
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
  | 'hood'
  | 'squashed'
  | 'shattered'
  | 'getup'
  | 'shove'
  | 'poof'
  | 'wounded_hit'
  | 'downed';

/** Reacciones de combate/herida: mientras dura una, el peatón no hace caso a nada más. */
const DOWN: ReadonlySet<Reaction> = new Set([
  'dizzy',
  'knocked',
  'airborne',
  'hood',
  'squashed',
  'shattered',
  'getup',
  'shove',
  'poof',
  'wounded_hit',
  'downed',
]);
/** ¿Está incapacitado, mareado, volando o caído (no puede hacer nada más)? */
export function isDown(p: Pick<Pedestrian, 'reaction'>): boolean {
  return DOWN.has(p.reaction);
}
/** ¿Le falta una pierna (avanza saltando en la otra)? */
export function isOneLegged(p: { readonly lost: ReadonlySet<BodyZone> }): boolean {
  return p.lost.has('leg_l') || p.lost.has('leg_r');
}
/** En estas no se lo puede volver a atropellar. */
const GROUNDED_KO: ReadonlySet<Reaction> = new Set(['knocked', 'airborne', 'hood', 'squashed', 'shattered', 'getup', 'poof', 'downed']);
type Plan = 'stroll' | 'bench' | 'sunbathe' | 'volleyball' | 'window' | 'flee' | 'chase';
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
  /** Punto final tras el camino (frente a la banca, toalla o cancha). */
  finalTarget: { x: number; z: number } | null;
  bench: number;
  /** Índice de toalla de playa ocupada (-1 si ninguna). */
  towel: number;
  /** Índice de cancha y puesto de vóley playa (-1 si ninguno). */
  court: number;
  courtSlot: number;
  /** Temporizador del saltito al golpear la pelota de vóley (s). */
  volleyHop: number;
  /** Punto al que se acomoda el jugador en su mitad de cancha para recibir la pelota. */
  volleyTarget: { x: number; z: number } | null;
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
  /** Arma que porta el NPC (algunos civiles llevan pistola y disparan si los provocan). */
  weapon: WeaponId | null;
  /** Si está en modo hostil contra el jugador (lo persigue para golpear o disparar). */
  hostile: boolean;
  /** Auto que le robó el gatito y quiere recuperar (`null` = ninguno). */
  stolenCar: string | null;
  /** Segundos que lleva forcejeando la puerta. */
  grabTimer: number;
  /** Segundos hasta la próxima nubecita de enojo. */
  rageTimer: number;
  /** Enfriamiento entre golpes o disparos del NPC (s). */
  attackCooldown: number;
  /** Último aviso a la policía (s de juego). */
  lastPoliceCall: number;
  /** Salud actual y máxima (rediseño H6: daño y heridas por disparo). */
  hp: number;
  readonly maxHp: number;
  /** Recibió al menos un disparo (cojea, muestra manchas de sangre y gotea). */
  wounded: boolean;
  /** Segundos que le quedan en llamas (0 = no arde). */
  burning: number;
  /** Quemaduras permanentes: 0 = intacto, 1 = carbonizado. */
  burns: number;
  /** Heridas abiertas recibidas (balazos y tajos). */
  bulletHits: number;
  /** Marcas de bala: zona, ángulo desde donde vino el tiro (relativo al cuerpo) y semilla del punto exacto. */
  bulletMarks: { zone: BodyZone; angle: number; seed: number }[];
  /** Partes del cuerpo arrancadas. */
  lost: Set<BodyZone>;
  /** Temporizador de goteo de sangre (s). */
  bleedTimer: number;
  /** Destello rojo breve al recibir daño (0..1). */
  hitFlash: number;
  /** Terminó su *puff* o tiempo derribado: se quita en este paso. */
  gone: boolean;
  /** Policía (H7): hacia dónde persigue (`null` = no persigue), a qué velocidad y cuándo replanifica. */
  chase: { x: number; z: number } | null;
  chaseSpeed: number;
  chaseReplan: number;
  /** Seguimiento temporal cuando viaja sobre el capó de un vehículo tras un atropello lento. */
  hoodVehicleId: string | null;
  hoodAlong: number;
  hoodLateral: number;
  hoodHeight: number;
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
  /** Altura aproximada del capó sobre el suelo (m). */
  hoodHeight?: number;
  /** Orientación del vehículo en radianes (0 = +Z, +PI/2 = +X). */
  yaw?: number;
  /** Explotó: ya no sirve. */
  wrecked?: boolean;
}

export interface PedContext {
  time: number;
  player: { x: number; z: number; onFoot: boolean; speed: number; vehicleId?: string };
  vehicles: readonly PedVehicle[];
  /** ¿Se puede cruzar ahora la calle de la celda `cell` entre esos dos puntos? */
  canCross(cell: string, ax: number, az: number, bx: number, bz: number): boolean;
  emit(incident: Incident): void;
  /** Disparo de un NPC armado hacia el jugador. */
  npcShoot?: (ped: Pedestrian, dirX: number, dirZ: number) => void;
  /** El dueño llegó a su auto vacío y se sube (deja de ser peatón). */
  boardCar?: (ped: Pedestrian, carId: string) => void;
}

const ARRIVE = 0.2;
/** Radio de paso por esquinas del grafo (más holgado para no trabarse si hay varios juntos). */
const WAYPOINT_ARRIVE = 0.45;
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
/** Alto de la toalla de playa sobre la arena (m). */
export const TOWEL_HEIGHT = 0.04;

export class PedestrianSystem {
  readonly peds: Pedestrian[] = [];
  private readonly benchTaken: (string | null)[];
  private readonly towelTaken: (string | null)[];
  private readonly courtTaken: (string | null)[][];
  private readonly windows: { node: string; x: number; z: number }[];
  private readonly walkIds: string[];
  private readonly boundX: number;
  private readonly boundZ: number;
  private nextId = 0;

  constructor(
    private readonly walk: WalkGraph,
    private readonly benches: readonly Bench[],
    private readonly rng: () => number,
    private readonly towels: readonly BeachTowel[] = [],
    private readonly courts: readonly VolleyballCourt[] = [],
  ) {
    this.benchTaken = benches.map(() => null);
    this.towelTaken = towels.map(() => null);
    this.courtTaken = courts.map((c) => c.slots.map(() => null));
    this.windows = walk.windowSpots();
    this.walkIds = walk.walkableIds();
    let maxX = 0;
    let maxZ = 0;
    for (const n of walk.nodes.values()) {
      if (Math.abs(n.x) > maxX) maxX = Math.abs(n.x);
      if (Math.abs(n.z) > maxZ) maxZ = Math.abs(n.z);
    }
    this.boundX = Math.max(RUN_OVER.bounds, maxX + 3);
    this.boundZ = Math.max(RUN_OVER.bounds, maxZ + 3);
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

  /** Crea al conductor de un vehículo: un NPC como los demás, pero fuera de la calle hasta que lo bajen. */
  createDriver(role: PedRole): Pedestrian {
    return this.create(this.walkIds[0]!, role);
  }

  /** El gatito saca a `p` de su auto: cae en `at`, se levanta y, si es civil, va a recuperarlo. */
  eject(p: Pedestrian, at: { x: number; y: number; z: number }, car: { id: string; x: number; z: number }): void {
    Object.assign(p, { x: at.x, y: at.y, z: at.z, groundY: at.y, lookX: car.x, lookZ: car.z });
    p.facing = Math.atan2(car.x - at.x, car.z - at.z);
    p.node = this.walk.nearest(at.x, at.z).id;
    p.gone = false;
    p.sleep = 0;
    p.activity = 'idle';
    p.reaction = 'knocked';
    p.reactTimer = OWNER.floorTime;
    p.stolenCar = p.role === 'civilian' ? car.id : null;
    p.grabTimer = 0;
    p.rageTimer = 0;
    this.peds.push(p);
  }

  /** Se olvida del auto robado y vuelve a su rutina. */
  private forgetCar(p: Pedestrian): void {
    p.stolenCar = null;
    p.hostile = false;
    p.chase = null;
    p.plan = 'stroll';
    p.path = [];
    p.finalTarget = null;
    p.crossing = false;
    p.node = this.walk.nearest(p.x, p.z).id;
    p.activity = 'idle';
    p.timer = 0;
  }

  /** Todos los dueños se olvidan de su auto (reinicio de la partida). */
  calmOwners(): void {
    for (const p of this.peds) if (p.stolenCar) this.forgetCar(p);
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
    // En llamas nadie persigue a nadie.
    if (p.burning > 0) return;
    if (target) {
      p.chase = { x: target.x, z: target.z };
      p.chaseSpeed = speed;
      if (p.plan !== 'chase') {
        if (this.isSpotActivity(p.activity)) this.standUp(p);
        this.freeSpots(p);
        p.plan = 'chase';
        p.path = [];
        p.finalTarget = null;
        p.chaseReplan = 0;
        p.activity = 'walk';
      } else if (p.activity === 'wait') {
        p.activity = 'walk';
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
        this.freeSpots(p);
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
    const mischief =
      inc.type === 'npc_hit' ||
      inc.type === 'npc_run_over' ||
      inc.type === 'npc_shot' ||
      inc.type === 'npc_ignited' ||
      inc.type === 'vehicle_exploded';
    if (inc.type !== 'vehicle_stolen' && !mischief) return;
    for (const p of this.peds) {
      if (p.id === inc.target || p.role === 'police' || p.stolenCar || p.burning > 0 || DOWN.has(p.reaction)) continue;
      if (Math.hypot(p.x - inc.x, p.z - inc.z) > WITNESS.radius) continue;
      // Los valientes (armados o a puño limpio) que presencian violencia se vuelven hostiles y contraatacan.
      if (mischief && p.personality.id === 'brave') {
        p.hostile = true;
        if (this.isSpotActivity(p.activity)) this.standUp(p);
        this.freeSpots(p);
        p.activity = 'idle';
        continue;
      }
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

  /** ¿La toalla de playa `i` está libre? */
  isTowelFree(i: number): boolean {
    return this.towelTaken[i] === null;
  }

  /** Jugadores actualmente en cancha jugando vóley playa. */
  activeVolleyballPlayers(): VolleyPlayerRef[] {
    const out: VolleyPlayerRef[] = [];
    for (const p of this.peds) {
      if (p.gone || isDown(p) || p.activity !== 'volleyball' || p.court < 0 || p.courtSlot < 0) continue;
      const slot = this.courts[p.court]?.slots[p.courtSlot];
      if (!slot) continue;
      out.push({ id: p.id, court: p.court, side: slot.side, x: p.x, z: p.z });
    }
    return out;
  }

  /** Anima el saltito de golpe de vóley de un NPC. */
  triggerVolleyHit(pedId: string): void {
    const p = this.peds.find((o) => o.id === pedId);
    if (p && p.activity === 'volleyball') p.volleyHop = VOLLEY_HOP_TIME;
  }

  /** Indica hacia dónde se acomoda el receptor en su mitad de cancha para golpear la pelota. */
  setVolleyAim(pedId: string, x: number, z: number): void {
    const p = this.peds.find((o) => o.id === pedId);
    if (p && p.activity === 'volleyball') p.volleyTarget = { x, z };
  }

  /**
   * El gatito le pega a un peatón desde (fromX, fromZ). Devuelve en qué quedó, o `null` si no
   * existe o no se le puede pegar (vuela o ya hace *puff*).
   */
  /** Un golpe cuerpo a cuerpo del gatito (`combo`: 1 "¡poc!", 2 "¡bonk!"). Con `lethal` (máscara Tony) derriba al instante. */
  hit(
    id: string,
    fromX: number,
    fromZ: number,
    combo: 1 | 2,
    ctx: Pick<PedContext, 'time' | 'emit'>,
    lethal = false,
  ): 'dizzy' | 'knocked' | 'poof' | null {
    const p = this.peds.find((o) => o.id === id);
    if (
      !p ||
      p.reaction === 'airborne' ||
      p.reaction === 'hood' ||
      p.reaction === 'squashed' ||
      p.reaction === 'shattered' ||
      p.reaction === 'poof' ||
      p.reaction === 'downed'
    ) {
      return null;
    }
    ctx.emit({
      type: 'npc_hit',
      x: p.x,
      z: p.z,
      time: ctx.time,
      actor: 'player',
      target: p.id,
      detail: lethal || combo === 2 ? 'bonk' : 'poc',
    });
    if (p.reaction === 'knocked' || p.reaction === 'getup') return this.poof(p, ctx);
    const ko = lethal || combo === 2 || ctx.time - p.lastHit <= KO.hitMemory;
    this.strike(p, fromX, fromZ, PLAYER_ATTACK.push[lethal ? 1 : combo - 1]!, ctx.time);
    if (ko) {
      this.knockOut(p, ctx, 'player');
      return 'knocked';
    }
    this.daze(p);
    return 'dizzy';
  }

  /** Derriba a un peatón al recibir el impacto de un arma lanzada (Hotline Miami). */
  knockdownFromThrow(
    id: string,
    fromX: number,
    fromZ: number,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): boolean {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.gone || isDown(p)) return false;
    this.strike(p, fromX, fromZ, 4.8, ctx.time);
    p.hitFlash = 1;
    this.knockOut(p, ctx, 'player');
    return true;
  }

  /** Busca el NPC caído o mareado más cercano dentro de `reach` m que puede ser ejecutado en el suelo. */
  findExecutable(x: number, z: number, reach: number): Pedestrian | null {
    let best: Pedestrian | null = null;
    let bestD = Infinity;
    for (const p of this.peds) {
      if (p.gone) continue;
      if (p.reaction !== 'knocked' && p.reaction !== 'dizzy' && p.reaction !== 'getup' && p.reaction !== 'downed') continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d <= reach && d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** Ejecución en el suelo estilo Hotline Miami sobre un NPC derribado o mareado. */
  execute(
    id: string,
    fromX: number,
    fromZ: number,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): boolean {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.gone) return false;
    if (p.reaction !== 'knocked' && p.reaction !== 'dizzy' && p.reaction !== 'getup' && p.reaction !== 'downed') return false;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    p.hp = 0;
    p.wounded = true;
    p.hitFlash = 1;
    p.retaliate = false;
    p.reaction = 'poof';
    p.reactTimer = KO.poofTime;
    p.pushX = p.pushZ = 0;
    this.freeSpots(p);
    ctx.emit({
      type: 'npc_executed',
      x: p.x,
      z: p.z,
      time: ctx.time,
      actor: 'player',
      target: p.id,
      dirX: dx / len,
      dirZ: dz / len,
    });
    return true;
  }

  /**
   * Cebo acústico (Hotline Miami): el sonido de un disparo alerta a policías y civiles valientes
   * dentro del radio para que acudan a investigar el origen del ruido.
   */
  investigateSound(sx: number, sz: number, radius: number, speed = 4.2): number {
    let alerted = 0;
    for (const p of this.peds) {
      if (p.gone || isDown(p) || p.stolenCar) continue;
      const d = Math.hypot(p.x - sx, p.z - sz);
      if (d > radius) continue;
      if (p.role === 'police') {
        this.setChase(p, { x: sx, z: sz }, Math.max(p.chaseSpeed, speed));
        alerted++;
      } else if (p.personality.id === 'brave' && p.plan !== 'flee') {
        this.setChase(p, { x: sx, z: sz }, Math.max(p.walkSpeed * 1.9, 3.2));
        alerted++;
      }
    }
    return alerted;
  }

  /**
   * Un disparo real alcanza a un peatón (desde fromX, fromZ): resta vida, hace sangrar y lo deja
   * herido (cojeando y huyendo) o derribado sangrando en el suelo si su vida llega a 0.
   */
  shoot(
    id: string,
    fromX: number,
    fromZ: number,
    weapon: WeaponId,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): 'wounded' | 'downed' | null {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.reaction === 'airborne' || p.reaction === 'hood' || p.reaction === 'shattered' || p.reaction === 'poof') return null;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    ctx.emit({ type: 'npc_shot', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: weapon, dirX, dirZ });

    if (p.reaction === 'downed' || p.reaction === 'squashed') {
      p.hitFlash = 1;
      if (p.reaction === 'downed') this.tearBody(p, dirX, dirZ, weapon, ctx);
      ctx.emit({ type: 'npc_bleed', x: p.x, z: p.z, time: ctx.time, target: p.id, dirX, dirZ });
      return 'downed';
    }

    const spec = WEAPONS[weapon];
    p.hp = Math.max(0, p.hp - spec.damage);
    p.wounded = true;
    p.hitFlash = 1;
    p.bleedTimer = WOUND.bleedInterval;
    this.strike(p, fromX, fromZ, spec.knockback, ctx.time);
    p.retaliate = false;
    this.tearBody(p, dirX, dirZ, weapon, ctx);

    if (p.hp <= 0) {
      p.reaction = 'downed';
      p.reactTimer = WOUND.downedTime;
      p.vy = 0;
      this.freeSpots(p);
      ctx.emit({ type: 'npc_downed', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: weapon, dirX, dirZ });
      return 'downed';
    }

    p.reaction = 'wounded_hit';
    p.reactTimer = WOUND.flinchTime;
    ctx.emit({ type: 'npc_wounded', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: String(p.hp), dirX, dirZ });
    return 'wounded';
  }

  /** Prende fuego a un peatón (o lo mantiene ardiendo): suelta todo y huye con los brazos en alto. */
  ignite(id: string, fromX: number, fromZ: number, ctx: Pick<PedContext, 'time' | 'emit'>): void {
    const p = this.peds.find((o) => o.id === id);
    if (!p || p.gone || p.reaction === 'shattered' || p.reaction === 'poof') return;
    const fresh = p.burning <= 0;
    p.burning = FIRE.burnTime;
    if (!fresh || p.hp <= 0) return;
    if (!DOWN.has(p.reaction)) {
      if (this.isSpotActivity(p.activity)) this.standUp(p);
      p.reaction = 'none';
      this.planFlee(p, fromX, fromZ);
    }
    ctx.emit({ type: 'npc_ignited', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id });
  }

  /** Quemaduras de este paso; si se queda sin vida, cae y sigue ardiendo un rato en el suelo. */
  private burn(p: Pedestrian, dt: number, ctx: PedContext): void {
    p.burning = Math.max(0, p.burning - dt);
    p.burns = Math.min(1, p.burns + FIRE.charRate * dt);
    if (p.hp <= 0) return;
    p.hp = Math.max(0, p.hp - FIRE.burnDps * dt);
    // En el aire o sobre un capó cae solo al aterrizar, como en un atropello.
    if (p.hp > 0 || p.reaction === 'airborne' || p.reaction === 'hood') return;
    p.reaction = 'downed';
    p.reactTimer = WOUND.downedTime;
    p.vy = 0;
    this.freeSpots(p);
    ctx.emit({ type: 'npc_downed', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: 'molotov' });
  }

  /** Efecto del balazo o tajo en el cuerpo: deja la marca o arranca la parte alcanzada. */
  private tearBody(p: Pedestrian, dirX: number, dirZ: number, weapon: WeaponId, ctx: Pick<PedContext, 'time' | 'emit'>): void {
    p.bulletHits++;
    const explosive = WEAPONS[weapon].burstRadius > 0;
    // Las explosiones y la katana siempre arrancan algo; las balas primero dejan marca.
    const severs = explosive || WEAPONS[weapon].kind === 'melee';
    for (let i = 0; i < (explosive ? DISMEMBER.explosiveParts : 1); i++) {
      const zone = this.pickZone(p, severs);
      if (!zone) return;
      if (zone === 'torso' || (!severs && p.bulletHits < DISMEMBER.minHits)) {
        if (p.bulletMarks.length < DISMEMBER.maxMarks) {
          p.bulletMarks.push({ zone, angle: wrapAngle(Math.atan2(-dirX, -dirZ) - p.facing), seed: this.rng() });
        }
        continue;
      }
      p.lost.add(zone);
      // Con un solo brazo ya no puede sostener el rifle.
      if (zone === 'arm_l' || zone === 'arm_r') p.weapon = null;
      ctx.emit({ type: 'npc_dismembered', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id, detail: zone, dirX, dirZ });
    }
  }

  private pickZone(p: Pedestrian, limbsOnly: boolean): BodyZone | null {
    const zones = (Object.keys(DISMEMBER.zoneWeight) as BodyZone[]).filter((z) => {
      if (p.lost.has(z)) return false;
      if (z === 'torso') return !limbsOnly;
      if (p.hp <= 0) return true;
      // Vivo conserva el cráneo y al menos una pierna para seguir huyendo.
      return z !== 'skull' && !(z.startsWith('leg') && isOneLegged(p));
    });
    if (zones.length === 0) return null;
    return pickWeighted(zones.map((id) => ({ id, weight: DISMEMBER.zoneWeight[id] })), this.rng).id;
  }

  /**
   * Onda expansiva de una explosión de vehículo: daña y empuja lejos a los peatones alrededor
   * (los más cercanos mueren/caen al instante; los más alejados quedan heridos).
   */
  blast(
    ex: number,
    ez: number,
    radius: number,
    lethalRadius: number,
    maxDamage: number,
    pushSpeed: number,
    ctx: Pick<PedContext, 'time' | 'emit'>,
  ): number {
    let affected = 0;
    for (const p of this.peds) {
      if (p.gone || p.reaction === 'shattered' || p.reaction === 'poof') continue;
      const dx = p.x - ex;
      const dz = p.z - ez;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;

      const len = dist > 1e-3 ? dist : 1;
      const dirX = dist > 1e-3 ? dx / len : 1;
      const dirZ = dist > 1e-3 ? dz / len : 0;
      const falloff = Math.max(0.2, Math.min(1, 1 - dist / radius));
      const dmg = dist <= lethalRadius ? maxDamage : Math.round(maxDamage * falloff);

      p.hp = Math.max(0, p.hp - dmg);
      p.wounded = true;
      p.hitFlash = 1;
      p.bleedTimer = WOUND.bleedInterval;
      p.retaliate = false;
      this.strike(p, ex, ez, pushSpeed * falloff, ctx.time);
      affected++;

      if (p.hp <= 0) {
        p.reaction = 'downed';
        p.reactTimer = WOUND.downedTime;
        p.vy = 0;
        this.freeSpots(p);
        ctx.emit({
          type: 'npc_downed',
          x: p.x,
          z: p.z,
          time: ctx.time,
          actor: 'explosion',
          target: p.id,
          detail: 'explosion',
          dirX,
          dirZ,
        });
      } else {
        p.reaction = 'wounded_hit';
        p.reactTimer = WOUND.flinchTime;
        ctx.emit({
          type: 'npc_wounded',
          x: p.x,
          z: p.z,
          time: ctx.time,
          actor: 'explosion',
          target: p.id,
          detail: String(p.hp),
          dirX,
          dirZ,
        });
      }
    }
    return affected;
  }

  /** Pegarle a alguien en el suelo: desaparece en un *puff* (nunca queda tirado). */
  private poof(p: Pedestrian, ctx: Pick<PedContext, 'time' | 'emit'>): 'poof' {
    p.reaction = 'poof';
    p.reactTimer = KO.poofTime;
    p.pushX = p.pushZ = 0;
    this.freeSpots(p);
    ctx.emit({ type: 'npc_poofed', x: p.x, z: p.z, time: ctx.time, actor: 'player', target: p.id });
    return 'poof';
  }

  /** Interrumpe lo que hacía y lo empuja lejos de (fromX, fromZ). */
  private strike(p: Pedestrian, fromX: number, fromZ: number, push: number, time: number): void {
    if (this.isSpotActivity(p.activity)) this.standUp(p);
    this.freeSpots(p);
    if (p.activity === 'chat' || p.activity === 'window' || p.activity === 'wait') p.activity = 'idle';
    p.lastHit = time;
    const len = Math.hypot(p.x - fromX, p.z - fromZ) || 1;
    p.pushX = ((p.x - fromX) / len) * push;
    p.pushZ = ((p.z - fromZ) / len) * push;
    p.lookX = fromX;
    p.lookZ = fromZ;
    p.groundY = p.y;
  }

  /** Mareado con pajaritos; los valientes contraatacan al terminar (a golpes o disparos). */
  private daze(p: Pedestrian): void {
    p.reaction = 'dizzy';
    p.reactTimer = KO.dizzyTime;
    p.retaliate = p.role === 'civilian' && p.personality.id === 'brave' && (p.weapon !== null || this.rng() < RETALIATE.chance);
    if (p.retaliate) p.hostile = true;
  }

  private knockOut(p: Pedestrian, ctx: Pick<PedContext, 'time' | 'emit'>, actor: string): void {
    p.reaction = 'knocked';
    p.reactTimer = KO.knockedTime;
    p.retaliate = false;
    p.vy = 0;
    ctx.emit({ type: 'npc_knocked', x: p.x, z: p.z, time: ctx.time, actor, target: p.id });
  }

  /**
   * Un vehículo pasa sobre un peatón: el resultado depende de la velocidad del vehículo.
   * - Baja (`minSpeed..squashSpeed`): lo empuja arriba del capó y luego cae rodando.
   * - Media (`squashSpeed..shatterSpeed`): lo aplasta contra el pavimento.
   * - Alta (`>= shatterSpeed`): lo desmiembra.
   */
  private runOver(p: Pedestrian, v: PedVehicle, along: number, lateral: number, ctx: PedContext): void {
    if (this.isSpotActivity(p.activity)) this.standUp(p);
    this.freeSpots(p);
    if (p.activity === 'chat' || p.activity === 'window' || p.activity === 'wait') p.activity = 'idle';
    const dx = v.vx / v.speed;
    const dz = v.vz / v.speed;
    const outcome: RunOverOutcome =
      v.speed >= RUN_OVER.shatterSpeed ? 'shattered' : v.speed >= RUN_OVER.squashSpeed ? 'squashed' : 'hood';

    p.retaliate = false;
    p.lookX = v.x;
    p.lookZ = v.z;
    p.groundY = p.y;
    p.wounded = true;
    p.hitFlash = 1;
    p.bleedTimer = WOUND.bleedInterval;

    if (outcome === 'shattered') {
      p.hp = 0;
      p.vy = 0;
      p.pushX = p.pushZ = 0;
      p.reaction = 'shattered';
      p.reactTimer = 0;
      p.gone = true;
      this.freeSpots(p);
    } else if (outcome === 'squashed') {
      p.hp = 0;
      p.vy = 0;
      const skid = Math.min(v.speed * 0.22, 1.8);
      p.pushX = dx * skid;
      p.pushZ = dz * skid;
      p.reaction = 'squashed';
      p.reactTimer = RUN_OVER.squashedTime;
      this.freeSpots(p);
    } else {
      const hl = v.halfLength ?? 1.1;
      const hw = v.halfWidth ?? 0.6;
      const side = lateral === 0 ? 1 : Math.sign(lateral);
      const carry = Math.min(v.speed * RUN_OVER.carry, RUN_OVER.maxCarry);
      p.hp = Math.max(0, p.hp - RUN_OVER.hoodDamage);
      p.vy = 0;
      p.bounced = false;
      p.reaction = 'hood';
      p.reactTimer = RUN_OVER.hoodTime;
      p.hoodVehicleId = v.id;
      p.hoodAlong = Math.max(-hl * 0.4, Math.min(hl * 0.75, along));
      p.hoodLateral = Math.max(-hw * 0.75, Math.min(hw * 0.75, lateral));
      p.hoodHeight = v.hoodHeight ?? 0.85;
      p.pushX = dx * carry + dz * side * 1.4;
      p.pushZ = dz * carry - dx * side * 1.4;
      p.facing = Math.atan2(-dx, -dz);
    }

    ctx.emit({
      type: 'npc_run_over',
      x: p.x,
      z: p.z,
      time: ctx.time,
      actor: v.id,
      target: p.id,
      detail: outcome,
      dirX: dx,
      dirZ: dz,
    });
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
      p.hitFlash = Math.max(0, p.hitFlash - h * 3.5);
      p.animTime += h;
      if (p.wounded && !p.gone) {
        p.bleedTimer -= h;
        if (p.bleedTimer <= 0) {
          p.bleedTimer = WOUND.bleedInterval * (p.reaction === 'downed' || p.reaction === 'squashed' ? 1.5 : 1);
          ctx.emit({ type: 'npc_bleed', x: p.x, z: p.z, time: ctx.time, target: p.id });
        }
      }
      if (p.burning > 0) this.burn(p, h, ctx);
      if (!far) this.react(p, ctx);
      this.act(p, h, ctx, far);
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!;
      if (!p.gone) continue;
      this.freeSpots(p);
      this.peds.splice(i, 1);
    }
  }

  /** Animación que corresponde al estado actual. */
  anim(p: Pedestrian): PedAnim {
    if (p.burning > 0 && !DOWN.has(p.reaction)) return 'burning';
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
      case 'hood':
        return 'hood';
      case 'squashed':
        return 'squashed';
      case 'shattered':
        return 'downed';
      case 'getup':
        return 'getup';
      case 'wounded_hit':
        return 'wounded_hit';
      case 'downed':
        return 'downed';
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
        return p.plan === 'flee' || p.stolenCar ? 'run' : 'walk';
      case 'sit':
        return 'sit';
      case 'sunbathe':
        return 'sunbathe';
      case 'volleyball':
        return p.volleyHop > 0 ? 'volleyball_hit' : 'volleyball';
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
    const corpse = p.reaction === 'downed';
    if (corpse || !GROUNDED_KO.has(p.reaction)) {
      for (const v of ctx.vehicles) {
        if (v.ai || v.speed <= RUN_OVER.minSpeed) continue;
        if (corpse && v.speed < RUN_OVER.shatterSpeed) continue;
        const dx = v.vx / v.speed;
        const dz = v.vz / v.speed;
        const rx = p.x - v.x;
        const rz = p.z - v.z;
        const along = rx * dx + rz * dz;
        const lateral = rx * dz - rz * dx;
        const hl = (v.halfLength ?? 1.1) + RUN_OVER.margin;
        const hw = (v.halfWidth ?? 0.6) + RUN_OVER.margin;
        if (Math.abs(along) <= hl && Math.abs(lateral) <= hw) {
          this.runOver(p, v, along, lateral, ctx);
          return;
        }
      }
    }
    if (p.burning > 0 || p.reaction === 'hop' || p.reaction === 'scared' || DOWN.has(p.reaction)) return;
    // Los perritos policía no se asustan, ni saludan, ni conversan: están de servicio.
    if (p.role === 'police') return;
    // El dueño de un auto robado está demasiado furioso para asustarse, saludar o conversar.
    if (p.stolenCar) return;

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
          if (this.isSpotActivity(p.activity)) this.standUp(p);
          this.freeSpots(p);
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
    if (p.nearPlayer && !wasNear && p.reaction === 'none' && p.greetCooldown === 0 && !this.isSpotActivity(p.activity)) {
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
    const bumpDist = p.activity === 'volleyball' ? 0.45 : p.activity === 'sunbathe' ? 0.5 : 0.7;
    if (player.onFoot && dp < bumpDist && p.activity !== 'walk' && p.reaction === 'none') {
      if (this.isSpotActivity(p.activity)) this.standUp(p);
      this.freeSpots(p);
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
    if (this.isSpotActivity(p.activity)) this.standUp(p);
    this.freeSpots(p);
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

    if (p.burning > 0) {
      p.reaction = 'none';
      if (p.plan !== 'flee' || p.activity !== 'walk' || p.path.length === 0) this.planFlee(p, p.x, p.z);
      this.walkStep(p, dt, ctx, far);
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

    if (p.stolenCar && this.ownerStep(p, p.stolenCar, dt, ctx)) return;

    if (p.plan === 'chase' && p.chase) {
      this.chaseStep(p, dt, ctx, far);
      return;
    }

    if (p.hostile && p.role === 'civilian') {
      p.attackCooldown = Math.max(0, p.attackCooldown - dt);
      if (!ctx.player.onFoot) {
        p.hostile = false;
      } else {
        const dx = ctx.player.x - p.x;
        const dz = ctx.player.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 18) {
          p.hostile = false;
        } else if (dist > 0.01) {
          const nx = dx / dist;
          const nz = dz / dist;
          const hop = isOneLegged(p) ? DISMEMBER.oneLegFactor : 1;
          this.turnTowards(p, Math.atan2(nx, nz), dt);
          if (p.weapon !== null) {
            if (dist <= 11) {
              p.activity = 'idle';
              if (p.attackCooldown <= 0) {
                ctx.npcShoot?.(p, nx, nz);
                p.attackCooldown = 1.25 + this.rng() * 0.55;
              }
            } else {
              p.activity = 'walk';
              p.plan = 'flee';
              this.move(p, nx * 2.4 * hop, nz * 2.4 * hop, dt, false);
            }
          } else if (dist <= RETALIATE.reach && p.attackCooldown <= 0) {
            p.reaction = 'shove';
            p.reactTimer = RETALIATE.windup;
            p.attackCooldown = 1.4;
          } else {
            p.activity = 'walk';
            p.plan = 'flee';
            this.move(p, nx * 2.6 * hop, nz * 2.6 * hop, dt, false);
          }
          return;
        }
      }
    }

    switch (p.activity) {
      case 'sit':
      case 'sunbathe':
      case 'window':
      case 'idle':
      case 'chat':
        if (p.activity === 'chat' || p.activity === 'window') {
          this.turnTowards(p, Math.atan2(p.lookX - p.x, p.lookZ - p.z), dt);
        }
        p.timer -= dt;
        if (p.timer <= 0) {
          if (p.activity === 'sit' || p.activity === 'sunbathe') this.standUp(p);
          if (p.activity === 'chat') p.activity = 'walk';
          else this.newPlan(p);
        }
        return;
      case 'volleyball': {
        p.volleyHop = Math.max(0, p.volleyHop - dt);
        const court = p.court >= 0 ? this.courts[p.court] : undefined;
        const slot = court && p.courtSlot >= 0 ? court.slots[p.courtSlot] : undefined;
        if (court && slot) {
          this.turnTowards(p, slot.facing, dt);
          const goal = p.volleyTarget ?? slot;
          const dx = goal.x - p.x;
          const dz = goal.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.08) {
            const step = Math.min(2.1, d / Math.max(dt, 1e-3));
            const vx = (dx / d) * step;
            const vz = (dz / d) * step;
            p.x += vx * dt;
            p.z += vz * dt;
            p.vx = vx;
            p.vz = vz;
          } else if (p.volleyTarget) {
            p.volleyTarget = null;
          }
          p.y = walkHeight(false, 0);
        }
        p.timer -= dt;
        if (p.timer <= 0) {
          this.standUp(p);
          this.newPlan(p);
        }
        return;
      }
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

  /**
   * Dueño de un auto robado: corre tras él, baja al gatito si lo alcanza, le pelea si anda cerca y
   * se vuelve a subir cuando el auto queda libre. Devuelve `true` si ya resolvió el paso; si no,
   * siguen la persecución (`chase`) o la pelea (`hostile`) de siempre.
   */
  private ownerStep(p: Pedestrian, carId: string, dt: number, ctx: PedContext): boolean {
    const { player } = ctx;
    const car = ctx.vehicles.find((v) => v.id === carId);
    if (!car || car.wrecked || Math.hypot(car.x - p.x, car.z - p.z) > OWNER.giveUp) {
      this.forgetCar(p);
      // Sin auto que recuperar, solo le queda la bronca.
      p.hostile = car?.wrecked === true;
      return false;
    }
    p.rageTimer -= dt;
    if (p.rageTimer <= 0) {
      p.rageTimer = OWNER.ragePeriod;
      ctx.emit({ type: 'owner_angry', x: p.x, z: p.z, time: ctx.time, actor: p.id, target: car.id });
    }

    const inCar = player.vehicleId === car.id;
    const dist = Math.hypot(player.x - p.x, player.z - p.z);
    if (player.onFoot && dist < (p.hostile ? OWNER.fightLeash : OWNER.fightRadius)) {
      if (!p.hostile) {
        p.hostile = true;
        p.plan = 'flee';
        p.chase = null;
        p.path = [];
        p.finalTarget = null;
        p.crossing = false;
      }
      return false;
    }
    p.hostile = false;

    if (bodyGap(p, car) > OWNER.grabReach || (inCar && car.speed > OWNER.grabSpeed)) {
      p.grabTimer = 0;
      this.setChase(p, car, OWNER.chaseSpeed);
      return false;
    }
    p.activity = 'idle';
    this.turnTowards(p, Math.atan2(car.x - p.x, car.z - p.z), dt);
    p.grabTimer += dt;
    if (p.grabTimer < OWNER.grabTime) return true;
    p.grabTimer = 0;
    if (inCar) {
      p.attackCooldown = OWNER.firstPunch;
      ctx.emit({ type: 'player_pulled_out', x: p.x, z: p.z, time: ctx.time, actor: p.id, target: car.id });
    } else {
      this.forgetCar(p);
      p.gone = true;
      ctx.boardCar?.(p, car.id);
    }
    return true;
  }

  /** Mareo, K.O., vuelo, capó, aplastado, levantarse, empujón y *puff*. */
  private actDown(p: Pedestrian, dt: number, ctx: PedContext): void {
    const bx = this.boundX;
    const bz = this.boundZ;
    if (p.reaction === 'hood') {
      p.reactTimer -= dt;
      const u = 1 - Math.max(0, p.reactTimer) / RUN_OVER.hoodTime;
      const liftK = Math.min(1, u / 0.28);
      p.y = p.groundY + (p.hoodHeight - p.groundY) * liftK;
      const v = p.hoodVehicleId ? ctx.vehicles.find((o) => o.id === p.hoodVehicleId) : undefined;
      if (v) {
        const hasVel = v.speed > 0.2;
        const fx = hasVel ? v.vx / v.speed : v.yaw !== undefined ? Math.sin(v.yaw) : 0;
        const fz = hasVel ? v.vz / v.speed : v.yaw !== undefined ? Math.cos(v.yaw) : 1;
        const side = p.hoodLateral === 0 ? 1 : Math.sign(p.hoodLateral);
        p.hoodAlong -= 0.7 * dt;
        p.hoodLateral += side * 0.9 * dt;
        p.x = Math.max(-bx, Math.min(bx, v.x + fx * p.hoodAlong + fz * p.hoodLateral));
        p.z = Math.max(-bz, Math.min(bz, v.z + fz * p.hoodAlong - fx * p.hoodLateral));
        const carry = Math.min(v.speed * RUN_OVER.carry, RUN_OVER.maxCarry);
        p.pushX = fx * carry + fz * side * 1.4;
        p.pushZ = fz * carry - fx * side * 1.4;
        p.facing = Math.atan2(-fx, -fz);
      } else {
        p.x = Math.max(-bx, Math.min(bx, p.x + p.pushX * dt));
        p.z = Math.max(-bz, Math.min(bz, p.z + p.pushZ * dt));
        p.reactTimer = 0;
      }
      if (p.reactTimer <= 0) {
        p.hoodVehicleId = null;
        p.reaction = 'airborne';
        p.vy = RUN_OVER.launchUp[0];
        p.bounced = false;
        p.reactTimer = 0;
      }
      return;
    }

    if (p.reaction === 'airborne') {
      p.x = Math.max(-bx, Math.min(bx, p.x + p.pushX * dt));
      p.z = Math.max(-bz, Math.min(bz, p.z + p.pushZ * dt));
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
          if (p.hp <= 0) {
            p.reaction = 'downed';
            p.reactTimer = WOUND.downedTime;
            p.vy = 0;
            this.freeSpots(p);
            ctx.emit({ type: 'npc_downed', x: p.x, z: p.z, time: ctx.time, actor: 'landing', target: p.id });
          } else {
            this.knockOut(p, ctx, 'landing');
          }
        }
      }
      return;
    }

    // Empujón del golpe, que se frena enseguida.
    if (p.pushX !== 0 || p.pushZ !== 0) {
      p.x = Math.max(-bx, Math.min(bx, p.x + p.pushX * dt));
      p.z = Math.max(-bz, Math.min(bz, p.z + p.pushZ * dt));
      const k = Math.exp(-8 * dt);
      p.pushX *= k;
      p.pushZ *= k;
      if (Math.hypot(p.pushX, p.pushZ) < 0.05) p.pushX = p.pushZ = 0;
    }
    p.reactTimer -= dt;

    switch (p.reaction) {
      case 'wounded_hit':
        if (p.reactTimer > 0) return;
        this.recover(p);
        return;
      case 'downed':
      case 'squashed':
        if (p.reactTimer <= 0) p.gone = true;
        return;
      case 'shattered':
        p.gone = true;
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
    if (p.stolenCar) p.activity = 'idle';
    else if (p.wounded || p.personality.onCrime === 'flee') this.planFlee(p, p.lookX, p.lookZ);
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
          // Los policías en persecución y quien está en llamas cruzan sin quedarse esperando en la esquina.
          if (p.plan !== 'chase' && p.burning <= 0) {
            // Llegó a la esquina: a cruzar solo si no viene nadie.
            const a = this.walk.nodes.get(p.node)!;
            const b = this.walk.nodes.get(nextId)!;
            if (Math.hypot(p.x - a.x, p.z - a.z) < 0.5 && link.cell && !ctx.canCross(link.cell, a.x, a.z, b.x, b.z)) {
              p.activity = 'wait';
              return;
            }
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
    const baseSpeed = p.plan === 'chase' ? p.chaseSpeed : p.walkSpeed * (p.burning > 0 ? FIRE.panicFactor : p.plan === 'flee' ? RUN_FACTOR : 1);
    const speed = isOneLegged(p) ? baseSpeed * DISMEMBER.oneLegFactor : (p.wounded || p.burns > 0) && p.burning <= 0 ? baseSpeed * WOUND.limpFactor : baseSpeed;
    const arrive = nextId ? WAYPOINT_ARRIVE : ARRIVE;
    if (dist < arrive) {
      if (nextId) {
        p.path.shift();
        p.node = nextId;
        p.crossing = false;
      } else {
        p.finalTarget = null;
      }
      return;
    }
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const moveSpeed = Math.min(speed, dist / dt);
    let vx = dirX * moveSpeed;
    let vz = dirZ * moveSpeed;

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
        let sepX = 0;
        let sepZ = 0;
        for (const o of this.peds) {
          if (o === p) continue;
          const ox = p.x - o.x;
          const oz = p.z - o.z;
          const od = Math.hypot(ox, oz);
          if (od < SEPARATION && od > 1e-3) {
            const k = ((SEPARATION - od) / SEPARATION) * speed * 0.8;
            sepX += (ox / od) * k;
            sepZ += (oz / od) * k;
          }
        }
        // La separación desvía lateralmente pero nunca frena ni empuja hacia atrás en una esquina.
        const sepAlong = sepX * dirX + sepZ * dirZ;
        const minAlong = -moveSpeed * 0.6;
        if (sepAlong < minAlong) {
          const fix = minAlong - sepAlong;
          sepX += dirX * fix;
          sepZ += dirZ * fix;
        }
        const sepLen = Math.hypot(sepX, sepZ);
        const maxSep = speed * 0.9;
        if (sepLen > maxSep) {
          sepX = (sepX / sepLen) * maxSep;
          sepZ = (sepZ / sepLen) * maxSep;
        }
        vx += sepX;
        vz += sepZ;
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
      // Si ya está en el mismo nodo más cercano que el objetivo, ir directo a `finalTarget` sin volver a la esquina.
      if (path.length === 0) {
        p.path = [];
      } else {
        // Sin volver atrás: si ya va pasado el nodo más cercano rumbo al siguiente, lo saltea.
        const next = this.walk.nodes.get(path[0]!)!;
        const past = Math.hypot(p.x - next.x, p.z - next.z) < Math.hypot(start.x - next.x, start.z - next.z);
        p.path = past || Math.hypot(p.x - start.x, p.z - start.z) <= 0.5 ? path : [start.id, ...path];
      }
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
    if (p.plan === 'sunbathe' && p.towel >= 0) {
      const tw = this.towels[p.towel]!;
      p.activity = 'sunbathe';
      p.timer = 12 + this.rng() * 14;
      p.x = tw.x;
      p.z = tw.z;
      p.y = walkHeight(false, 0) + TOWEL_HEIGHT;
      p.facing = tw.facing;
      return;
    }
    if (p.plan === 'volleyball' && p.court >= 0 && p.courtSlot >= 0) {
      const slot = this.courts[p.court]!.slots[p.courtSlot]!;
      p.activity = 'volleyball';
      p.timer = 18 + this.rng() * 16;
      p.x = slot.x;
      p.z = slot.z;
      p.y = walkHeight(false, 0);
      p.facing = slot.facing;
      p.volleyHop = 0;
      p.volleyTarget = null;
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

  private isSpotActivity(activity: Activity): boolean {
    return activity === 'sit' || activity === 'sunbathe' || activity === 'volleyball';
  }

  private standUp(p: Pedestrian): void {
    if (p.bench >= 0) {
      const b = this.benches[p.bench]!;
      // Un pasito al frente de la banca.
      p.x = b.x + Math.sin(b.facing) * 0.5;
      p.z = b.z + Math.cos(b.facing) * 0.5;
    }
    p.y = walkHeight(false, 0);
    this.freeSpots(p);
    p.activity = 'idle';
    p.timer = 0.3;
  }

  private freeSpots(p: Pedestrian): void {
    if (p.bench >= 0 && this.benchTaken[p.bench] === p.id) this.benchTaken[p.bench] = null;
    p.bench = -1;
    if (p.towel >= 0 && this.towelTaken[p.towel] === p.id) this.towelTaken[p.towel] = null;
    p.towel = -1;
    if (p.court >= 0 && p.courtSlot >= 0 && this.courtTaken[p.court]?.[p.courtSlot] === p.id) {
      this.courtTaken[p.court]![p.courtSlot] = null;
    }
    p.court = -1;
    p.courtSlot = -1;
    p.volleyHop = 0;
    p.volleyTarget = null;
  }

  /** Tras una reacción: vuelve al nodo más cercano y retoma lo que hacía. */
  private resumePath(p: Pedestrian): void {
    if (this.isSpotActivity(p.activity)) return;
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
    this.freeSpots(p);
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

    // Actividades de playa: si está en la arena, prioriza jugar vóley playa o acostarse en una toalla.
    const onBeach = this.walk.nodes.get(p.node)?.lot === 'beach';
    if (onBeach && (this.towels.length > 0 || this.courts.length > 0)) {
      if (r < 0.48 && this.tryPlanVolleyball(p)) return;
      if (r < 0.9 && this.tryPlanSunbathe(p)) return;
      if (this.tryPlanVolleyball(p)) return;
    }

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

  /** Intenta reservar una toalla libre cercana en la playa para acostarse a tomar sol. */
  private tryPlanSunbathe(p: Pedestrian): boolean {
    const free: number[] = [];
    for (let i = 0; i < this.towels.length; i++) {
      if (this.towelTaken[i] !== null) continue;
      const tw = this.towels[i]!;
      if (Math.hypot(tw.x - p.x, tw.z - p.z) <= 28) free.push(i);
    }
    if (free.length === 0) return false;
    // Prefiere las toallas más cercanas (entre las 4 más próximas) para que lleguen rápido.
    free.sort((a, b) => {
      const ta = this.towels[a]!;
      const tb = this.towels[b]!;
      return Math.hypot(ta.x - p.x, ta.z - p.z) - Math.hypot(tb.x - p.x, tb.z - p.z);
    });
    const pickPool = Math.min(free.length, 4);
    const i = free[Math.floor(this.rng() * pickPool)]!;
    const tw = this.towels[i]!;
    const path = this.walk.path(p.node, tw.node);
    if (!path) return false;
    this.towelTaken[i] = p.id;
    p.towel = i;
    p.plan = 'sunbathe';
    p.path = path;
    p.finalTarget = { x: tw.x, z: tw.z };
    return true;
  }

  /** Intenta reservar un puesto libre en una cancha de vóley playa cercana (equilibrando ambos lados). */
  private tryPlanVolleyball(p: Pedestrian): boolean {
    if (this.courts.length === 0) return false;
    // Ordena las canchas por distancia al NPC.
    const order = this.courts
      .map((c, idx) => ({ idx, c, dist: Math.hypot(c.x - p.x, c.z - p.z) }))
      .filter((o) => o.dist <= 32)
      .sort((a, b) => a.dist - b.dist);
    for (const { idx, c } of order) {
      const taken = this.courtTaken[idx]!;
      let leftCount = 0;
      let rightCount = 0;
      const freeLeft: number[] = [];
      const freeRight: number[] = [];
      for (let s = 0; s < c.slots.length; s++) {
        const side = c.slots[s]!.side;
        if (taken[s] !== null) {
          if (side === -1) leftCount++;
          else rightCount++;
        } else if (side === -1) {
          freeLeft.push(s);
        } else {
          freeRight.push(s);
        }
      }
      // Elige el lado con menos jugadores para armar el 1v1 / 2v2 rápido.
      let candidates: number[];
      if (freeLeft.length > 0 && (leftCount <= rightCount || freeRight.length === 0)) candidates = freeLeft;
      else if (freeRight.length > 0) candidates = freeRight;
      else continue;

      const slotIdx = candidates[Math.floor(this.rng() * candidates.length)]!;
      const slot = c.slots[slotIdx]!;
      const path = this.walk.path(p.node, c.node);
      if (!path) continue;
      taken[slotIdx] = p.id;
      p.court = idx;
      p.courtSlot = slotIdx;
      p.plan = 'volleyball';
      p.path = path;
      p.finalTarget = { x: slot.x, z: slot.z };
      return true;
    }
    return false;
  }

  private create(nodeId: string, role: PedRole = 'civilian'): Pedestrian {
    const rng = this.rng;
    const police = role === 'police';
    const species = police ? POLICE_SPECIES : SPECIES[Math.floor(rng() * SPECIES.length)]!;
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
      towel: -1,
      court: -1,
      courtSlot: -1,
      volleyHop: 0,
      volleyTarget: null,
      timer: n.lot === 'beach' ? 0.05 + rng() * 0.2 : rng() * 1.5,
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
      weapon: police ? POLICE.weapon : personality.id === 'brave' && rng() < 0.55 ? BASIC_WEAPON : null,
      hostile: false,
      stolenCar: null,
      grabTimer: 0,
      rageTimer: 0,
      attackCooldown: police ? POLICE.shootWindup : 0,
      lastPoliceCall: -Infinity,
      hp: WOUND.maxHp,
      maxHp: WOUND.maxHp,
      wounded: false,
      burning: 0,
      burns: 0,
      bulletHits: 0,
      bulletMarks: [],
      lost: new Set(),
      bleedTimer: 0,
      hitFlash: 0,
      gone: false,
      chase: null,
      chaseSpeed: 0,
      chaseReplan: 0,
      hoodVehicleId: null,
      hoodAlong: 0,
      hoodLateral: 0,
      hoodHeight: 0.85,
    };
    return p;
  }
}

/** Distancia de un peatón a la carrocería (0 = tocándola). */
function bodyGap(p: Pedestrian, v: PedVehicle): number {
  const yaw = v.yaw ?? 0;
  const rx = p.x - v.x;
  const rz = p.z - v.z;
  const along = Math.abs(rx * Math.sin(yaw) + rz * Math.cos(yaw)) - (v.halfLength ?? 1.1);
  const lateral = Math.abs(rx * Math.cos(yaw) - rz * Math.sin(yaw)) - (v.halfWidth ?? 0.6);
  return Math.hypot(Math.max(0, along), Math.max(0, lateral));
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
