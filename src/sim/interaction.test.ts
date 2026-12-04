import { describe, expect, it } from 'vitest'
import type { PropKind } from './props'
import { createPropWorld, type PropPlacement } from './props'
import { createCombat, Interaction, type Fighter } from './interaction'
import { Inventory, type ItemId } from './inventory'
import type { Pickups } from './pickups'
import { DEFAULT_ISLAND } from './world/island'

const pickups = { drop: () => {} } as unknown as Pickups

/** Props sintéticos sobre el origen, con ids consecutivos (los que esperan las hitboxes). */
function placements(...specs: [PropKind, number, number][]): PropPlacement[] {
  return specs.map(([kind, x, z], id) => ({ id, kind, x, y: 0, z, radius: 0.5, rotX: 0, rotY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 }))
}

function makeWorld(...specs: [PropKind, number, number][]) {
  const world = createPropWorld(placements(...specs))
  return { world, interaction: new Interaction(world, pickups, undefined, undefined, DEFAULT_ISLAND) }
}

/** Un jugador en el origen mirando a -Z (yaw 0). */
function fighter(item: ItemId): Fighter {
  const inventory = new Inventory()
  inventory.add(item, 1)
  return {
    id: 0,
    player: { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, boosts: {} },
    inventory,
    combat: createCombat(),
    target: null,
  }
}

const hp = (props: ReturnType<typeof createPropWorld>['props'], id: number) => props[id].hp

describe('golpe en arco de las herramientas', () => {
  it('el hacha daña dos árboles de delante y no la roca ni el que queda fuera del cono', () => {
    const { world, interaction } = makeWorld(['tree', 0, -2], ['tree', 0.5, -2.2], ['rock', 0.2, -2], ['tree', 1.8, -1.5])
    const f = fighter('iron_axe')
    interaction.strike(f)
    // El hacha hace 9: los dos árboles de delante quedan a 7, y la roca y el de fuera, intactos.
    expect(hp(world.props, 0)).toBe(7)
    expect(hp(world.props, 1)).toBe(7)
    expect(hp(world.props, 2)).toBe(20)
    expect(hp(world.props, 3)).toBe(16)
  })

  it('el pico daña dos rocas de delante y no el árbol ni la que queda fuera del cono', () => {
    const { world, interaction } = makeWorld(['rock', 0, -2], ['rock', 0.5, -2.2], ['tree', 0.2, -2], ['rock', 1.8, -1.5])
    interaction.strike(fighter('iron_pickaxe'))
    expect(hp(world.props, 0)).toBe(11)
    expect(hp(world.props, 1)).toBe(11)
    expect(hp(world.props, 2)).toBe(16)
    expect(hp(world.props, 3)).toBe(20)
  })

  it('no recoge arbustos ni hierbas de un golpe, solo golpea lo apuntado', () => {
    const { world, interaction } = makeWorld(['tree', 0, -2], ['bush', 0.5, -2.2], ['healing_herb', -0.5, -2.2])
    interaction.strike(fighter('iron_axe'))
    expect(hp(world.props, 0)).toBe(7)
    expect(hp(world.props, 1)).toBe(6)
    expect(hp(world.props, 2)).toBe(1)
  })

  it('el apuntado ocupa una plaza: con dos cupos, el apuntado y el siguiente más cercano', () => {
    const { world, interaction } = makeWorld(['tree', 0, -1.5], ['tree', 0.5, -2], ['tree', -0.5, -2])
    const f = fighter('iron_axe')
    f.target = world.props[0]
    interaction.strike(f)
    expect(hp(world.props, 0)).toBe(7)
    expect(hp(world.props, 1)).toBe(7)
    expect(hp(world.props, 2)).toBe(16)
  })

  it('el arco va por el yaw, no por el rayo de la pantalla: aunque se mire arriba o abajo, alcanza lo de delante', () => {
    const { world, interaction } = makeWorld(['tree', 0, -2])
    const f = fighter('iron_axe')
    f.player.pitch = 1.2
    interaction.strike(f)
    expect(hp(world.props, 0)).toBe(7)
  })

  it('la espada no barre props: solo daña el que se apunta, como a mano', () => {
    const { world, interaction } = makeWorld(['tree', 0, -2])
    const f = fighter('iron_sword')
    interaction.strike(f)
    expect(hp(world.props, 0)).toBe(16)
    f.target = world.props[0]
    interaction.strike(f)
    expect(hp(world.props, 0)).toBe(14)
  })
})
