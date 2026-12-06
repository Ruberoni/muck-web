import type { PlayerInput } from '../sim/player'
import { anyOf, BINDABLE_ACTIONS, binds, codesOf, type BindableAction, type Bindings } from './bindings'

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
 * Las acciones que se pueden reasignar en un mando. El movimiento va por los ejes y la mirada por el stick derecho,
 * así que no son botones; los menús y el inventario conservan sus botones fijos (A/B en el inventario, D-pad para
 * moverse por él) porque se usan a la vez que se navega por una pantalla.
 */
export const PAD_ACTIONS = ['jump', 'sprint', 'attack', 'use', 'eat', 'inventory', 'drop'] as const satisfies readonly BindableAction[]

export type PadAction = (typeof PAD_ACTIONS)[number]

/**
 * Las acciones de un mando, con los mismos códigos que usa `Input` para las teclas. El movimiento y la mirada van
 * por los ejes y no por estos códigos, pero las acciones de un tick (saltar, usar, golpear, comer, inventario,
 * tirar y cambiar de casilla) sí.
 */
export const DEFAULT_PAD_BINDINGS: Bindings = {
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

/** Alias histórico: es el mando de siempre, y también el punto de partida de cada jugador. */
export const GAMEPAD_BINDINGS = DEFAULT_PAD_BINDINGS

/** Cuántos jugadores locales pueden tener su propia configuración de mando. */
export const PAD_CONFIGS = 4

/**
 * Asignaciones de mando válidas desde lo guardado. Igual que `sanitizeBindings`, pero solo acepta las acciones que
 * existen en un mando: las de teclado (recetas, mirar con el inventario…) se quedan sin código. Las que no sean una
 * cadena vuelven al valor por defecto, y dos botones no pueden quedar en dos acciones a la vez.
 */
export function sanitizePadBindings(raw: unknown): Bindings {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const out = {} as Bindings
  const used = new Set<string>()
  for (const action of BINDABLE_ACTIONS) {
    const editable = (PAD_ACTIONS as readonly BindableAction[]).includes(action)
    const stored = editable && typeof src[action] === 'string' ? (src[action] as string) : DEFAULT_PAD_BINDINGS[action]
    const codes = codesOf(stored)
    const free = codes.filter((code) => !used.has(code))
    for (const code of free) used.add(code)
    out[action] = free.join('|')
  }
  return out
}

/** Una configuración por jugador (4 como máximo). Lo que falte o esté roto vuelve a los mandos de siempre. */
export function sanitizePadBindingsList(raw: unknown): Bindings[] {
  const list = Array.isArray(raw) ? raw : []
  return Array.from({ length: PAD_CONFIGS }, (_, i) => sanitizePadBindings(list[i]))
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
  private move = { forward: false, back: false, left: false, right: false }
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
    public bindings: Bindings = DEFAULT_PAD_BINDINGS,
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
      this.move = { forward: false, back: false, left: false, right: false }
      return
    }
    this.connected = true
    this.padId = pad.id

    // Los gatillos pueden tener `pressed: false` con recorrido: a partir de medio recorrido ya cuentan como pulsados.
    const held = (button: GamepadButton) => button.pressed || button.value > 0.5
    const next = new Set<string>()
    pad.buttons.forEach((button, i) => {
      if (i > 15 || !held(button)) return
      const code = `Pad${i}`
      next.add(code)
      if (this.down.has(code)) return
      this.presses.add(code)
      // LB/RB (y el D-pad izquierda/derecha) cambian de casilla, salvo que el jugador los haya asignado a otra acción.
      if (this.isBound(code)) return
      if (i === 4 || i === 14) this.wheel -= 1
      if (i === 5 || i === 15) this.wheel += 1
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
    }
    // Stick derecho: la mirada se acumula por frame, como el ratón.
    this.look.dx += -lookX * LOOK_SPEED * dt
    this.look.dy += -lookY * PITCH_SPEED * dt
  }

  /** Si el botón está asignado a alguna acción (LB/RB dejan de cambiar de casilla cuando se usan para otra cosa). */
  private isBound(code: string): boolean {
    for (const action of BINDABLE_ACTIONS) if (binds(this.bindings[action], code)) return true
    return false
  }

  state(): PlayerInput {
    return {
      forward: this.move.forward,
      back: this.move.back,
      left: this.move.left,
      right: this.move.right,
      sprint: this.isBindingDown(this.bindings.sprint),
      jump: this.isBindingDown(this.bindings.jump),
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

  /** El golpe mantenido, según la asignación del jugador (por defecto X o RT). */
  get attackHeld() {
    return this.isBindingDown(this.bindings.attack)
  }

  /** El botón de usar mantenido, para abrir estaciones y bloquear. */
  get useHeld() {
    return this.isBindingDown(this.bindings.use)
  }
}
