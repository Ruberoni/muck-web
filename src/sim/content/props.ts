import type { PropDef } from '../constants'
import type { Biome } from '../world/biomes'
import { lift, MAX_SLOPE, ROCK_LEVEL, SAND_LEVEL, WATER_LEVEL } from '../world/terrain'
import { BERRIES_PER_BUSH, BERRY_REGROW } from '../tuning'

/** Cómo se coloca un recurso: un árbol (tronco) o una roca (icosaedro escalado). */
export type PropShape =
  | {
      kind: 'tree'
      scaleMin: number
      scaleSpan: number
      yOffset: number
      radius: number
    }
  | {
      kind: 'rock'
      sxMin: number
      sxSpan: number
      syMin: number
      sySpan: number
      szMin: number
      szSpan: number
      radius: number
    }

/** La definición de un recurso: lo que es, lo que suelta y cómo se reparte por la isla. */
export interface PropContentDef extends PropDef {
  /** Cuántos hay en la isla de siempre (se escala con el tamaño). */
  count: number
  /** Franja de altura del terreno; null para los que no la usan. */
  band: { min: number; max: number } | null
  /** Altura mínima y máxima, además de la franja. */
  minY: number
  maxY: number
  /** Cómo se comprueba la pendiente: directa o con el límite que depende de la altura. */
  slope: { check: 'raw' | 'limit'; value: number }
  shape: PropShape
  /** Sal XOR del stream de azar: cambiarla cambia la isla. */
  salt: number
  /** Probabilidad de arraigar en cada bioma. */
  biomes: Record<Biome, number>
  /** Clave del registro visual (de momento, el mismo tipo). */
  visual: string
}

const band = (min: number, max: number) => ({ min: lift(min), max: lift(max) })
const LAND_MIN = SAND_LEVEL + 0.3
const ROCK_MIN = 0.4
const ROCK_SLOPE = { check: 'limit' as const, value: MAX_SLOPE * 1.5 }
const RAW_SLOPE = { check: 'raw' as const, value: MAX_SLOPE }

/**
 * El catálogo de recursos. El orden de `PROP_ORDER` es el de generación y no se puede cambiar sin cambiar las islas:
 * los tres primeros deciden el punto de aparición y el resto se coloca después. Los ids de los props también dependen
 * de ese orden.
 */
export const PROPS = {
  tree: {
    name: 'Árbol',
    verb: 'talar',
    family: 'tree',
    tool: 'axe',
    tier: 0,
    hp: 16,
    drop: { item: 'wood', amount: 4 },
    count: 180,
    band: null,
    minY: LAND_MIN,
    maxY: ROCK_LEVEL,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.8, scaleSpan: 0.6, yOffset: -0.1, radius: 0.35 },
    salt: 0x9e3779b9,
    biomes: { beach: 0, meadow: 0.2, forest: 1, mountain: 0.25 },
    visual: 'tree',
  },
  rock: {
    name: 'Roca',
    verb: 'picar',
    family: 'rock',
    tool: 'pickaxe',
    tier: 1,
    hp: 20,
    drop: { item: 'stone', amount: 3 },
    count: 60,
    band: null,
    minY: ROCK_MIN,
    maxY: Infinity,
    slope: ROCK_SLOPE,
    shape: { kind: 'rock', sxMin: 0.8, sxSpan: 1.4, syMin: 0.5, sySpan: 0.7, szMin: 0.8, szSpan: 1.4, radius: 1 },
    salt: 0x2545f491,
    biomes: { beach: 0.5, meadow: 0.5, forest: 0.2, mountain: 1 },
    visual: 'rock',
  },
  bush: {
    name: 'Arbusto de bayas',
    verb: 'recoger',
    family: 'bush',
    tool: null,
    tier: 0,
    hp: BERRIES_PER_BUSH,
    drop: { item: 'berry', amount: 1 },
    harvest: { regrow: BERRY_REGROW, empty: 'sin bayas' },
    count: 45,
    band: null,
    minY: LAND_MIN,
    maxY: ROCK_LEVEL,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.8, scaleSpan: 0.4, yOffset: -0.05, radius: 0.75 },
    salt: 0x85ebca6b,
    biomes: { beach: 0, meadow: 1, forest: 0.25, mountain: 0.1 },
    visual: 'bush',
  },
  birch: {
    name: 'Abedul',
    verb: 'talar',
    family: 'tree',
    tool: 'axe',
    tier: 2,
    hp: 40,
    drop: { item: 'birch_wood', amount: 4 },
    count: 40,
    band: band(3, 6),
    minY: -Infinity,
    maxY: Infinity,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.9, scaleSpan: 0.4, yOffset: -0.1, radius: 0.35 },
    salt: 0xc2b2ae35,
    biomes: { beach: 0, meadow: 0.1, forest: 1, mountain: 0 },
    visual: 'birch',
  },
  iron_ore: {
    name: 'Mena de hierro',
    verb: 'picar',
    family: 'rock',
    tool: 'pickaxe',
    tier: 2,
    hp: 60,
    drop: { item: 'iron_ore', amount: 3 },
    count: 40,
    band: band(6, 8.5),
    minY: -Infinity,
    maxY: Infinity,
    slope: ROCK_SLOPE,
    shape: { kind: 'rock', sxMin: 0.8, sxSpan: 0.8, syMin: 0.6, sySpan: 0.5, szMin: 0.8, szSpan: 0.8, radius: 1 },
    salt: 0x27d4eb2f,
    biomes: { beach: 0, meadow: 0, forest: 0, mountain: 1 },
    visual: 'iron_ore',
  },
  darkpine: {
    name: 'Pino oscuro',
    verb: 'talar',
    family: 'tree',
    tool: 'axe',
    tier: 3,
    hp: 72,
    drop: { item: 'dark_wood', amount: 4 },
    count: 20,
    band: band(6, 9),
    minY: -Infinity,
    maxY: Infinity,
    slope: { check: 'limit', value: MAX_SLOPE },
    shape: { kind: 'tree', scaleMin: 1.2, scaleSpan: 0.4, yOffset: -0.1, radius: 0.35 },
    salt: 0x165667b1,
    biomes: { beach: 0, meadow: 0, forest: 0, mountain: 1 },
    visual: 'darkpine',
  },
  mithril_ore: {
    name: 'Mena de mithril',
    verb: 'picar',
    family: 'rock',
    tool: 'pickaxe',
    tier: 3,
    hp: 96,
    drop: { item: 'mithril_ore', amount: 5 },
    count: 16,
    band: band(8.5, Infinity),
    minY: -Infinity,
    maxY: Infinity,
    slope: ROCK_SLOPE,
    shape: { kind: 'rock', sxMin: 0.6, sxSpan: 0.4, syMin: 0.6, sySpan: 0.4, szMin: 0.6, szSpan: 0.4, radius: 1 },
    salt: 0xd3a2646c,
    biomes: { beach: 0, meadow: 0, forest: 0, mountain: 1 },
    visual: 'mithril_ore',
  },
  healing_herb: {
    name: 'Hierba curativa',
    verb: 'recoger',
    family: 'herb',
    tool: null,
    tier: 0,
    hp: 1,
    drop: { item: 'healing_herb', amount: 1 },
    harvest: { regrow: 90, empty: 'ya recogida' },
    count: 30,
    band: null,
    minY: LAND_MIN,
    maxY: ROCK_LEVEL,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.9, scaleSpan: 0.4, yOffset: -0.02, radius: 0.3 },
    salt: 0x7a3d91e5,
    biomes: { beach: 0, meadow: 0.15, forest: 1, mountain: 0 },
    visual: 'healing_herb',
  },
  coal_ore: {
    name: 'Mena de carbón',
    verb: 'picar',
    family: 'rock',
    tool: 'pickaxe',
    tier: 1,
    hp: 24,
    drop: { item: 'coal', amount: 2 },
    count: 30,
    band: band(3, 8),
    minY: -Infinity,
    maxY: Infinity,
    slope: ROCK_SLOPE,
    shape: { kind: 'rock', sxMin: 0.8, sxSpan: 0.6, syMin: 0.6, sySpan: 0.4, szMin: 0.8, szSpan: 0.6, radius: 1 },
    salt: 0x3c6ef372,
    biomes: { beach: 0, meadow: 0.4, forest: 0.3, mountain: 1 },
    visual: 'coal_ore',
  },
  crystal_ore: {
    name: 'Mena de cristal',
    verb: 'picar',
    family: 'rock',
    tool: 'pickaxe',
    tier: 3,
    hp: 72,
    drop: { item: 'crystal', amount: 3 },
    count: 12,
    band: band(8, Infinity),
    minY: -Infinity,
    maxY: Infinity,
    slope: ROCK_SLOPE,
    shape: { kind: 'rock', sxMin: 0.6, sxSpan: 0.4, syMin: 0.6, sySpan: 0.4, szMin: 0.6, szSpan: 0.4, radius: 1 },
    salt: 0x7f4a7c15,
    biomes: { beach: 0, meadow: 0, forest: 0, mountain: 1 },
    visual: 'crystal_ore',
  },
  deadtree: {
    name: 'Árbol muerto',
    verb: 'talar',
    family: 'tree',
    tool: 'axe',
    tier: 2,
    hp: 30,
    drop: { item: 'dry_wood', amount: 3 },
    count: 24,
    band: null,
    minY: WATER_LEVEL + 0.4,
    maxY: ROCK_LEVEL,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.9, scaleSpan: 0.4, yOffset: -0.1, radius: 0.35 },
    salt: 0x2f8a5d31,
    biomes: { beach: 1, meadow: 0.03, forest: 0, mountain: 0.6 },
    visual: 'deadtree',
  },
  mint: {
    name: 'Menta silvestre',
    verb: 'recoger',
    family: 'herb',
    tool: null,
    tier: 0,
    hp: 1,
    drop: { item: 'mint', amount: 1 },
    harvest: { regrow: 60, empty: 'ya recogida' },
    count: 30,
    band: null,
    minY: LAND_MIN,
    maxY: ROCK_LEVEL,
    slope: RAW_SLOPE,
    shape: { kind: 'tree', scaleMin: 0.9, scaleSpan: 0.4, yOffset: -0.02, radius: 0.3 },
    salt: 0x5bd1e995,
    biomes: { beach: 0, meadow: 1, forest: 0.3, mountain: 0 },
    visual: 'mint',
  },
} as const satisfies Record<string, PropContentDef>

export type PropKind = keyof typeof PROPS

/** El orden en que se colocan. Los tres primeros deciden el punto de aparición y no se pueden reordenar. */
export const PROP_ORDER: readonly PropKind[] = [
  'tree',
  'rock',
  'bush',
  'birch',
  'iron_ore',
  'darkpine',
  'mithril_ore',
  'healing_herb',
  'coal_ore',
  'crystal_ore',
  'deadtree',
  'mint',
]

/** Los que se colocan antes de fijar el punto de aparición. */
export const SPAWN_PROPS: readonly PropKind[] = ['tree', 'rock', 'bush']

export const PROP_DEFS = Object.fromEntries(
  PROP_ORDER.map((kind) => {
    const def: PropContentDef = PROPS[kind]
    const { name, verb, family, tool, tier, hp, drop, harvest } = def
    return [kind, { name, verb, family, tool, tier, hp, drop, harvest }]
  }),
) as Record<PropKind, PropDef>

export const PROP_COUNTS = Object.fromEntries(PROP_ORDER.map((kind) => [kind, PROPS[kind].count])) as Record<PropKind, number>

export const BIRCH_BAND = PROPS.birch.band!
export const IRON_ORE_BAND = PROPS.iron_ore.band!
export const DARKPINE_BAND = PROPS.darkpine.band!
export const MITHRIL_ORE_BAND = PROPS.mithril_ore.band!
export const COAL_ORE_BAND = PROPS.coal_ore.band!
export const CRYSTAL_ORE_BAND = PROPS.crystal_ore.band!
