// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamepadInput, PAD, sanitizePadBindings, sanitizePadBindingsList } from './gamepad'
import { rebind } from './bindings'

type FakePad = {
  connected: boolean
  index: number
  id: string
  axes: number[]
  buttons: { pressed: boolean; value: number }[]
}

const pad = (): FakePad => ({
  connected: true,
  index: 0,
  id: 'Fake Pad',
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
})

let fake = pad()
let input: GamepadInput | null = null

beforeEach(() => {
  fake = pad()
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [fake],
  })
})

afterEach(() => {
  input?.destroy()
  input = null
})

describe('GamepadInput', () => {
  it('lee el stick izquierdo con zona muerta y el gatillo de correr', () => {
    input = new GamepadInput(0)
    fake.axes[1] = -1
    input.poll(1 / 60)
    expect(input.state()).toMatchObject({ forward: true, back: false, left: false, right: false, sprint: false })

    fake.axes[0] = 0.1
    input.poll(1 / 60)
    expect(input.state().left).toBe(false)
    expect(input.state().right).toBe(false)

    fake.buttons[6] = { pressed: true, value: 0.8 }
    input.poll(1 / 60)
    expect(input.state().sprint).toBe(true)
  })

  it('detecta flancos de botón y los consume una vez', () => {
    input = new GamepadInput(0)
    fake.buttons[0] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect([...input.takePresses()]).toContain(PAD.jump)
    input.poll(1 / 60)
    expect([...input.takePresses()]).not.toContain(PAD.jump)

    fake.buttons[0] = { pressed: false, value: 0 }
    input.poll(1 / 60)
    fake.buttons[0] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect([...input.takePresses()]).toContain(PAD.jump)
  })

  it('acumula la mirada del stick derecho y la entrega una vez', () => {
    input = new GamepadInput(0)
    fake.axes[2] = 1
    fake.axes[3] = -1
    input.poll(0.5)
    const look = input.takeLook()
    expect(look.dx).toBeLessThan(0)
    expect(look.dy).toBeGreaterThan(0)
    expect(input.takeLook()).toEqual({ dx: 0, dy: 0 })
  })

  it('cambia de casilla con LB/RB y se queda quieto si se desconecta', () => {
    input = new GamepadInput(0)
    fake.buttons[4] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect(input.takeWheel()).toBe(-1)
    input.poll(1 / 60)
    expect(input.takeWheel()).toBe(0)

    fake.connected = false
    input.poll(1 / 60)
    expect(input.connected).toBe(false)
    expect(input.state()).toMatchObject({ forward: false, back: false, left: false, right: false })
  })

  it('recupera el mismo mando si se reconecta en otro índice', () => {
    input = new GamepadInput(0)
    input.poll(1 / 60)
    expect(input.connected).toBe(true)

    fake.connected = false
    input.poll(1 / 60)
    expect(input.connected).toBe(false)

    const reconnected = { ...pad(), index: 1 }
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null, reconnected] })
    reconnected.axes[1] = -1
    input.poll(1 / 60)
    expect(input.connected).toBe(true)
    expect(input.state().forward).toBe(true)
  })

  it('usa los botones que haya elegido el jugador', () => {
    input = new GamepadInput(0, sanitizePadBindings({ jump: 'Pad1', sprint: 'Pad0', attack: 'Pad3', use: 'Pad5', eat: 'Pad2', inventory: 'Pad9', drop: 'Pad13' }))
    fake.buttons[1] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect(input.state().jump).toBe(true)
    expect(input.attackHeld).toBe(false)

    fake.buttons[1] = { pressed: false, value: 0 }
    fake.buttons[3] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect(input.state().jump).toBe(false)
    expect(input.attackHeld).toBe(true)
    expect(input.useHeld).toBe(false)

    // Un gatillo con recorrido también vale como botón (por ejemplo, correr en RT).
    input.bindings = sanitizePadBindings({ sprint: 'Pad7' })
    fake.buttons[3] = { pressed: false, value: 0 }
    fake.buttons[7] = { pressed: false, value: 0.8 }
    input.poll(1 / 60)
    expect(input.state().sprint).toBe(true)
  })

  it('un botón asignado deja de cambiar de casilla', () => {
    input = new GamepadInput(0, sanitizePadBindings({ attack: 'Pad4' }))
    fake.buttons[4] = { pressed: true, value: 1 }
    input.poll(1 / 60)
    expect(input.takeWheel()).toBe(0)
    expect(input.attackHeld).toBe(true)
  })
})

describe('asignaciones de mando', () => {
  it('solo acepta botones y acciones de mando, sin repetir ninguno', () => {
    const base = sanitizePadBindings(null)
    expect(base.jump).toBe(PAD.jump)
    expect(base.recipes).toBe('')
    // Dos acciones con el mismo botón: se lo queda la primera.
    const dup = sanitizePadBindings({ ...base, eat: base.jump })
    expect(dup.jump).toBe(PAD.jump)
    expect(dup.eat).toBe('')
    // Reasignar quita el botón a la acción que lo tuviera.
    expect(rebind(base, 'jump', 'Pad1').use).toBe('')
    // Las acciones de teclado no se pueden asignar a un mando.
    expect(sanitizePadBindings({ recipes: 'Pad10' }).recipes).toBe('')
  })

  it('hay una configuración por cada uno de los cuatro mandos', () => {
    const list = sanitizePadBindingsList([{ jump: 'Pad1' }])
    expect(list).toHaveLength(4)
    expect(list[0]!.jump).toBe('Pad1')
    expect(list[1]!.jump).toBe(PAD.jump)
    expect(sanitizePadBindingsList('roto')).toHaveLength(4)
  })
})
