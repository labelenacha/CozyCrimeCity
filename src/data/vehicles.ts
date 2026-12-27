/** Tipos de vehículos (autos + patrulla + 3 motos). */
export type VehicleKind =
  | 'compact'
  | 'car_van'
  | 'car_pickup'
  | 'car_convertible'
  | 'police'
  | 'scooter'
  | 'moto_sport'
  | 'moto_cruiser'
  // Base militar
  | 'moto_military'
  | 'quad'
  | 'tank'
  | 'plane';

/** Los 4 autos civiles que circulan en el tráfico. */
export const CAR_KINDS = ['compact', 'car_van', 'car_pickup', 'car_convertible'] as const;
export type CarKind = (typeof CAR_KINDS)[number];

/** Los 3 diseños de moto del tráfico civil (la militar solo está en la base). */
export const MOTORCYCLE_KINDS = ['scooter', 'moto_sport', 'moto_cruiser'] as const;
export type MotorcycleKind = (typeof MOTORCYCLE_KINDS)[number];

/** Indica si el tipo de vehículo corresponde a una moto (2 ruedas, liviana). */
export function isMotorcycleKind(kind: VehicleKind): boolean {
  return kind === 'moto_military' || (MOTORCYCLE_KINDS as readonly string[]).includes(kind);
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** Especificación física y visual de un tipo de vehículo (100 % data-driven). */
export interface VehicleSpec {
  readonly kind: VehicleKind;
  readonly name: string;
  /** Medidas del chasis en metros (X ancho, Y alto, Z largo). */
  readonly width: number;
  readonly height: number;
  readonly length: number;
  /** Altura libre bajo el chasis en reposo. */
  readonly groundClearance: number;
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  /** Posición X de las ruedas (media trocha) y Z (delantera / trasera). */
  readonly trackHalfWidth: number;
  readonly frontAxleZ: number;
  readonly rearAxleZ: number;
  /** Física arcade sobre Rapier. */
  readonly mass: number;
  readonly maxSpeed: number;
  readonly maxReverseSpeed: number;
  readonly engineForce: number;
  readonly brakeForce: number;
  readonly maxSteerRad: number;
  /**
   * Rigidez lateral de las llantas (agarre normal y derrape leve). Es el multiplicador del impulso
   * lateral de Rapier (`setWheelSideFrictionStiffness`): 1 anula el deslizamiento lateral en un paso.
   * No debe pasar de 1: con más, el impulso sobrecorrige y el chasis queda vibrando de lado
   * (±0,7 m/s cada paso), lo que `currentVehicleSpeed()` lee como marcha atrás y el acelerador frena.
   */
  readonly grip: number;
  readonly driftGrip: number;
  readonly restitution: number;
  readonly suspensionRestLength: number;
  readonly suspensionStiffness: number;
  readonly suspensionCompression: number;
  readonly suspensionRelaxation: number;
  /** Asientos y puntos de interacción en coordenadas locales (+Z = frente). */
  readonly seats: number;
  /** Si tiene techo cerrado: el conductor (jugador o NPC) se oculta dentro de la cabina. */
  readonly hasRoof: boolean;
  readonly seatOffset: Vec3Like;
  readonly exitOffset: Vec3Like;
  /** Paleta pastel posible para las instancias del vehículo. */
  readonly colors: readonly string[];
  /** Ruta relativa en `public/` del modelo `.glb` (si existe; si no, usa greybox). */
  readonly model?: string;
  /** Vida máxima propia; si falta, la de su categoría (`maxHpForVehicle`). */
  readonly maxHp?: number;
  /** Cañón al frente: distancia de la boca al centro (m), tiempo entre tiros (s) y retroceso (m/s). */
  readonly cannon?: { readonly muzzle: number; readonly cooldown: number; readonly kick: number };
  /** Vuela: la maneja `src/systems/flying.ts` en vez del controlador de ruedas. */
  readonly flies?: boolean;
}

/** Vuelo de la avioneta (m, m/s, rad/s). */
export const FLIGHT = {
  /** Altura de crucero: por encima de la torre de control (8 m). */
  cruise: 10,
  maxSpeed: 12,
  glideSpeed: 5.5,
  taxiSpeed: 2.5,
  takeoffSpeed: 7,
  accel: 4,
  brake: 6,
  climbRate: 2.4,
  descendRate: 2.2,
  /** Subida rápida si hay un edificio al frente. */
  escapeRate: 8,
  turnRate: 1.8,
  /** Aire libre que deja sobre lo que tiene al frente. */
  clearance: 1,
  /** Altura mínima mientras busca dónde aterrizar. */
  holdHeight: 2.6,
  /** Metros libres que pide después de tocar el suelo. */
  landingRoll: 6,
  /** Muestreo del suelo al frente: cada cuánto y a cuánto de cada lado. */
  probeStep: 2,
  probeSide: 1.9,
  /** Segundos que recuerda un obstáculo; debe cubrir `probeStep / glideSpeed`. */
  obstacleMemory: 0.5,
  /** Lo más alto que tolera al aterrizar (cordones y arena). */
  maxLandingBump: 0.4,
  edgeMargin: 9,
} as const;

export const VEHICLES: Record<VehicleKind, VehicleSpec> = {
  compact: {
    kind: 'compact',
    name: 'Auto compacto',
    width: 1.55,
    height: 0.72,
    length: 2.85,
    groundClearance: 0.24,
    wheelRadius: 0.28,
    wheelWidth: 0.2,
    trackHalfWidth: 0.74,
    frontAxleZ: 0.88,
    rearAxleZ: -0.88,
    mass: 650,
    maxSpeed: 16.5,
    maxReverseSpeed: 6.0,
    engineForce: 9200,
    brakeForce: 95,
    maxSteerRad: 0.6,
    grip: 1.0,
    driftGrip: 0.35,
    restitution: 0.2,
    suspensionRestLength: 0.26,
    suspensionStiffness: 42,
    suspensionCompression: 4.2,
    suspensionRelaxation: 4.8,
    seats: 2,
    hasRoof: true,
    seatOffset: { x: 0, y: 0.30, z: -0.05 },
    exitOffset: { x: 1.45, y: 0.15, z: 0 },
    colors: ['#f2a699', '#9fd4bd', '#a9d6e5', '#f7d58b', '#cbb7e8'],
    model: 'models/vehicles/car_compact.glb',
  },
  car_van: {
    kind: 'car_van',
    name: 'Camioneta Cozy',
    width: 1.62,
    height: 0.92,
    length: 3.15,
    groundClearance: 0.24,
    wheelRadius: 0.29,
    wheelWidth: 0.22,
    trackHalfWidth: 0.76,
    frontAxleZ: 0.96,
    rearAxleZ: -0.96,
    mass: 850,
    maxSpeed: 14.5,
    maxReverseSpeed: 5.2,
    engineForce: 10500,
    brakeForce: 105,
    maxSteerRad: 0.56,
    grip: 1.0,
    driftGrip: 0.39,
    restitution: 0.2,
    suspensionRestLength: 0.26,
    suspensionStiffness: 46,
    suspensionCompression: 4.5,
    suspensionRelaxation: 5.0,
    seats: 4,
    hasRoof: true,
    seatOffset: { x: 0, y: 0.42, z: 0.55 },
    exitOffset: { x: 1.5, y: 0.15, z: 0 },
    colors: ['#9fd4bd', '#f7d58b', '#a9d6e5', '#f2a699'],
    model: 'models/vehicles/car_van.glb',
  },
  car_pickup: {
    kind: 'car_pickup',
    name: 'Camioneta Pickup',
    width: 1.6,
    height: 0.8,
    length: 3.1,
    groundClearance: 0.26,
    wheelRadius: 0.3,
    wheelWidth: 0.22,
    trackHalfWidth: 0.76,
    frontAxleZ: 0.94,
    rearAxleZ: -0.92,
    mass: 800,
    maxSpeed: 15.8,
    maxReverseSpeed: 5.6,
    engineForce: 10800,
    brakeForce: 100,
    maxSteerRad: 0.58,
    grip: 1.0,
    driftGrip: 0.34,
    restitution: 0.2,
    suspensionRestLength: 0.28,
    suspensionStiffness: 44,
    suspensionCompression: 4.4,
    suspensionRelaxation: 4.9,
    seats: 2,
    hasRoof: true,
    seatOffset: { x: 0, y: 0.36, z: 0.15 },
    exitOffset: { x: 1.5, y: 0.15, z: 0 },
    colors: ['#e8a088', '#a7cfa8', '#9bc7d8', '#f5d896'],
    model: 'models/vehicles/car_pickup.glb',
  },
  car_convertible: {
    kind: 'car_convertible',
    name: 'Descapotable',
    width: 1.56,
    height: 0.62,
    length: 2.9,
    groundClearance: 0.22,
    wheelRadius: 0.27,
    wheelWidth: 0.21,
    trackHalfWidth: 0.74,
    frontAxleZ: 0.88,
    rearAxleZ: -0.88,
    mass: 600,
    maxSpeed: 19.5,
    maxReverseSpeed: 6.8,
    engineForce: 10200,
    brakeForce: 105,
    maxSteerRad: 0.64,
    grip: 1.0,
    driftGrip: 0.27,
    restitution: 0.2,
    suspensionRestLength: 0.24,
    suspensionStiffness: 44,
    suspensionCompression: 4.3,
    suspensionRelaxation: 4.8,
    seats: 2,
    hasRoof: false,
    seatOffset: { x: -0.28, y: 0.44, z: -0.15 },
    exitOffset: { x: 1.45, y: 0.15, z: 0 },
    colors: ['#f4a8be', '#f29482', '#cbb7e8', '#ffe08a'],
    model: 'models/vehicles/car_convertible.glb',
  },
  police: {
    kind: 'police',
    name: 'Patrulla',
    width: 1.58,
    height: 0.76,
    length: 3.0,
    groundClearance: 0.24,
    wheelRadius: 0.28,
    wheelWidth: 0.21,
    trackHalfWidth: 0.75,
    frontAxleZ: 0.9,
    rearAxleZ: -0.9,
    mass: 720,
    maxSpeed: 19.0,
    maxReverseSpeed: 6.5,
    engineForce: 11200,
    brakeForce: 110,
    maxSteerRad: 0.62,
    grip: 1.0,
    driftGrip: 0.3,
    restitution: 0.2,
    suspensionRestLength: 0.26,
    suspensionStiffness: 45,
    suspensionCompression: 4.4,
    suspensionRelaxation: 4.9,
    seats: 2,
    hasRoof: true,
    seatOffset: { x: 0, y: 0.32, z: -0.05 },
    exitOffset: { x: 1.48, y: 0.15, z: 0 },
    colors: ['#fff6ea'],
    model: 'models/vehicles/car_police.glb',
  },
  scooter: {
    kind: 'scooter',
    name: 'Scooter Cozy',
    width: 0.76,
    height: 0.52,
    length: 1.65,
    groundClearance: 0.18,
    wheelRadius: 0.22,
    wheelWidth: 0.15,
    // Trocha física estabilizada para que el raycast de Rapier no vuelque la moto.
    trackHalfWidth: 0.38,
    frontAxleZ: 0.54,
    rearAxleZ: -0.52,
    mass: 160,
    maxSpeed: 14.0,
    maxReverseSpeed: 4.5,
    engineForce: 3200,
    brakeForce: 45,
    maxSteerRad: 0.68,
    grip: 1.0,
    driftGrip: 0.36,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 38,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.5,
    seats: 1,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.44, z: -0.20 },
    exitOffset: { x: 1.05, y: 0.15, z: 0 },
    colors: ['#ffe08a', '#f4b0c7', '#9bd3c8', '#b8d8f0'],
    model: 'models/vehicles/scooter.glb',
  },
  moto_sport: {
    kind: 'moto_sport',
    name: 'Moto Deportiva',
    width: 0.78,
    height: 0.54,
    length: 1.78,
    groundClearance: 0.18,
    wheelRadius: 0.25,
    wheelWidth: 0.17,
    trackHalfWidth: 0.39,
    frontAxleZ: 0.58,
    rearAxleZ: -0.58,
    mass: 175,
    maxSpeed: 19.5,
    maxReverseSpeed: 5.0,
    engineForce: 4400,
    brakeForce: 56,
    maxSteerRad: 0.64,
    grip: 1.0,
    driftGrip: 0.35,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 42,
    suspensionCompression: 4.2,
    suspensionRelaxation: 4.8,
    seats: 1,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.42, z: -0.20 },
    exitOffset: { x: 1.08, y: 0.15, z: 0 },
    colors: ['#f29482', '#8fd6b8', '#c6b0e8', '#8ecae6'],
    model: 'models/vehicles/moto_sport.glb',
  },
  moto_cruiser: {
    kind: 'moto_cruiser',
    name: 'Moto Chopper',
    width: 0.86,
    height: 0.52,
    length: 1.94,
    groundClearance: 0.17,
    wheelRadius: 0.25,
    wheelWidth: 0.18,
    trackHalfWidth: 0.42,
    frontAxleZ: 0.66,
    rearAxleZ: -0.60,
    mass: 210,
    maxSpeed: 16.5,
    maxReverseSpeed: 4.5,
    engineForce: 3900,
    brakeForce: 52,
    maxSteerRad: 0.6,
    grip: 1.0,
    driftGrip: 0.29,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 40,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.6,
    seats: 1,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.38, z: -0.22 },
    exitOffset: { x: 1.15, y: 0.15, z: 0 },
    colors: ['#9bc7d8', '#e5987e', '#a7cfa8', '#f5dca0'],
    model: 'models/vehicles/moto_cruiser.glb',
  },
  moto_military: {
    kind: 'moto_military',
    name: 'Moto Militar',
    width: 0.86,
    height: 0.52,
    length: 1.94,
    groundClearance: 0.17,
    wheelRadius: 0.25,
    wheelWidth: 0.18,
    trackHalfWidth: 0.42,
    frontAxleZ: 0.66,
    rearAxleZ: -0.60,
    mass: 230,
    maxSpeed: 17.5,
    maxReverseSpeed: 4.5,
    engineForce: 4600,
    brakeForce: 52,
    maxSteerRad: 0.6,
    grip: 1.0,
    driftGrip: 0.29,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 40,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.6,
    seats: 1,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.38, z: -0.22 },
    exitOffset: { x: 1.15, y: 0.15, z: 0 },
    colors: ['#9aa878', '#c9b68a'],
    model: 'models/vehicles/moto_military.glb',
  },
  quad: {
    kind: 'quad',
    name: 'Quad Militar',
    width: 0.96,
    height: 0.5,
    length: 1.6,
    groundClearance: 0.2,
    wheelRadius: 0.27,
    wheelWidth: 0.24,
    trackHalfWidth: 0.42,
    frontAxleZ: 0.54,
    rearAxleZ: -0.5,
    mass: 260,
    maxSpeed: 15.5,
    maxReverseSpeed: 5.0,
    engineForce: 5200,
    brakeForce: 60,
    maxSteerRad: 0.62,
    grip: 1.0,
    driftGrip: 0.36,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 40,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.6,
    seats: 1,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.46, z: -0.20 },
    exitOffset: { x: 1.15, y: 0.15, z: 0 },
    colors: ['#9aa878', '#c9b68a'],
    model: 'models/vehicles/quad.glb',
  },
  tank: {
    kind: 'tank',
    name: 'Tanque Cozy',
    width: 2.05,
    height: 0.8,
    length: 3.2,
    groundClearance: 0.3,
    wheelRadius: 0.3,
    wheelWidth: 0.42,
    trackHalfWidth: 0.8,
    frontAxleZ: 1.1,
    rearAxleZ: -1.1,
    mass: 3600,
    maxSpeed: 7.5,
    maxReverseSpeed: 4.0,
    engineForce: 26000,
    brakeForce: 420,
    maxSteerRad: 0.7,
    grip: 1.0,
    driftGrip: 0.6,
    restitution: 0.05,
    suspensionRestLength: 0.2,
    suspensionStiffness: 60,
    suspensionCompression: 5.0,
    suspensionRelaxation: 5.6,
    seats: 1,
    hasRoof: true,
    seatOffset: { x: 0, y: 0.3, z: 0 },
    exitOffset: { x: 1.75, y: 0.15, z: 0 },
    colors: ['#9aa878', '#c9b68a'],
    model: 'models/vehicles/tank.glb',
    maxHp: 1600,
    cannon: { muzzle: 2.5, cooldown: 1.6, kick: 1.2 },
  },
  plane: {
    kind: 'plane',
    name: 'Avioneta Cozy',
    width: 1.3,
    height: 0.66,
    length: 3.6,
    groundClearance: 0.4,
    wheelRadius: 0.24,
    wheelWidth: 0.17,
    trackHalfWidth: 0.66,
    frontAxleZ: 0.56,
    rearAxleZ: -1.2,
    mass: 420,
    maxSpeed: 12,
    maxReverseSpeed: 3.0,
    engineForce: 3000,
    brakeForce: 60,
    maxSteerRad: 0.4,
    grip: 1.0,
    driftGrip: 0.6,
    restitution: 0.05,
    suspensionRestLength: 0.24,
    suspensionStiffness: 42,
    suspensionCompression: 4.2,
    suspensionRelaxation: 4.8,
    seats: 2,
    hasRoof: false,
    seatOffset: { x: 0, y: 0.6, z: 0 },
    exitOffset: { x: 1.4, y: 0.15, z: -0.9 },
    colors: ['#f7d58b', '#9bc7d8', '#f2a699'],
    model: 'models/vehicles/plane.glb',
    flies: true,
  },
};

export interface VehicleSpawnDef {
  readonly id: string;
  readonly kind: VehicleKind;
  /** Coordenadas del mundo (sobre la calzada, y = 0). */
  readonly x: number;
  readonly z: number;
  /** Orientación inicial en radianes (0 = mira hacia +Z, +PI/2 = mira hacia +X). */
  readonly yaw: number;
  readonly color: string;
  /** Si tiene conductor animalito adentro (listo para robar). */
  readonly hasDriver: boolean;
  /** Patrulla de la policía (H7): colores de policía y barrita de luces. */
  readonly police?: boolean;
}

/**
 * Vehículos estacionados y ocupados en `barrio-1` (celdas de 6 m, calles en col 1/6 y fila 1/4/7).
 * El spawn del gatito está en (-9, -3); los primeros autos quedan a pocos metros en las calles vecinas.
 * Estacionan sobre el carril, así que (H4) van a mitad de cuadra: dejan lugar para un auto entero a
 * la salida de cada cruce y no se enfrentan con otro estacionado en el carril contrario, para que el
 * tráfico los pueda adelantar.
 */
export const BARRIO_1_VEHICLES: readonly VehicleSpawnDef[] = [
  // Auto compacto vacío en la calle sur de la plaza (fila 4, z = +4.1), mirando al este (+X).
  {
    id: 'compact-plaza-s',
    kind: 'compact',
    x: -6,
    z: 4.1,
    yaw: Math.PI / 2,
    color: '#f2a699',
    hasDriver: false,
  },
  // Auto compacto ocupado en la misma avenida (fila 4, z = +1.9), mirando al oeste (-X). Lejos del
  // de arriba para que el tráfico pueda adelantar a cada uno por el otro carril.
  {
    id: 'compact-plaza-occ',
    kind: 'compact',
    x: 6,
    z: 1.9,
    yaw: -Math.PI / 2,
    color: '#9fd4bd',
    hasDriver: true,
  },
  // Scooter Cozy vacía en la calle oeste de la plaza (col 1, x = -13.9), mirando al norte (-Z).
  {
    id: 'scooter-plaza-w',
    kind: 'scooter',
    x: -13.9,
    z: -6,
    yaw: Math.PI,
    color: '#ffe08a',
    hasDriver: false,
  },
  // Moto Deportiva (Cafe Racer) vacía en la avenida norte (fila 1, z = -13.9), mirando al este (+X).
  {
    id: 'moto-sport-north',
    kind: 'moto_sport',
    x: -3,
    z: -13.9,
    yaw: Math.PI / 2,
    color: '#f29482',
    hasDriver: false,
  },
  // Moto Chopper (Cruiser) vacía en la avenida este (col 6, x = +16.1), mirando al sur (+Z).
  {
    id: 'moto-cruiser-east',
    kind: 'moto_cruiser',
    x: 16.1,
    z: -6,
    yaw: 0,
    color: '#9bc7d8',
    hasDriver: false,
  },
];
