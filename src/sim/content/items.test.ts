import { describe, expect, it } from 'vitest'
import { EQUIP_DEFS } from '../equipment'
import { CONSUMABLE_DEFS, GROUND_TIME, ITEM_NAMES, ITEMS, KEY_ITEMS, TOOL_DEFS, type ItemId } from './items'

describe('catálogo de items', () => {
  it('cada entrada tiene nombre y duración, y los mapas derivados coinciden', () => {
    for (const [id, def] of Object.entries(ITEMS)) {
      expect(def.name).toBeTruthy()
      expect(ITEM_NAMES[id as ItemId]).toBe(def.name)
      expect(GROUND_TIME[id as ItemId]).toBe(def.ground)
    }
  })

  it('herramientas, equipo y consumibles salen de su sección', () => {
    expect(TOOL_DEFS.wood_axe).toEqual(ITEMS.wood_axe.tool)
    expect(TOOL_DEFS.meteor_sword).toEqual(ITEMS.meteor_sword.tool)
    expect(EQUIP_DEFS.iron_helmet).toEqual(ITEMS.iron_helmet.equip)
    expect(EQUIP_DEFS.crystal_shield).toEqual(ITEMS.crystal_shield.equip)
    expect(CONSUMABLE_DEFS.berry).toEqual(ITEMS.berry.consumable)
    expect(CONSUMABLE_DEFS.healing_potion).toEqual(ITEMS.healing_potion.consumable)
    // Un material no tiene ninguna de las tres secciones.
    expect(TOOL_DEFS.wood).toBeUndefined()
    expect(EQUIP_DEFS.wood).toBeUndefined()
    expect(CONSUMABLE_DEFS.wood).toBeUndefined()
  })

  it('las piezas que no se pueden perder salen de la marca key', () => {
    expect(KEY_ITEMS).toEqual(expect.arrayContaining(['meteor_fragment', 'boss_trophy', 'plane_engine']))
    expect(KEY_ITEMS).not.toContain('wood')
  })
})
