/** Tipos de vehículos iniciales (H3). */
export type VehicleKind = 'compact' | 'scooter';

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
  readonly seatOffset: Vec3Like;
  readonly exitOffset: Vec3Like;
  /** Paleta pastel posible para las instancias del vehículo. */
  readonly colors: readonly string[];
}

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
    maxSpeed: 14.0,
    maxReverseSpeed: 5.5,
    engineForce: 5800,
    brakeForce: 75,
    maxSteerRad: 0.58,
    grip: 1.0,
    driftGrip: 0.35,
    restitution: 0.35,
    suspensionRestLength: 0.26,
    suspensionStiffness: 42,
    suspensionCompression: 4.2,
    suspensionRelaxation: 4.8,
    seats: 2,
    seatOffset: { x: 0, y: 0.56, z: -0.05 },
    exitOffset: { x: 1.45, y: 0.15, z: 0 },
    colors: ['#f2a699', '#9fd4bd', '#a9d6e5', '#f7d58b', '#cbb7e8'],
  },
  scooter: {
    kind: 'scooter',
    name: 'Scooter',
    width: 0.76,
    height: 0.52,
    length: 1.65,
    groundClearance: 0.18,
    wheelRadius: 0.22,
    wheelWidth: 0.14,
    // Trocha física estabilizada para que el raycast de Rapier no vuelque la scooter.
    trackHalfWidth: 0.38,
    frontAxleZ: 0.54,
    rearAxleZ: -0.52,
    mass: 160,
    maxSpeed: 12.0,
    maxReverseSpeed: 4.0,
    engineForce: 2100,
    brakeForce: 34,
    maxSteerRad: 0.68,
    grip: 1.0,
    driftGrip: 0.36,
    restitution: 0.3,
    suspensionRestLength: 0.2,
    suspensionStiffness: 38,
    suspensionCompression: 4.0,
    suspensionRelaxation: 4.5,
    seats: 1,
    seatOffset: { x: 0, y: 0.48, z: -0.18 },
    exitOffset: { x: 1.05, y: 0.15, z: 0 },
    colors: ['#ffe08a', '#f4b0c7', '#9bd3c8', '#b8d8f0'],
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
  /** Color pastel del animalito conductor si `hasDriver` es true. */
  readonly driverColor?: string;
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
    driverColor: '#c9a6e8',
  },
  // Scooter vacío en la calle oeste de la plaza (col 1, x = -13.9), mirando al norte (-Z).
  {
    id: 'scooter-plaza-w',
    kind: 'scooter',
    x: -13.9,
    z: -6,
    yaw: Math.PI,
    color: '#ffe08a',
    hasDriver: false,
  },
  // Scooter ocupado en la avenida norte (fila 1, z = -13.9), mirando al este (+X).
  {
    id: 'scooter-north-occ',
    kind: 'scooter',
    x: -3,
    z: -13.9,
    yaw: Math.PI / 2,
    color: '#f4b0c7',
    hasDriver: true,
    driverColor: '#a6d4f2',
  },
  // Auto compacto estacionado en la avenida este (col 6, x = +16.1), mirando al sur (+Z).
  {
    id: 'compact-east',
    kind: 'compact',
    x: 16.1,
    z: -6,
    yaw: 0,
    color: '#a9d6e5',
    hasDriver: false,
  },
];
