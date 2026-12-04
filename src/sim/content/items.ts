import type { ConsumableDef, ToolDef } from '../constants'
import type { EquipDef } from '../equipment'
import { STAMINA_MAX, SWORD_COOLDOWN } from '../tuning'

/**
 * Un objeto del inventario, con lo que sabe hacer. Las secciones son opcionales: un material solo tiene nombre y
 * duración en el suelo; un hacha añade `tool`; una poción, `consumable`; una pieza de armadura, `equip`.
 *
 * Añadir un objeto nuevo es añadir una entrada aquí (y su icono, que el tipo de `ICONS` exige). Los mapas derivados
 * (`ITEM_NAMES`, `GROUND_TIME`, `TOOL_DEFS`, `EQUIP_DEFS`, `CONSUMABLE_DEFS`, `KEY_ITEMS`) salen solos.
 */
export interface ItemDef {
  name: string
  /** Segundos que dura en el suelo antes de desaparecer; null: no desaparece. */
  ground: number | null
  tool?: ToolDef
  equip?: EquipDef
  consumable?: ConsumableDef
  /** Lo que el mercader vende (`price`) y compra (`sell`), si hace algo con este objeto. */
  merchant?: {
    price?: number
    /** Cada compra multiplica el precio por (1 + rise). */
    rise?: number
    sell?: { amount: number; coins: number }
  }
  /** No se puede perder (piezas del avión, trofeos…). */
  key?: boolean
}

/** El catálogo. El orden es el de la lista de nombres; no lo usa la lógica. */
export const ITEMS = {
  wood: { name: 'Madera', ground: 300, merchant: { sell: { amount: 10, coins: 1 } } },
  stone: { name: 'Piedra', ground: 300, merchant: { sell: { amount: 10, coins: 1 } } },
  berry: { name: 'Bayas', ground: 180, consumable: { time: 0.6, food: 15 } },
  wood_axe: { name: 'Hacha de madera', ground: 600, tool: { family: 'axe', tier: 1, damage: 3, attack: 30 } },
  wood_pickaxe: { name: 'Pico de madera', ground: 600, tool: { family: 'pickaxe', tier: 1, damage: 3, attack: 30 } },
  stone_axe: { name: 'Hacha de piedra', ground: 600, tool: { family: 'axe', tier: 2, damage: 6, attack: 42 } },
  stone_pickaxe: { name: 'Pico de piedra', ground: 600, tool: { family: 'pickaxe', tier: 2, damage: 6, attack: 42 } },
  raw_meat: { name: 'Carne cruda', ground: 180, consumable: { time: 0.9, food: 8 }, merchant: { sell: { amount: 3, coins: 1 } } },
  campfire: { name: 'Fogata', ground: 600 },
  workbench: { name: 'Mesa de trabajo', ground: 600 },
  birch_wood: { name: 'Madera de abedul', ground: 300 },
  iron_ore: { name: 'Mineral de hierro', ground: 300 },
  iron_bar: { name: 'Lingote de hierro', ground: 300, merchant: { sell: { amount: 1, coins: 1 } } },
  iron_axe: { name: 'Hacha de hierro', ground: 600, tool: { family: 'axe', tier: 3, damage: 9, attack: 60 } },
  iron_pickaxe: { name: 'Pico de hierro', ground: 600, tool: { family: 'pickaxe', tier: 3, damage: 9, attack: 60 } },
  furnace: { name: 'Horno', ground: 600 },
  anvil: { name: 'Yunque', ground: 600 },
  dark_wood: { name: 'Madera oscura', ground: 300 },
  mithril_ore: { name: 'Mineral de mithril', ground: 300 },
  mithril_bar: { name: 'Lingote de mithril', ground: 300, merchant: { sell: { amount: 1, coins: 3 } } },
  mithril_axe: { name: 'Hacha de mithril', ground: 600, tool: { family: 'axe', tier: 4, damage: 18, attack: 90 } },
  mithril_pickaxe: { name: 'Pico de mithril', ground: 600, tool: { family: 'pickaxe', tier: 4, damage: 18, attack: 90 } },
  cooked_meat: { name: 'Carne asada', ground: 180, consumable: { time: 0.9, food: 45, heal: 15 } },
  berry_infusion: { name: 'Infusión de bayas', ground: 180, consumable: { time: 1, food: 0, regen: { perSec: 2, seconds: 20 } } },
  healing_herb: { name: 'Hierba curativa', ground: 180, consumable: { time: 0.7, food: 0, heal: 25 } },
  wood_sword: { name: 'Espada de madera', ground: 600, tool: { family: 'sword', tier: 1, damage: 1, attack: 25, cooldown: SWORD_COOLDOWN } },
  stone_sword: { name: 'Espada de piedra', ground: 600, tool: { family: 'sword', tier: 2, damage: 1, attack: 37.5, cooldown: SWORD_COOLDOWN } },
  iron_sword: { name: 'Espada de hierro', ground: 600, tool: { family: 'sword', tier: 3, damage: 1, attack: 52.5, cooldown: SWORD_COOLDOWN } },
  mithril_sword: { name: 'Espada de mithril', ground: 600, tool: { family: 'sword', tier: 4, damage: 1, attack: 75, cooldown: SWORD_COOLDOWN } },
  meteor_fragment: { name: 'Fragmento de meteorito', ground: null, key: true },
  meteor_axe: { name: 'Hacha de meteorito', ground: 600, tool: { family: 'axe', tier: 5, damage: 30, attack: 120 } },
  meteor_pickaxe: { name: 'Pico de meteorito', ground: 600, tool: { family: 'pickaxe', tier: 5, damage: 36, attack: 120 } },
  meteor_sword: { name: 'Espada de meteorito', ground: 600, tool: { family: 'sword', tier: 5, damage: 1, attack: 97.5, cooldown: 0.375 } },
  distiller: { name: 'Destilador', ground: 600 },
  oil: { name: 'Aceite', ground: 300 },
  boss_trophy: { name: 'Trofeo de jefe', ground: null, key: true },
  plane_engine: { name: 'Motor del avión', ground: null, key: true },
  coin: { name: 'Moneda', ground: null },
  coal: { name: 'Carbón', ground: 300 },
  crystal: { name: 'Cristal', ground: 300 },
  iron_chestplate: { name: 'Peto de hierro', ground: 600, equip: { slot: 'chest', reduce: 0.11, tier: 'iron' } },
  mithril_chestplate: { name: 'Peto de mithril', ground: 600, equip: { slot: 'chest', reduce: 0.19, tier: 'mithril' } },
  iron_helmet: { name: 'Casco de hierro', ground: 600, equip: { slot: 'head', reduce: 0.05, tier: 'iron' } },
  iron_leggings: { name: 'Pantalones de hierro', ground: 600, equip: { slot: 'legs', reduce: 0.06, tier: 'iron' } },
  iron_boots: { name: 'Botas de hierro', ground: 600, equip: { slot: 'feet', reduce: 0.03, tier: 'iron' } },
  mithril_helmet: { name: 'Casco de mithril', ground: 600, equip: { slot: 'head', reduce: 0.08, tier: 'mithril' } },
  mithril_leggings: { name: 'Pantalones de mithril', ground: 600, equip: { slot: 'legs', reduce: 0.1, tier: 'mithril' } },
  mithril_boots: { name: 'Botas de mithril', ground: 600, equip: { slot: 'feet', reduce: 0.05, tier: 'mithril' } },
  wood_shield: { name: 'Escudo de madera', ground: 600, equip: { slot: 'shield', reduce: 0.7 } },
  iron_shield: { name: 'Escudo de hierro', ground: 600, equip: { slot: 'shield', reduce: 0.8 } },
  crystal_shield: { name: 'Escudo de cristal', ground: 600, equip: { slot: 'shield', reduce: 0.9 } },
  dry_wood: { name: 'Madera seca', ground: 300 },
  mint: { name: 'Menta silvestre', ground: 180, consumable: { time: 0.6, food: 0, stamina: STAMINA_MAX, breath: 20 } },
  healing_potion: { name: 'Poción de curación', ground: 600, consumable: { time: 1.1, food: 0, heal: 60 }, merchant: { price: 8 } },
  speed_potion: { name: 'Poción de velocidad', ground: 600, consumable: { time: 1.1, food: 0, speed: { factor: 1.3, seconds: 60 } }, merchant: { price: 10 } },
  stamina_potion: { name: 'Poción de aguante', ground: 600, consumable: { time: 1.1, food: 0, stamina: STAMINA_MAX, breath: 60 }, merchant: { price: 8 } },
  stone_potion: { name: 'Poción de piedra', ground: 600, consumable: { time: 1.1, food: 0, guard: { factor: 0.7, seconds: 60 } }, merchant: { price: 12 } },
  calm_incense: { name: 'Incienso de calma', ground: 600, consumable: { time: 1.2, food: 0, world: 'calm' }, merchant: { price: 25, rise: 0.5 } },
  forget_amulet: { name: 'Amuleto del olvido', ground: 600, consumable: { time: 1, food: 0, world: 'forget' }, merchant: { price: 40, rise: 0.5 } },
} as const satisfies Record<string, ItemDef>

export type ItemId = keyof typeof ITEMS

const entries = Object.entries(ITEMS) as [ItemId, ItemDef][]

export const ITEM_NAMES = Object.fromEntries(entries.map(([id, def]) => [id, def.name])) as Record<ItemId, string>
export const GROUND_TIME = Object.fromEntries(entries.map(([id, def]) => [id, def.ground])) as Record<ItemId, number | null>
export const KEY_ITEMS: readonly ItemId[] = entries.filter(([, def]) => def.key).map(([id]) => id)

/** Herramientas y armas: sale de la sección `tool` de cada item. */
export const TOOL_DEFS = Object.fromEntries(entries.flatMap(([id, def]) => (def.tool ? [[id, def.tool]] : []))) as Partial<
  Record<ItemId, ToolDef>
>

/** Lo que se come o se bebe: sale de la sección `consumable`. */
export const CONSUMABLE_DEFS = Object.fromEntries(entries.flatMap(([id, def]) => (def.consumable ? [[id, def.consumable]] : []))) as Partial<
  Record<ItemId, ConsumableDef>
>
