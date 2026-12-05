import type { PlayerInput } from '../sim/player'
import { anyOf, type Bindings } from './bindings'

/** Códigos de pulsación del mando: `Pad0` es A, `Pad1` B… Igual que las teclas, se pueden asignar. */
export const PAD = {
  jump: 'Pad0',
  use: 'Pad1',
  attack: 'Pad2',
  eat: 'Pad3',
  prev: 'Pad4',
  next: 'Pad5',
  sprint: 'Pad6',
  altAttack: 'Pad7',
  pause: 'Pad8',
  inventory: 'Pad9',
  dpadUp: 'Pad12',
  dpadDown: 'Pad13',
  dpadLeft: 'Pad14',
  dpadRight: 'Pad15',
} as const

/**
 * Las acciones de un mando, con los mismos códigos que usa `Input` para las teclas. El movimiento y la mirada van
 * por los ejes y no por estos códigos, pero las acciones de un tick (saltar, usar, golpear, comer, inventario,
 * tirar y cambiar de casilla) sí.
 */
export const GAMEPAD_BINDINGS: Bindings = {
  forward: '',
  back: '',
  left: '',
  right: '',
  jump: PAD.jump,
  sprint: PAD.sprint,
  attack: `${PAD.attack}|${PAD.altAttack}`,
  use: PAD.use,
  eat: PAD.eat,
  inventory: PAD.inventory,
  inventoryCamera: '',
  recipes: '',
  drop: PAD.dpadDown,
}

/** Zona muerta radial: por debajo no se mueve ni gira; después se reescala para que no salte. */
const DEADZONE = 0.2
const LOOK_SPEED = 2.4
const PITCH_SPEED = 1.8
const MOVE_THRESHOLD = 0.35

const axis = (value: number) => {
  const magnitude = Math.abs(value)
  if (magnitude < DEADZONE) return 0
  const scaled = (magnitude - DEADZONE) / (1 - DEADZONE)
  return Math.sign(value) * scaled
}

/**
 * Un mando de la Gamepad API como fuente de input de un jugador. Se sondea una vez por frame (no por tick): `poll`
 * lee el snapshot, detecta flancos y acumula la mirada; `state`/`takePresses`/`takeWheel` los consume el paso fijo.
 *
 * La API no avisa de los botones: hay que leer `navigator.getGamepads()` cada frame. El índice es el del mando y se
 * conserva; si se desconecta, el jugador se queda quieto y `connected` pasa a false, sin borrar su slot.
 */
export class GamepadInput {
  private down = new Set<string>()
  private presses = new Set<string>()
  private taken = new Set<string>()
  private wheel = 0
  private look = { dx: 0, dy: 0 }
  private move = { forward: false, back: false, left: false, right: false, sprint: false, jump: false }
  connected = false
  /** Índice del mando ahora mismo: puede cambiar si se reconecta en otro hueco. */
  private activeIndex: number
  /** Identidad del mando para recuperarlo tras una reconexión. */
  private padId: string | null = null

  private readonly onGamepad = (event: GamepadEvent) => {
    if (event.type === 'gamepadconnected' && (event.gamepad.index === this.activeIndex || event.gamepad.id === this.padId)) {
      this.activeIndex = event.gamepad.index
      this.padId = event.gamepad.id
      this.connected = true
    } else if (event.type === 'gamepaddisconnected' && event.gamepad.index === this.activeIndex) {
      this.connected = false
    }
  }

  constructor(
    readonly index: number,
    readonly bindings: Bindings = GAMEPAD_BINDINGS,
  ) {
    this.activeIndex = index
    window.addEventListener('gamepadconnected', this.onGamepad)
    window.addEventListener('gamepaddisconnected', this.onGamepad)
  }

  destroy() {
    window.removeEventListener('gamepadconnected', this.onGamepad)
    window.removeEventListener('gamepaddisconnected', this.onGamepad)
  }

  /** Lee el mando y acumula la mirada de este frame. `dt` en segundos. */
  poll(dt: number) {
    const pads = navigator.getGamepads?.() ?? []
    let pad = pads[this.activeIndex]
    // Si se reconectó en otro hueco, se recupera por su identidad.
    if ((!pad || !pad.connected) && this.padId) {
      const found = pads.find((candidate) => candidate?.connected && candidate.id === this.padId)
      if (found) {
        this.activeIndex = found.index
        pad = found
      }
    }
    if (!pad || !pad.connected) {
      this.connected = false
      this.down.clear()
      this.presses.clear()
      this.wheel = 0
      this.look.dx = this.look.dy = 0
      this.move = { forward: false, back: false, left: false, right: false, sprint: false, jump: false }
      return
    }
    this.connected = true
    this.padId = pad.id

    const next = new Set<string>()
    pad.buttons.forEach((button, i) => {
      if (i > 15) return
      if (!button.pressed) return
      const code = `Pad${i}`
      next.add(code)
      if (!this.down.has(code)) this.presses.add(code)
      // LB/RB (y el D-pad izquierda/derecha) cambian de casilla de la hotbar.
      if ((i === 4 || i === 14) && !this.down.has(code)) this.wheel -= 1
      if ((i === 5 || i === 15) && !this.down.has(code)) this.wheel += 1
    })
    this.down = next

    const x = axis(pad.axes[0] ?? 0)
    const y = axis(pad.axes[1] ?? 0)
    const lookX = axis(pad.axes[2] ?? 0)
    const lookY = axis(pad.axes[3] ?? 0)
    this.move = {
      forward: y < -MOVE_THRESHOLD,
      back: y > MOVE_THRESHOLD,
      left: x < -MOVE_THRESHOLD,
      right: x > MOVE_THRESHOLD,
      // Los gatillos son botones con valor; LT (6) corre.
      sprint: (pad.buttons[6]?.value ?? 0) > 0.5,
      jump: pad.buttons[0]?.pressed ?? false,
    }
    // Stick derecho: la mirada se acumula por frame, como el ratón.
    this.look.dx += -lookX * LOOK_SPEED * dt
    this.look.dy += -lookY * PITCH_SPEED * dt
  }

  state(): PlayerInput {
    return {
      forward: this.move.forward,
      back: this.move.back,
      left: this.move.left,
      right: this.move.right,
      sprint: this.move.sprint,
      jump: this.move.jump,
      block: false,
    }
  }

  /** La mirada acumulada desde la última llamada (radianes de yaw y pitch). */
  takeLook(): { dx: number; dy: number } {
    const look = { ...this.look }
    this.look.dx = this.look.dy = 0
    return look
  }

  /** Pulsaciones de botón desde la última llamada, con los mismos códigos que las teclas. */
  takePresses(): ReadonlySet<string> {
    ;[this.presses, this.taken] = [this.taken, this.presses]
    this.presses.clear()
    return this.taken
  }

  /** LB/RB y el D-pad horizontal, como pasos de rueda para cambiar de casilla. */
  takeWheel(): number {
    const steps = this.wheel
    this.wheel = 0
    return steps
  }

  isBindingDown(binding: string) {
    return anyOf(this.down, binding)
  }

  /** El golpe mantenido (X o RT). */
  get attackHeld() {
    return this.down.has(PAD.attack) || this.down.has(PAD.altAttack)
  }

  /** El botón de usar mantenido (B), para abrir estaciones y bloquear. */
  get useHeld() {
    return this.down.has(PAD.use)
  }
}
