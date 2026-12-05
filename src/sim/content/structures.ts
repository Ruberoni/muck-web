import type { ItemId } from './items'
import { LIGHTHOUSE_RADIUS, TOTEM_RADIUS } from '../landmarks'

/** Una estructura colocable o fija del mundo. */
export interface StructureDef {
  /** El objeto que se gasta al colocarla; null: no la coloca nadie. */
  item: ItemId | null
  radius: number
  /** Las que no son redondas se colocan de frente a quien las pone; las demás, cada una con su giro. */
  facesPlacer: boolean
}

/**
 * El catálogo de estructuras. El orden es el índice en el cable; añadir una al final no mueve las anteriores.
 * `StructureView` tiene un registro de modelos indexado por `StructureKind`, así que el compilador obliga a darle
 * modelo a cualquiera nueva.
 */
export const STRUCTURES = {
  campfire: { item: 'campfire', radius: 0.6, facesPlacer: false },
  workbench: { item: 'workbench', radius: 0.7, facesPlacer: true },
  furnace: { item: 'furnace', radius: 0.8, facesPlacer: true },
  anvil: { item: 'anvil', radius: 0.5, facesPlacer: true },
  lighthouse: { item: null, radius: LIGHTHOUSE_RADIUS, facesPlacer: false },
  distiller: { item: 'distiller', radius: 0.7, facesPlacer: true },
  totem: { item: null, radius: TOTEM_RADIUS, facesPlacer: false },
  plane: { item: null, radius: 3, facesPlacer: false },
  grave: { item: null, radius: 1, facesPlacer: false },
  // Al final: el orden es el índice en el cable.
  merchant: { item: null, radius: 1.8, facesPlacer: false },
} as const satisfies Record<string, StructureDef>

export type StructureKind = keyof typeof STRUCTURES

export const STRUCTURE_DEFS: Record<StructureKind, StructureDef> = STRUCTURES
export const STRUCTURE_KINDS = Object.keys(STRUCTURES) as StructureKind[]
