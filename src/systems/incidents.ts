/**
 * Bus de "incidentes": todo lo que pasa en la calle y que otros sistemas pueden querer saber
 * (testigos, efectos, policía y búsqueda en H5–H7). Lógica pura, sin Three.js.
 */

export type IncidentType =
  /** El jugador sacó a un conductor de su vehículo. */
  | 'vehicle_stolen'
  /** Un vehículo pasó demasiado cerca de un peatón y este tuvo que saltar a un lado. */
  | 'near_miss'
  /** Un peatón se asustó (por un incidente cercano o un vehículo encima). */
  | 'npc_scared'
  /** El gatito le pegó a un peatón (`detail`: `poc` o `bonk`). */
  | 'npc_hit'
  /** Un peatón quedó K.O. (por un golpe o al aterrizar tras un atropello). */
  | 'npc_knocked'
  /** Un vehículo atropelló a un peatón (`detail`: `hood` | `squashed` | `shattered`). */
  | 'npc_run_over'
  /** Un peatón K.O. recibió otro golpe y desapareció en un *puff*. */
  | 'npc_poofed'
  /** Un testigo chismoso llamó a la policía (base de H7). */
  | 'police_called'
  /** Un peatón valiente empujó al gatito (`dirX`, `dirZ`: hacia dónde). */
  | 'player_hit'
  /** El dueño de un auto robado echa humo de la rabia mientras lo persigue (`target`: el auto). */
  | 'owner_angry'
  /** El dueño bajó al gatito del auto robado (`target`: el auto). */
  | 'player_pulled_out'
  /** El gatito disparó (`detail`: id del arma). */
  | 'shot_fired'
  /** Una bala alcanzó a un peatón (`detail`: id del arma; `dirX`/`dirZ`: dirección del tiro). */
  | 'npc_shot'
  /** Un peatón quedó dañado/herido por disparo (`detail`: HP restante). */
  | 'npc_wounded'
  /** Un peatón llegó a 0 HP y cayó herido sangrando en el suelo (`detail`: id del arma). */
  | 'npc_downed'
  /** A un peatón se le arrancó una parte del cuerpo (`detail`: `BodyZone`). */
  | 'npc_dismembered'
  /** Un peatón herido o caído gotea sangre en el suelo. */
  | 'npc_bleed'
  /** Una bala alcanzó a un auto (`detail`: id del arma). */
  | 'vehicle_shot'
  /** Choque fuerte entre dos vehículos (`detail`: `car_vs_moto` | `car_vs_car` | `moto_vs_moto`). */
  | 'vehicle_crash'
  /** Un vehículo empezó a arder con humo rojo y fuego en el motor. */
  | 'vehicle_burning'
  /** Un vehículo explotó con onda expansiva y hongo de fuego. */
  | 'vehicle_exploded'
  /** El gatito tomó una cajita (`detail`: id del arma). */
  | 'pickup_taken'
  /** Cambió el nivel de búsqueda (`detail`: nivel nuevo, 0–5) (H7). */
  | 'wanted_changed'
  /** La policía atrapó al gatito (H7). */
  | 'player_caught'
  /** Una patrulla frenó y bajó un perrito policía (`actor`: patrulla, `target`: policía) (H7). */
  | 'police_deployed'
  /** Una molotov se rompió y dejó un charco en llamas. */
  | 'fire_started'
  /** Alguien se prendió fuego. */
  | 'npc_ignited'
  /** El gatito dio un tajo con la katana (`dirX`, `dirZ`: hacia dónde). */
  | 'katana_slash'
  /** El gatito lanzó su arma al estilo Hotline Miami (`detail`: id del arma). */
  | 'weapon_thrown'
  /** El gatito realizó una ejecución en el suelo sobre un NPC derribado (`detail`: método/máscara). */
  | 'npc_executed'
  /** Un disparo generó una onda acústica que alerta a amenazas cercanas (`detail`: radio en m). */
  | 'sound_alert';

export interface Incident {
  type: IncidentType;
  /** Lugar del incidente (m). */
  x: number;
  z: number;
  /** Segundos de juego en que ocurrió. */
  time: number;
  /** Quién lo provocó (p. ej. `player`, id de vehículo). */
  actor?: string;
  /** A quién afectó (id de NPC o de vehículo). */
  target?: string;
  /** Matiz del incidente (p. ej. la onomatopeya del golpe). */
  detail?: string;
  /** Dirección asociada (normalizada), p. ej. del empujón al gatito. */
  dirX?: number;
  dirZ?: number;
}

export type IncidentListener = (incident: Incident) => void;

/** Cantidad de incidentes recientes que se guardan para depuración. */
const HISTORY = 32;

export class IncidentBus {
  private readonly listeners = new Map<IncidentType | '*', Set<IncidentListener>>();
  private readonly history: Incident[] = [];
  private readonly counts = new Map<IncidentType, number>();

  /** Suscribe a un tipo (o a todos con `*`); devuelve la función para desuscribir. */
  on(type: IncidentType | '*', listener: IncidentListener): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
    return () => set.delete(listener);
  }

  emit(incident: Incident): void {
    this.history.push(incident);
    if (this.history.length > HISTORY) this.history.shift();
    this.counts.set(incident.type, (this.counts.get(incident.type) ?? 0) + 1);
    // Copia: un listener puede desuscribirse (o suscribir a otro) mientras se notifica.
    for (const l of [...(this.listeners.get(incident.type) ?? [])]) l(incident);
    for (const l of [...(this.listeners.get('*') ?? [])]) l(incident);
  }

  /** Incidentes recientes, del más viejo al más nuevo. */
  recent(): readonly Incident[] {
    return this.history;
  }

  /** Total emitido por tipo desde el inicio. */
  count(type: IncidentType): number {
    return this.counts.get(type) ?? 0;
  }
}
