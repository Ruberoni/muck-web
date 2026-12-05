import type { ActionData, Move, PlayerCommands } from '../sim/commands'
import { LOCAL_PLAYER, type PlayerId, type SimEvent } from '../sim/events'
import type { MatchRules } from '../sim/match'
import { Simulation, type PlayerSlot } from '../sim/Simulation'
import { pickIsland } from '../sim/islands'
import type { Island } from '../sim/world/island'

/** Lo que el cliente manda en cada tick; la sesión le pone el número de tick. */
export type MoveInput = Omit<Move, 'tick'>

/**
 * Por donde el cliente (Game) mueve la partida: le pasa sus comandos de cada tick y recibe los eventos.
 * El estado que dibuja lo lee de `sim`. Con un jugador es LocalSession; en red, NetSession (que además marca
 * el ritmo de los ticks y tiene más cosas que dibujar: ver Game).
 */
export interface Session {
  /** En red: la partida es del servidor y `sim` es un espejo. */
  readonly networked: boolean
  readonly sim: Simulation
  /** El jugador de este cliente dentro de `sim`. */
  readonly me: PlayerId
  readonly slot: PlayerSlot
  step(move: MoveInput, actions: readonly ActionData[]): SimEvent[]
  reset(): void
  /** Rendirse. Con un jugador acaba ya (devuelve los eventos); en una sala es un voto. */
  surrender(): SimEvent[]
}

/** Semilla nueva para cada partida: la isla y lo que pasa en ella (enemigos, objetos que caen) varían. */
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]

/** Un jugador, sin servidor: la simulación corre en el mismo hilo y cada comando se aplica al momento. */
export class LocalSession implements Session {
  readonly networked = false
  readonly sim: Simulation
  readonly me = LOCAL_PLAYER
  readonly slot: PlayerSlot

  constructor(seed = randomSeed()) {
    this.sim = new Simulation(seed)
    this.slot = this.sim.addPlayer(this.me)
  }

  step(move: MoveInput, actions: readonly ActionData[]): SimEvent[] {
    const tick = this.sim.tick + 1
    // Las acciones se numeran a continuación de la última aplicada, como hará el cliente en red.
    let seq = this.slot.appliedSeq
    const command = { move: { ...move, tick }, actions: actions.map((action) => ({ ...action, seq: ++seq, tick })) }
    return this.sim.step(new Map([[this.me, command]]))
  }

  reset() {
    this.sim.reset()
  }

  /** Partida nueva con estas reglas, en una isla nueva (al azar, pero jugable). */
  start(rules: MatchRules, island: Island = pickIsland(randomSeed())) {
    this.sim.startMatch(rules, island)
  }

  surrender(): SimEvent[] {
    this.sim.finish('surrendered')
    return this.sim.step(new Map())
  }
}

/**
 * Varios jugadores en la misma pestaña, sin red: todos viven en la misma `Simulation` y cada tick recibe un comando
 * por jugador. El jugador 0 es el principal (teclado y ratón); los demás usan mando. No hay predicción ni espejo:
 * el estado es el de la simulación y punto.
 */
export class LocalMultiSession implements Session {
  readonly networked = false
  readonly sim: Simulation
  readonly me = LOCAL_PLAYER
  readonly slot: PlayerSlot
  /** Los slots en orden de id: el 0 es el principal. */
  readonly slots: readonly PlayerSlot[]

  constructor(count = 2, seed = randomSeed()) {
    this.sim = new Simulation(seed)
    const players = Math.min(4, Math.max(2, Math.round(count)))
    this.slots = Array.from({ length: players }, (_, id) => this.sim.addPlayer(id))
    this.slot = this.slots[0]!
  }

  /** El paso del jugador principal; los demás no se mueven (debug y compatibilidad). */
  step(move: MoveInput, actions: readonly ActionData[]): SimEvent[] {
    return this.stepAll(new Map([[this.me, { move, actions }]]))
  }

  /**
   * Un tick con los comandos de todos los jugadores. Las acciones se numeran por jugador, como en red, para que la
   * simulación las aplique en orden dentro del mismo tick.
   */
  stepAll(commands: ReadonlyMap<PlayerId, { move: MoveInput; actions: readonly ActionData[] }>): SimEvent[] {
    const tick = this.sim.tick + 1
    const stamped = new Map<PlayerId, PlayerCommands>()
    for (const [id, command] of commands) {
      const slot = this.sim.slot(id)
      let seq = slot.appliedSeq
      stamped.set(id, { move: { ...command.move, tick }, actions: command.actions.map((action) => ({ ...action, seq: ++seq, tick })) })
    }
    return this.sim.step(stamped)
  }

  reset() {
    this.sim.reset()
  }

  /** Partida nueva con estas reglas, en una isla nueva (al azar, pero jugable). */
  start(rules: MatchRules, island: Island = pickIsland(randomSeed())) {
    // El reloj y la dificultad se ajustan al número de jugadores de la sesión, no a lo que diga la pantalla.
    // En local el tope de mobs no escala por jugador y se queda en 8: cuatro vistas no dan para 24 a 30 fps.
    this.sim.startMatch({ ...rules, players: this.slots.length, local: true, enemyCap: this.slots.length >= 4 ? 6 : 8 }, island)
  }

  surrender(): SimEvent[] {
    this.sim.finish('surrendered')
    return this.sim.step(new Map())
  }
}
