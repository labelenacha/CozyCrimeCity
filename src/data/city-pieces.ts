/**
 * Catálogo de piezas de la ciudad: medidas, geometría local, modelo `.glb` y sombras (solo datos,
 * sin Three.js).
 */
import type { PieceId } from '../world/city/types';

/** Perfil de calle: vereda | carril | carril | vereda (suman 6 m). */
export const SIDEWALK = 0.8;
export const LANE = 2.2;
/** Altura de veredas y lotes sobre la calzada. */
export const CURB = 0.15;
/** Lado de la huella cuadrada de una casa, en metros. */
export const HOUSE_FOOTPRINT = 4;
/** Tejado a dos aguas de `house_small` (mismas medidas que `art/blender/city/build_pieces.py`). */
export const HOUSE_ROOF = {
  /** Altura de las paredes hasta el alero (m). */
  eave: 1.4,
  /** Altura de la cumbrera bajo la tabla del techo (m). */
  peak: 2.8,
  /** Saliente del alero a lo largo de la pendiente (m). */
  overhang: 0.35,
  /** Grosor visual de cada faldón del tejado (m). */
  thickness: 0.16,
  /** Profundidad total del tejado a lo largo de Z (m). */
  depth: 4.5,
} as const;
/** Cantidad de variantes de color de la casa. */
export const HOUSE_VARIANTS = 3;

/**
 * Juegos del lote `J`, en el marco local del lote: celda de 6×6 m, origen en el centro de la
 * celda, +Z local = frente. Las alturas son sobre el piso del lote (y = CURB en el mundo).
 */
export interface LotStairs {
  /** Centro del borde inferior (primer peldaño). */
  x: number;
  z: number;
  width: number;
  steps: number;
  stepHeight: number;
  stepDepth: number;
  /** Hacia dónde sube; por ahora solo -z local. */
  ascend: '-z';
}

export interface LotRamp {
  /** Centro de la planta de la rampa. */
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  ascend: '-z';
}

/** Plataforma (caja) con la base en el piso del lote. */
export interface LotTerrace {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

export interface LotCrate {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

/** Escalera: 4 peldaños de 0,3 × 0,6 m hasta la terraza de 1,2 m. */
export const PLAYGROUND_STAIRS: LotStairs = {
  x: -1.5,
  z: 2.8,
  width: 1.2,
  steps: 4,
  stepHeight: 0.3,
  stepDepth: 0.6,
  ascend: '-z',
};

/** Terraza a la que llega la escalera (de z = 0,4 hasta z = -2,9). */
export const PLAYGROUND_STAIRS_TERRACE: LotTerrace = {
  x: -1.5,
  z: -1.25,
  width: 2.4,
  depth: 3.3,
  height: 1.2,
};

/** Rampa de 2,4 m de largo que sube 1,5 m (pendiente ≈ 32°). */
export const PLAYGROUND_RAMP: LotRamp = {
  x: 1.2,
  z: 1.7,
  width: 1.8,
  length: 2.4,
  height: 1.5,
  ascend: '-z',
};

/** Terraza de la rampa (de z = 0,5 hasta z = -2,9). */
export const PLAYGROUND_RAMP_TERRACE: LotTerrace = {
  x: 1.2,
  z: -1.2,
  width: 1.8,
  depth: 3.4,
  height: 1.5,
};

/** Tres cajas de alturas crecientes, pegadas al borde este del lote. */
export const PLAYGROUND_CRATES: readonly LotCrate[] = [
  { x: 2.5, z: 2.4, width: 0.8, depth: 0.8, height: 0.6 },
  { x: 2.5, z: 1.4, width: 0.8, depth: 0.8, height: 1.1 },
  { x: 2.5, z: 0.4, width: 0.8, depth: 0.8, height: 1.6 },
];

/** Caja de colisión local de una pieza: centro y mitades, en el marco local de la pieza (y = 0 en su base). */
export interface LocalBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/**
 * Colisiones locales de las piezas simples. Las de `playground` (terrazas, cajas, rampa y
 * escalera) y `house_small` (paredes, frontones y faldones inclinados del tejado) se derivan
 * de sus datos en `world/city/colliders.ts`. Calles, `lot_ground` y `plaza_floor` no tienen:
 * su suelo sale de las losas.
 */
export const PIECE_BOXES: Partial<Record<PieceId, readonly LocalBox[]>> = {
  house_small: [{ x: 0, y: HOUSE_ROOF.eave / 2, z: 0, hx: HOUSE_FOOTPRINT / 2, hy: HOUSE_ROOF.eave / 2, hz: HOUSE_FOOTPRINT / 2 }],
  police_station: [{ x: 0, y: 2.35, z: 0, hx: 2.25, hy: 2.35, hz: 2.25 }],
  tree_autumn: [{ x: 0, y: 1, z: 0, hx: 0.2, hy: 1, hz: 0.2 }],
  street_lamp: [{ x: 0, y: 1.5, z: 0, hx: 0.1, hy: 1.5, hz: 0.1 }],
  bench: [{ x: 0, y: 0.225, z: 0, hx: 0.8, hy: 0.225, hz: 0.25 }],
  // Granja
  farm_barn: [{ x: 0, y: 2.0, z: 0, hx: 2.3, hy: 2.0, hz: 2.1 }],
  farm_cottage: [{ x: 0, y: 1.2, z: 0, hx: 1.6, hy: 1.2, hz: 1.6 }],
  farm_windmill: [{ x: 0, y: 3.0, z: 0, hx: 1.35, hy: 3.0, hz: 1.35 }],
  farm_fence: [{ x: 0, y: 0.45, z: 0, hx: 1.425, hy: 0.45, hz: 0.12 }],
  // Industrial
  ind_factory: [{ x: 0, y: 2.1, z: 0, hx: 2.4, hy: 2.1, hz: 2.3 }],
  ind_silo: [
    { x: -1.1, y: 2.6, z: -0.6, hx: 1.0, hy: 2.6, hz: 1.0 },
    { x: 1.1, y: 2.6, z: -0.6, hx: 1.0, hy: 2.6, hz: 1.0 },
    { x: 0, y: 0.85, z: 1.4, hx: 1.8, hy: 0.85, hz: 0.75 },
  ],
  ind_yard: [{ x: 0, y: 1.05, z: 0, hx: 2.1, hy: 1.05, hz: 1.25 }],
  // Ciudad
  city_tower_a: [{ x: 0, y: 5.2, z: 0, hx: 2.2, hy: 5.2, hz: 2.2 }],
  city_tower_b: [{ x: 0, y: 6.7, z: 0, hx: 2.3, hy: 6.7, hz: 2.3 }],
  // Playa (`beach_water` usa el fondo marino inclinado + límite de `seaColliders` en `colliders.ts`)
  beach_umbrella: [{ x: 0, y: 1.1, z: 0, hx: 0.12, hy: 1.1, hz: 0.12 }],
  beach_volleyball_net: [
    { x: 0, y: 0.85, z: -1.65, hx: 0.09, hy: 0.85, hz: 0.09 },
    { x: 0, y: 0.85, z: 1.65, hx: 0.09, hy: 0.85, hz: 0.09 },
  ],
  palm_tree: [{ x: 0, y: 1.8, z: 0, hx: 0.22, hy: 1.8, hz: 0.22 }],
  // Base militar. El hangar (frente abierto en +Z) deja entrar vehículos: dos muros, fondo y techo.
  mil_hangar: [
    { x: -4.6, y: 1.5, z: 0, hx: 0.2, hy: 1.5, hz: 4.6 },
    { x: 4.6, y: 1.5, z: 0, hx: 0.2, hy: 1.5, hz: 4.6 },
    { x: 0, y: 2.2, z: -4.5, hx: 4.6, hy: 2.2, hz: 0.15 },
    { x: 0, y: 3.9, z: 0, hx: 4.6, hy: 0.5, hz: 4.6 },
  ],
  mil_tower: [
    { x: 0, y: 2.6, z: 0, hx: 1.2, hy: 2.6, hz: 1.2 },
    { x: 0, y: 6.3, z: 0, hx: 1.95, hy: 1.1, hz: 1.95 },
  ],
  mil_fence: [{ x: 0, y: 0.8, z: 0, hx: 3, hy: 0.8, hz: 0.08 }],
};

/** Datos de una pieza: modelo, colisiones locales, sombras y variantes de color por instancia. */
export interface PieceDef {
  /**
   * Ruta del `.glb` relativa a la base del sitio. Sin `model` la pieza es greybox a propósito
   * (`ModelLibrary` no pide nada ni avisa).
   */
  model?: string;
  /** Cajas de colisión locales (las del playground se derivan de sus datos en `colliders.ts`). */
  colliders: readonly LocalBox[];
  castShadow: boolean;
  /** Contorno marrón estilo maqueta/personajes (`true` = edificio 0,022 m; `'prop'` = prop fino 0,012 m). */
  outline?: boolean | 'prop';
  /** Colores hex (pared) entre los que se reparte `variant`; solo las piezas con parte `*_tint`. */
  tintPalette?: readonly string[];
}

/** Pieza con modelo de Blender en `models/city/<id>.glb`. */
const def = (
  id: PieceId,
  castShadow: boolean,
  tintPalette?: readonly string[],
  outline: boolean | 'prop' = false,
): PieceDef => ({
  model: `models/city/${id}.glb`,
  ...greybox(id, castShadow, tintPalette, outline),
});

/** Pieza que se dibuja con su greybox a propósito (sin `.glb`). */
const greybox = (
  id: PieceId,
  castShadow: boolean,
  tintPalette?: readonly string[],
  outline: boolean | 'prop' = false,
): PieceDef => ({
  colliders: PIECE_BOXES[id] ?? [],
  castShadow,
  ...(outline ? { outline } : {}),
  ...(tintPalette ? { tintPalette } : {}),
});

/** Paredes pastel de la casa, una por variante (`HOUSE_VARIANTS`). */
export const HOUSE_WALL_COLORS: readonly string[] = ['#f7d6c9', '#cfe8ef', '#f6e7a8'];
export const CROP_COLORS: readonly string[] = ['#e8c668', '#8fc47a'];
export const COTTAGE_COLORS: readonly string[] = ['#f5e3c3', '#f2d3c4', '#dcead0'];
export const INDUSTRIAL_COLORS: readonly string[] = ['#d6cdc2', '#c1cfd6', '#dfd0b8'];
export const TOWER_COLORS: readonly string[] = ['#d8e2ec', '#f2dcd4', '#e3dcf0', '#d6eadf'];
export const BEACH_COLORS: readonly string[] = ['#f28c7d', '#7cc9b8', '#f7d56e', '#8ecae6'];

export const CITY_PIECES: Record<PieceId, PieceDef> = {
  road_straight: def('road_straight', false),
  road_corner: def('road_corner', false),
  road_tee: def('road_tee', false),
  road_cross: def('road_cross', false),
  road_end: def('road_end', false),
  lot_ground: greybox('lot_ground', false),
  plaza_floor: greybox('plaza_floor', false),
  house_small: def('house_small', true, HOUSE_WALL_COLORS, true),
  police_station: def('police_station', true, undefined, true),
  tree_autumn: def('tree_autumn', true),
  street_lamp: def('street_lamp', true),
  bench: def('bench', true),
  playground: greybox('playground', true),
  // Granja
  farm_barn: def('farm_barn', true, undefined, true),
  farm_crop: greybox('farm_crop', false, CROP_COLORS),
  farm_cottage: def('farm_cottage', true, COTTAGE_COLORS, true),
  farm_windmill: def('farm_windmill', true, undefined, true),
  farm_pasture: def('farm_pasture', true),
  farm_fence: def('farm_fence', true),
  // Industrial
  ind_ground: greybox('ind_ground', false),
  ind_factory: def('ind_factory', true, INDUSTRIAL_COLORS, true),
  ind_silo: def('ind_silo', true, undefined, true),
  ind_yard: def('ind_yard', true, BEACH_COLORS, true),
  // Ciudad
  city_tower_a: def('city_tower_a', true, TOWER_COLORS, true),
  city_tower_b: def('city_tower_b', true, TOWER_COLORS, true),
  // Playa
  beach_sand: greybox('beach_sand', false),
  beach_water: greybox('beach_water', false),
  beach_umbrella: def('beach_umbrella', true, BEACH_COLORS),
  beach_towel: def('beach_towel', false, BEACH_COLORS),
  beach_volleyball_net: def('beach_volleyball_net', true),
  palm_tree: def('palm_tree', true),
  // Base militar
  mil_ground: greybox('mil_ground', false),
  mil_runway: greybox('mil_runway', false),
  mil_runway_end: greybox('mil_runway_end', false),
  mil_hangar: def('mil_hangar', true, undefined, true),
  mil_tower: def('mil_tower', true, undefined, true),
  mil_fence: def('mil_fence', true),
};
