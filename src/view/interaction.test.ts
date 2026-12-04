import * as THREE from 'three'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPropWorld, growBerries, type PropData } from '../sim/props'
import { PropView, type PropInstance } from './PropView'
import { heightAt } from '../sim/world/terrain'
import { BASE_DAMAGE, BERRIES_PER_BUSH, BERRY_REGROW, EYE_HEIGHT, HIT_COOLDOWN, STEP } from '../sim/constants'
import type { SimEventData } from '../sim/events'
import { aimPose, createCombat, Interaction, type Fighter } from '../sim/interaction'
import { Inventory, type ItemId } from '../sim/inventory'
import { Pickups } from '../sim/pickups'
import { quickProps } from '../sim/quickProps'
import { swingImpact } from '../sim/tiers'

/** Lo que tardan en empezar tres golpes a mano: dos esperas (que no son un número entero de pasos) y un paso. */
const THREE_HITS = HIT_COOLDOWN * 2 + 2 * STEP

function setup() {
  const world = createPropWorld()
  quickProps(world.props)
  const view = new PropView(world.placements)
  const inventory = new Inventory()
  const pickups = new Pickups([world.grid], () => 0.5)
  /** Todo lo emitido, en orden. */
  const events: SimEventData[] = []
  // La vista recibe cada evento al momento, como si se presentara al final de cada paso.
  const emit = (e: SimEventData) => {
    events.push(e)
    view.present([e])
  }
  const interaction = new Interaction(world, pickups, undefined, emit)
  // Desde dónde y hacia dónde mira el jugador.
  const viewer = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 }
  const fighter: Fighter = { id: 0, player: viewer, inventory, combat: createCombat(), target: null }

  const aimAt = (prop: PropData) => {
    const isFree = (x: number, z: number) =>
      world.props.every((o) => o === prop || !o.alive || Math.hypot(o.x - x, o.z - z) > o.radius + 0.4)
    const pose = aimPose(prop, isFree, heightAt)
    const y = heightAt(pose.x, pose.z)
    Object.assign(viewer, { pos: { x: pose.x, y, z: pose.z }, yaw: pose.yaw, pitch: Math.atan2(pose.aimY - y - EYE_HEIGHT, pose.horizontal) })
    interaction.updateTarget(fighter)
  }
  const hold = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      interaction.updateTarget(fighter)
      step(true)
    }
    // El último golpe que empezó pega un poco después (swingImpact): se espera a que caiga.
    for (let i = 0; i < 60 && fighter.combat.strikeLeft > 0; i++) {
      interaction.updateTarget(fighter)
      step(false)
    }
  }
  /** Un golpe (con el cooldown ya acabado): empieza y, unos pasos después, pega. Lo que devuelve al pegar. */
  const once = () => {
    fighter.combat.cooldown = 0
    interaction.updateTarget(fighter)
    let landed = interaction.step(fighter, STEP, true)
    for (let i = 0; i < 60 && !landed; i++) {
      interaction.updateTarget(fighter)
      landed = interaction.step(fighter, STEP, false)
    }
    return landed
  }
  /** Una pulsación de interactuar sobre lo que se tiene delante (recoger una baya o una hierba). */
  const harvest = () => {
    interaction.updateTarget(fighter)
    return interaction.harvestTarget(fighter)
  }
  /** Un paso fijo: rebrote y golpe, en el orden de Game. */
  const step = (attack: boolean) => {
    growBerries(world.props, STEP, emit)
    return interaction.step(fighter, STEP, attack)
  }
  /** Piezas de `item` en el suelo. */
  const onGround = (item: ItemId) => pickups.list.filter((p) => p.item === item).length
  const reset = () => {
    interaction.reset()
    fighter.combat = createCombat()
    fighter.target = null
    view.reset()
  }
  /** Pone `item` en la mano. */
  const equip = (item: ItemId) => {
    inventory.add(item, 1)
    inventory.select(inventory.slots.indexOf(item))
  }
  return { world, view, inventory, pickups, events, interaction, viewer, fighter, aimAt, hold, once, step, harvest, onGround, reset, equip }
}

describe('recolección', () => {
  let ctx: ReturnType<typeof setup>
  beforeEach(() => {
    ctx = setup()
  })

  const firstOf = (kind: PropData['kind']) => ctx.world.props.find((p) => p.kind === kind)!

  it('apunta al prop y mantener el ataque dos esperas da exactamente 3 golpes y la madera cae al suelo', () => {
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    expect(ctx.fighter.target).toBe(tree)
    ctx.hold(THREE_HITS)
    expect(tree.alive).toBe(false)
    expect(tree.hp).toBe(0)
    expect(ctx.onGround('wood')).toBe(4)
    expect(ctx.inventory.count('wood')).toBe(0)
  })

  it('step devuelve cada golpe y marca el que suelta algo', () => {
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    const hits: { kind: string; dropped: boolean }[] = []
    for (let i = 0; i < Math.round((THREE_HITS + swingImpact(null)) / STEP); i++) {
      ctx.interaction.updateTarget(ctx.fighter)
      const hit = ctx.interaction.step(ctx.fighter, STEP, true)
      if (hit) hits.push({ kind: hit.target?.kind ?? 'aire', dropped: hit.dropped })
    }
    expect(hits).toEqual([
      { kind: 'tree', dropped: false },
      { kind: 'tree', dropped: false },
      { kind: 'tree', dropped: true },
    ])
  })

  it('sin objetivo también golpea al aire y espera el cooldown', () => {
    ctx.fighter.target = null
    // Empieza el golpe; pega un poco después (swingImpact), al aire, y hasta acabar la espera no empieza otro.
    expect(ctx.interaction.step(ctx.fighter, STEP, true)).toBeNull()
    let landed = null
    for (let i = 0; i < 60 && !landed; i++) landed = ctx.interaction.step(ctx.fighter, STEP, false)
    expect(landed).toEqual({ target: null, dropped: false })
    expect(ctx.interaction.step(ctx.fighter, STEP, true)).toBeNull()
    expect(ctx.fighter.combat.strikeLeft).toBe(0)
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.interaction.step(ctx.fighter, STEP, true)
    expect(tree.hp).toBe(tree.maxHp)
    ctx.hold(HIT_COOLDOWN)
    expect(tree.hp).toBe(tree.maxHp - BASE_DAMAGE)
  })

  it('con pico de madera una roca necesita 2 golpes y da piedra', () => {
    ctx.equip('wood_pickaxe')
    const rock = firstOf('rock')
    ctx.aimAt(rock)
    expect(ctx.fighter.target).toBe(rock)
    ctx.hold(0.5)
    expect(rock.hp).toBe(3)
    expect(rock.alive).toBe(true)
    ctx.hold(0.5)
    expect(rock.alive).toBe(false)
    expect(ctx.onGround('stone')).toBe(3)
  })

  it('tras destruirlo el raycast ya no lo selecciona', () => {
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.hold(THREE_HITS)
    ctx.interaction.updateTarget(ctx.fighter)
    expect(ctx.fighter.target).not.toBe(tree)
  })

  it('un wobble activo no revive un prop destruido', () => {
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.hold(THREE_HITS) // 3 golpes: el último llega con el wobble del segundo aún activo
    expect(tree.alive).toBe(false)
    ctx.view.update(0.05)
    ctx.view.update(0.2)
    const m = new THREE.Matrix4()
    for (const { mesh, index } of ctx.view.instancesOf(tree.id)) {
      mesh.getMatrixAt(index, m)
      expect(new THREE.Vector3().setFromMatrixScale(m).length()).toBe(0)
    }
  })

  it('el wobble termina restaurando la matriz base en tronco y copa', () => {
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.hold(STEP)
    ctx.view.update(0.05)
    const m = new THREE.Matrix4()
    const [trunk, foliage] = ctx.view.instancesOf(tree.id)
    trunk.mesh.getMatrixAt(trunk.index, m)
    expect(m.equals(trunk.base)).toBe(false)
    ctx.view.update(0.2)
    for (const { mesh, index, base } of ctx.view.instancesOf(tree.id)) {
      mesh.getMatrixAt(index, m)
      expect(m.equals(base)).toBe(true)
    }
    expect(foliage.base.equals(trunk.base)).toBe(true)
  })
})

describe('bayas', () => {
  let ctx: ReturnType<typeof setup>
  beforeEach(() => {
    ctx = setup()
  })

  const firstBush = () => ctx.world.props.find((p) => p.kind === 'bush')!
  const wait = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) ctx.step(false)
  }
  const isHidden = ({ mesh, index }: PropInstance) => {
    const m = new THREE.Matrix4()
    mesh.getMatrixAt(index, m)
    return new THREE.Vector3().setFromMatrixScale(m).length() === 0
  }
  const visibleBerries = (bush: PropData) => ctx.view.instancesOf(bush.id).filter((i) => i.berry !== undefined && !isHidden(i)).length

  it('cada arbusto tiene una baya visible por punto de vida', () => {
    const bush = firstBush()
    expect(bush.maxHp).toBe(BERRIES_PER_BUSH)
    expect(ctx.view.instancesOf(bush.id).filter((i) => i.berry !== undefined)).toHaveLength(BERRIES_PER_BUSH)
    expect(visibleBerries(bush)).toBe(BERRIES_PER_BUSH)
  })

  it('cada pulsación quita una baya y da una; el arbusto se queda', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    expect(ctx.fighter.target).toBe(bush)
    expect(ctx.harvest()).toBe(true)
    expect(ctx.inventory.count('berry')).toBe(1)
    expect(ctx.pickups.list).toHaveLength(0)
    expect(bush.hp).toBe(BERRIES_PER_BUSH - 1)
    expect(visibleBerries(bush)).toBe(BERRIES_PER_BUSH - 1)
    expect(bush.alive).toBe(true)
    expect(isHidden(ctx.view.instancesOf(bush.id)[0])).toBe(false)
  })

  it('con la hotbar llena la baya se queda en el arbusto', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    vi.spyOn(ctx.inventory, 'canAdd').mockReturnValue(false)
    expect(ctx.harvest()).toBe(false)
    expect(bush.hp).toBe(BERRIES_PER_BUSH)
    expect(visibleBerries(bush)).toBe(BERRIES_PER_BUSH)
    expect(ctx.inventory.count('berry')).toBe(0)
  })

  it('vaciado sigue en pie y apuntable, y más pulsaciones no dan nada', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    for (let i = 0; i < BERRIES_PER_BUSH + 2; i++) ctx.harvest()
    expect(ctx.inventory.count('berry')).toBe(BERRIES_PER_BUSH)
    expect(bush.hp).toBe(0)
    expect(bush.alive).toBe(true)
    expect(visibleBerries(bush)).toBe(0)
    expect(ctx.fighter.target).toBe(bush)
  })

  it('el wobble no vuelve a mostrar las bayas recogidas', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    ctx.harvest()
    ctx.view.update(0.05)
    expect(visibleBerries(bush)).toBe(BERRIES_PER_BUSH - 1)
    ctx.view.update(0.2)
    expect(visibleBerries(bush)).toBe(BERRIES_PER_BUSH - 1)
  })

  it('las bayas vuelven de una en una y el arbusto vacío se llena en 6 rebrotes', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    for (let i = 0; i < BERRIES_PER_BUSH; i++) ctx.harvest()
    expect(bush.hp).toBe(0)
    // El primer rebrote cuenta desde la primera baya recogida, que se coge al instante.
    wait(BERRY_REGROW - 0.1)
    expect(bush.hp).toBe(0)
    wait(0.2)
    expect(bush.hp).toBe(1)
    expect(visibleBerries(bush)).toBe(1)
    wait(BERRY_REGROW)
    expect(bush.hp).toBe(2)
    wait(BERRY_REGROW * BERRIES_PER_BUSH)
    expect(bush.hp).toBe(BERRIES_PER_BUSH)
    const m = new THREE.Matrix4()
    for (const { mesh, index, base } of ctx.view.instancesOf(bush.id)) {
      mesh.getMatrixAt(index, m)
      expect(m.equals(base)).toBe(true)
    }
  })

  it('árboles y rocas no vuelven a crecer solos', () => {
    const tree = ctx.world.props.find((p) => p.kind === 'tree')!
    const rock = ctx.world.props.find((p) => p.kind === 'rock')!
    ctx.aimAt(tree)
    ctx.hold(THREE_HITS)
    ctx.equip('wood_pickaxe')
    ctx.aimAt(rock)
    // Con la espera del último golpe al árbol aún sin acabar.
    ctx.hold(THREE_HITS)
    wait(BERRY_REGROW * BERRIES_PER_BUSH * 2)
    expect(tree.alive).toBe(false)
    expect(rock.alive).toBe(false)
  })

  it('reset restaura props destruidos y dañados y cancela los rebrotes', () => {
    const tree = ctx.world.props.find((p) => p.kind === 'tree')!
    const rock = ctx.world.props.find((p) => p.kind === 'rock')!
    const bush = firstBush()
    ctx.aimAt(tree)
    ctx.hold(THREE_HITS)
    ctx.equip('wood_pickaxe')
    ctx.aimAt(rock)
    ctx.once()
    ctx.aimAt(bush)
    ctx.harvest()
    expect(rock.hp).toBe(rock.maxHp - 3)

    ctx.reset()
    for (const prop of [tree, rock, bush]) {
      expect(prop.alive).toBe(true)
      expect(prop.hp).toBe(prop.maxHp)
      expect(ctx.view.instancesOf(prop.id).some(isHidden)).toBe(false)
    }
    expect(ctx.fighter.target).toBe(null)
  })

  it('tras reset no queda ningún rebrote antiguo pendiente', () => {
    const bush = firstBush()
    ctx.aimAt(bush)
    ctx.harvest()
    wait(BERRY_REGROW / 2)
    ctx.reset()
    ctx.aimAt(bush)
    ctx.harvest()
    // El temporizador antiguo habría vencido aquí; el nuevo aún no.
    wait(BERRY_REGROW / 2 + 1)
    expect(bush.hp).toBe(BERRIES_PER_BUSH - 1)
  })
})

describe('herramientas', () => {
  let ctx: ReturnType<typeof setup>
  beforeEach(() => {
    ctx = setup()
  })

  const firstOf = (kind: PropData['kind']) => ctx.world.props.find((p) => p.kind === kind)!
  const equip = (item: ItemId) => ctx.equip(item)

  it.each([null, 'wood', 'wood_axe', 'stone_axe'] as const)('con %s la roca no pierde vida: el golpe se da, pero sin propHit', (item) => {
    if (item) equip(item)
    const rock = firstOf('rock')
    ctx.aimAt(rock)
    ctx.hold(HIT_COOLDOWN * 3 + 2 * STEP)
    expect(rock.hp).toBe(rock.maxHp)
    expect(rock.alive).toBe(true)
    expect(ctx.onGround('stone')).toBe(0)
    const swings = ctx.events.filter((e) => e.type === 'playerSwing')
    expect(swings).toHaveLength(4)
    expect(swings.every((e) => e.type === 'playerSwing' && e.item === item && e.target?.id === rock.id)).toBe(true)
    expect(ctx.events.some((e) => e.type === 'propHit' || e.type === 'propDestroyed')).toBe(false)
  })

  it('con hacha de madera un árbol cae en 2 golpes', () => {
    equip('wood_axe')
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.hold(STEP)
    expect(tree.hp).toBe(3)
    ctx.hold(HIT_COOLDOWN)
    expect(tree.alive).toBe(false)
    expect(ctx.onGround('wood')).toBe(4)
  })

  it('con pico de piedra una roca cae de un golpe y la vida no baja de 0', () => {
    equip('stone_pickaxe')
    const rock = firstOf('rock')
    ctx.aimAt(rock)
    ctx.hold(STEP)
    expect(rock.alive).toBe(false)
    expect(rock.hp).toBe(0)
    expect(ctx.onGround('stone')).toBe(3)
  })

  it('el pico no ayuda contra los árboles', () => {
    equip('stone_pickaxe')
    const tree = firstOf('tree')
    ctx.aimAt(tree)
    ctx.hold(STEP)
    expect(tree.hp).toBe(tree.maxHp - BASE_DAMAGE)
  })

  it('el pico de piedra pica la mena de hierro en 3 golpes y da mineral; el de madera no le hace nada', () => {
    const ore = firstOf('iron_ore')
    equip('wood_pickaxe')
    ctx.aimAt(ore)
    ctx.hold(STEP)
    expect(ore.hp).toBe(ore.maxHp)
    expect(ctx.events.some((e) => e.type === 'propHit')).toBe(false)
    ctx.reset()
    equip('stone_pickaxe')
    ctx.aimAt(ore)
    ctx.hold(THREE_HITS)
    expect(ore.alive).toBe(false)
    expect(ctx.onGround('iron_ore')).toBe(3)
  })

  it('el abedul solo cae con hacha de piedra o mejor, y da madera de abedul', () => {
    const birch = firstOf('birch')
    equip('wood_axe')
    ctx.aimAt(birch)
    ctx.hold(STEP)
    expect(birch.hp).toBe(birch.maxHp)
    expect(ctx.events.some((e) => e.type === 'propHit')).toBe(false)
    ctx.reset()
    equip('stone_axe')
    ctx.aimAt(birch)
    ctx.hold(THREE_HITS)
    expect(birch.alive).toBe(false)
    expect(ctx.onGround('birch_wood')).toBe(4)
  })

  it('la mena de mithril pide pico de hierro (3 golpes) y da 5 minerales; el pico de mithril la pica en 2', () => {
    const ore = firstOf('mithril_ore')
    equip('stone_pickaxe')
    ctx.aimAt(ore)
    ctx.hold(STEP)
    expect(ore.hp).toBe(ore.maxHp)
    expect(ctx.events.some((e) => e.type === 'propHit')).toBe(false)
    ctx.reset()
    equip('iron_pickaxe')
    ctx.aimAt(ore)
    ctx.hold(THREE_HITS)
    expect(ore.alive).toBe(false)
    expect(ctx.onGround('mithril_ore')).toBe(5)
    ctx.reset()
    const other = ctx.world.props.find((p) => p.kind === 'mithril_ore' && p.alive)!
    equip('mithril_pickaxe')
    ctx.aimAt(other)
    ctx.hold(HIT_COOLDOWN + 2 * STEP)
    expect(other.alive).toBe(false)
  })

  it('el pino oscuro solo cae con hacha de hierro (3 golpes) o de mithril (2), y da madera oscura', () => {
    const pine = firstOf('darkpine')
    equip('stone_axe')
    ctx.aimAt(pine)
    ctx.hold(STEP)
    expect(pine.hp).toBe(pine.maxHp)
    expect(ctx.events.some((e) => e.type === 'propHit')).toBe(false)
    ctx.reset()
    equip('iron_axe')
    ctx.aimAt(pine)
    ctx.hold(THREE_HITS)
    expect(pine.alive).toBe(false)
    expect(ctx.onGround('dark_wood')).toBe(4)
    ctx.reset()
    const other = ctx.world.props.find((p) => p.kind === 'darkpine' && p.alive)!
    equip('mithril_axe')
    ctx.aimAt(other)
    ctx.hold(HIT_COOLDOWN + 2 * STEP)
    expect(other.alive).toBe(false)
  })
})
