import { describe, expect, it } from 'vitest'
import { Btn } from '../sim/commands'
import { DEFAULT_ISLAND } from '../sim/world/island'
import { LocalMultiSession } from './session'

const command = (buttons: number) => ({ move: { buttons, yaw: 0, pitch: 0 }, actions: [] })

describe('LocalMultiSession', () => {
  it('crea entre 2 y 4 jugadores y el 0 es el principal', () => {
    const session = new LocalMultiSession(4, 1234)
    expect(session.slots.map((slot) => slot.id)).toEqual([0, 1, 2, 3])
    expect(session.me).toBe(0)
    expect(session.slot).toBe(session.slots[0])
    expect(new LocalMultiSession(9, 1).slots).toHaveLength(4)
    expect(new LocalMultiSession(1, 1).slots).toHaveLength(2)
  })

  it('start ajusta las reglas al número de jugadores de la sesión', () => {
    const session = new LocalMultiSession(3, 99)
    session.start({ players: 1, difficulty: 'normal' }, DEFAULT_ISLAND)
    expect(session.sim.rules.players).toBe(3)
    expect(session.sim.rules.local).toBe(true)
    expect(session.sim.rules.enemyCap).toBe(8)
    const four = new LocalMultiSession(4, 99)
    four.start({ players: 4, difficulty: 'normal' }, DEFAULT_ISLAND)
    expect(four.sim.rules.enemyCap).toBe(6)
  })

  it('stepAll mueve a todos los jugadores en el mismo tick y step solo al principal', () => {
    const session = new LocalMultiSession(2, 77)
    session.start({ players: 2, difficulty: 'normal' }, DEFAULT_ISLAND)
    const before = session.slots.map((slot) => ({ ...slot.player.pos }))
    const tick = session.sim.tick
    session.stepAll(
      new Map([
        [0, command(Btn.Fwd)],
        [1, command(Btn.Fwd)],
      ]),
    )
    expect(session.sim.tick).toBe(tick + 1)
    expect(session.slots[0]!.player.pos.z).not.toBe(before[0]!.z)
    expect(session.slots[1]!.player.pos.z).not.toBe(before[1]!.z)

    const second = { ...session.slots[1]!.player.pos }
    const first = { ...session.slots[0]!.player.pos }
    session.step({ buttons: Btn.Back, yaw: 0, pitch: 0 }, [])
    expect(session.slots[0]!.player.pos.z).not.toBe(first.z)
    expect(session.slots[1]!.player.pos).toEqual(second)
  })

  it('reset mantiene a los cuatro jugadores', () => {
    const session = new LocalMultiSession(4, 5)
    session.start({ players: 4, difficulty: 'normal' }, DEFAULT_ISLAND)
    session.reset()
    expect(session.slots).toHaveLength(4)
    expect(session.sim.inWorld()).toHaveLength(4)
  })
})
