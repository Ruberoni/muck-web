// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamepadInput, PAD } from './gamepad'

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
})
