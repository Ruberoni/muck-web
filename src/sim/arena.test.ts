import { describe, expect, it } from 'vitest'
import { maxHealthOf } from './boosts'
import { HUNGER_MAX } from './constants'
import { generatePropPlacements } from './props'
import { quickProps } from './quickProps'
import { Simulation } from './Simulation'

const placements = generatePropPlacements()

/** Simulación con un solo jugador, el 0, como la de LocalSession. */
function solo(seed: number) {
  const sim = new Simulation(seed, placements)
  quickProps(sim.world.props)
  sim.addPlayer(0)
  return sim
}

function step(sim: Simulation) {
  const tick = sim.tick + 1
  return sim.step(new Map([[0, { move: { tick, buttons: 0, yaw: sim.slot(0).player.yaw, pitch: 0 }, actions: [] }]]))
}

function steps(sim: Simulation, count: number) {
  const events = []
  for (let i = 0; i < count; i++) events.push(...step(sim))
  return events
}

/** Un peligro que da al jugador en el siguiente paso. */
function hitPlayer(sim: Simulation, damage = 50) {
  const { pos } = sim.slot(0).player
  sim.hazards.add({ look: 'rock', x: pos.x, z: pos.z, radius: 2, startTick: sim.tick, hitTick: sim.tick + 1, damage })
}

describe('modo de prácticas de la arena', () => {
  it('invulnerable no quita vida, ni prende ni aturde, y la deja llena', () => {
    const sim = solo(1)
    sim.setPractice({ invulnerable: true })
    sim.slot(0).player.health = 40
    sim.slot(0).player.burnLeft = 3
    sim.slot(0).player.slowLeft = 2
    hitPlayer(sim)
    const events = step(sim)
    expect(sim.slot(0).player.health).toBe(maxHealthOf(sim.slot(0).player.boosts))
    expect(sim.slot(0).player.burnLeft).toBe(0)
    expect(sim.slot(0).player.slowLeft).toBe(0)
    expect(events.some((e) => e.type === 'playerHurt')).toBe(false)
  })

  it('sin invulnerabilidad el mismo golpe sí quita vida', () => {
    const sim = solo(1)
    const before = sim.slot(0).player.health
    hitPlayer(sim)
    const events = step(sim)
    expect(sim.slot(0).player.health).toBeLessThan(before)
    expect(events.some((e) => e.type === 'playerHurt')).toBe(true)
  })

  it('noHunger mantiene el hambre llena', () => {
    const sim = solo(1)
    sim.slot(0).player.hunger = 5
    sim.setPractice({ noHunger: true })
    step(sim)
    expect(sim.slot(0).player.hunger).toBe(HUNGER_MAX)
  })

  it('quietSpecials no deja atacar solo, pero forceAttack sí dispara el golpe normal', () => {
    const sim = solo(1)
    sim.setPractice({ quietSpecials: true })
    const { pos } = sim.slot(0).player
    const goblin = sim.enemies.spawnAt(pos.x + 1, pos.z, 'goblin')

    const quiet = steps(sim, 120)
    expect(quiet.some((e) => e.type === 'enemyAttack' || e.type === 'enemySwing')).toBe(false)

    expect(sim.enemies.forceAttack(goblin.id)).toBe(true)
    const forced = steps(sim, 40)
    expect(forced.some((e) => e.type === 'enemySwing')).toBe(true)
    expect(forced.some((e) => e.type === 'enemyAttack')).toBe(true)
  })

  it('quietSpecials deja a los enemigos quietos en su sitio', () => {
    const sim = solo(1)
    sim.setPractice({ quietSpecials: true })
    const { pos } = sim.slot(0).player
    const goblin = sim.enemies.spawnAt(pos.x + 4, pos.z, 'goblin')
    const start = { ...goblin.pos }

    steps(sim, 60)
    expect(goblin.pos.x).toBeCloseTo(start.x, 6)
    expect(goblin.pos.z).toBeCloseTo(start.z, 6)
  })

  it('forceAttack hace que el lancero apunte y suelte la lanza', () => {
    const sim = solo(1)
    sim.setPractice({ quietSpecials: true })
    const { pos } = sim.slot(0).player
    const spear = sim.enemies.spawnAt(pos.x + 8, pos.z, 'spearGoblin')

    expect(sim.enemies.forceAttack(spear.id)).toBe(true)
    const forced = steps(sim, 120)
    expect(forced.some((e) => e.type === 'enemyAttack' && e.id === spear.id)).toBe(true)
    expect(forced.some((e) => e.type === 'projectileThrown')).toBe(true)
  })

  it('quietSpecials no deja empezar especiales solo, pero forceSpecial sí los ejecuta', () => {
    const sim = solo(1)
    sim.setPractice({ quietSpecials: true })
    const { pos } = sim.slot(0).player
    const giant = sim.enemies.spawnAt(pos.x + 5, pos.z, 'giant')

    const quiet = steps(sim, 300)
    expect(quiet.some((e) => e.type === 'enemySpecial')).toBe(false)

    expect(sim.enemies.forceSpecial(giant.id, 'stomp')).toBe(true)
    const forced = steps(sim, 60)
    expect(forced.some((e) => e.type === 'enemySpecial' && e.attack === 'stomp')).toBe(true)
    expect(forced.some((e) => e.type === 'hazardAdded' && e.hazard.look === 'stomp')).toBe(true)
  })

  it('quietSpecials tampoco deja aparecer mobs nuevos de noche', () => {
    const sim = solo(1)
    sim.setPractice({ quietSpecials: true })
    sim.setPhase(0.81)
    steps(sim, 60 * 20)
    expect(sim.enemies.list).toHaveLength(0)
  })
})
