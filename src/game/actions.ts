import type { ActionData } from '../sim/commands'
import { CONSUMABLE_DEFS, PROP_DEFS } from '../sim/constants'
import type { Target } from '../sim/interaction'
import { cycleSlot, SLOT_COUNT, type ItemId } from '../sim/inventory'
import { placeableOf } from '../sim/structures'
import { anyOf, codesOf, DEFAULT_BINDINGS, type Bindings } from './bindings'
import { withCtrl } from './input'

/** Si lo que se lleva en la mano se come. */
export const holdsFood = (item: ItemId | null | undefined) => !!item && CONSUMABLE_DEFS[item] !== undefined

/** Si el objetivo es una planta que se recoge (bayas, hierba curativa, menta): no se golpea, se recoge. */
export const harvestable = (target: Target | null | undefined): boolean =>
  !!target && target.kind !== 'enemy' && PROP_DEFS[target.kind].harvest !== undefined

/** Qué se quiere ver al abrir la pantalla de inventario. */
export type InventoryFocus = 'slots' | 'recipes'

/** Lo que hace la tecla de interactuar en este paso. */
export interface InteractStep {
  /** Se mantiene la tecla de interactuar. */
  held: boolean
  /** Se ha pulsado en este paso (no vale mantenerla: recoger es una unidad por pulsación). */
  pressed: boolean
  /** Se apunta a una planta de recoger. */
  harvest: boolean
  /** Hay una construcción o estación cercana con la que hacer algo (faro, tótem, avión, fogata...). */
  usable: boolean
  /** Hay una estación delante que se abriría con la pulsación. */
  station: boolean
  /** La estación ya se ha abierto con esta pulsación: no se manda además el uso. */
  openedStation?: boolean
  /** Lleva escudo. */
  shield: boolean
  /** Lleva comida en la mano. */
  food: boolean
}

export interface InteractActions {
  /** Mantener el uso de la simulación: recoger plantas y usar construcciones. */
  use: boolean
  /** Mantener el escudo. */
  block: boolean
  /** Pulsar para comer (solo si no hay nada con lo que interactuar). */
  eat: boolean
}

/**
 * Reparte la tecla de interactuar (el clic derecho): primero recoger o usar (lo decide la simulación con lo que se
 * tiene delante), luego abrir la estación (lo hace `Game` antes de llamar aquí) y, si no hay nada, el escudo o la
 * comida. Comer gana al escudo cuando se lleva comida en la mano.
 */
export function interactActions(k: InteractStep): InteractActions {
  const interacting = k.harvest || k.usable || k.station
  return {
    // También en la pulsación suelta: un clic muy rápido entre dos pasos no debe perder la recogida.
    use: (k.held || k.pressed) && !k.openedStation,
    block: k.held && k.shield && !k.food && !interacting,
    eat: k.pressed && k.food && !interacting,
  }
}

/** Lo que hace falta saber de un paso para traducir sus pulsaciones en acciones (sin DOM ni Game). */
export interface KeyStep {
  /** Teclas pulsadas en el paso (por e.code, más los pseudo-códigos del ratón). */
  presses: ReadonlySet<string>
  /** Pasos de rueda (positivo hacia abajo). */
  wheel: number
  /** La casilla elegida y lo que hay en cada una. */
  selected: number
  slots: readonly (ItemId | null)[]
  /** Si el clic golpea (no lo hace con `attackOverride` de debug, que golpea manteniendo). */
  clickSwings: boolean
  /** Teclas asignadas; sin ellas, las de siempre. */
  bindings?: Bindings
}

/**
 * Acciones de las pulsaciones de un paso, detrás de las ya encoladas (`queued`, de `__debug` o de la pantalla de
 * inventario). Los números y la rueda eligen casilla. Lo asignado a golpear coloca lo que queda en la mano si es
 * colocable (la fogata) y, si no, golpea. Lo asignado a tirar suelta uno de lo que haya en la mano (con Ctrl, todo).
 * Devuelve también si se pide abrir la pantalla de inventario: su tecla, en las casillas, o la de recetas, en las
 * recetas (null, si no). Fabricar se hace desde la pantalla. Interactuar (el clic derecho) va aparte, en
 * `interactActions`: no abre la pantalla ni come por su cuenta.
 */
export function stepActions(queued: readonly ActionData[], k: KeyStep): { actions: ActionData[]; inventory: InventoryFocus | null } {
  const b = k.bindings ?? DEFAULT_BINDINGS
  const actions = [...queued]
  // La casilla que quedará elegida y lo que habrá en cada una tras las acciones encoladas (fabricar no se tiene en
  // cuenta: lo fabricado solo llega a la mano si cae justo en la casilla elegida, que estaba vacía).
  let selected = k.selected
  const slots = [...k.slots]
  for (const action of actions) {
    if (action.kind === 'select') selected = action.slot
    else if (action.kind === 'move') [slots[action.from], slots[action.to]] = [slots[action.to], slots[action.from]]
  }
  for (let i = 0; i < SLOT_COUNT; i++) {
    if (!k.presses.has(`Digit${i + 1}`)) continue
    actions.push({ kind: 'select', slot: i })
    selected = i
  }
  if (k.wheel) {
    selected = cycleSlot(selected, k.wheel)
    actions.push({ kind: 'select', slot: selected })
  }
  if (anyOf(k.presses, b.attack)) {
    if (placeableOf(slots[selected])) actions.push({ kind: 'place' })
    else if (k.clickSwings) actions.push({ kind: 'swing' })
  }
  if (anyOf(k.presses, b.eat)) actions.push({ kind: 'eat' })
  if (anyOf(k.presses, b.drop) && slots[selected]) {
    const all = codesOf(b.drop).some((code) => k.presses.has(withCtrl(code)))
    actions.push({ kind: 'drop', slot: selected, all })
  }
  const inventory = anyOf(k.presses, b.recipes) ? 'recipes' : anyOf(k.presses, b.inventory) ? 'slots' : null
  return { actions, inventory }
}
