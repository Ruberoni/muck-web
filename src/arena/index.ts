import type { DebugApi } from '../debug'
import type { Game } from '../game/Game'
import { ENEMY_DEFS, HEALTH_MAX, HUNGER_MAX, STEP } from '../sim/constants'
import type { ItemId } from '../sim/inventory'
import { isNight } from '../sim/world/daycycle'
import { WATER_LEVEL } from '../sim/world/terrain'
import { ARENA_CONTROLS, parseArenaQuery, type ArenaDef, type ArenaSelection } from './catalog'
import { createArenaPanel } from './panel'

/** Mediodía y medianoche (fase del día). */
const NOON = 0.3
const MIDNIGHT = 0.82

/** El equipo fijo de la arena: espada, armadura de hierro completa y pico para la coraza del Coloso. */
const KIT: readonly ItemId[] = ['iron_sword', 'iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots', 'iron_pickaxe']

/** Pone el equipo en el inventario y se lo equipa. La espada queda en la mano. */
function giveKit(game: Game) {
  const inv = game.slot.inventory
  for (const item of KIT) inv.add(item, 1)
  for (const item of ['iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots'] as const) {
    const slot = inv.slots.indexOf(item)
    if (slot >= 0) inv.equip(slot)
  }
  const sword = inv.slots.indexOf('iron_sword')
  if (sword >= 0) inv.select(sword)
}

/**
 * Pone al enemigo a su distancia, hacia donde haya más suelo seco, y gira al jugador hacia él. Si ya hay uno vivo
 * lo recoloca en vez de crear otro. Devuelve su id.
 */
function place(game: Game, debug: DebugApi, arena: ArenaDef, current: number | null): number {
  const { island } = game.sim
  const { pos, yaw } = game.slot.player
  const distance = arena.distance
  let best = { x: pos.x - Math.sin(yaw) * distance, z: pos.z - Math.cos(yaw) * distance, low: -Infinity }
  for (let i = 0; i < 16; i++) {
    const angle = yaw + (i * Math.PI * 2) / 16
    const fx = -Math.sin(angle)
    const fz = -Math.cos(angle)
    // Lo más bajo del camino hasta él: así no queda detrás de un lago.
    let low = Infinity
    for (let d = 2; d <= distance; d += 1.5) low = Math.min(low, island.heightAt(pos.x + fx * d, pos.z + fz * d))
    if (low > best.low) best = { x: pos.x + fx * distance, z: pos.z + fz * distance, low }
  }
  if (best.low <= WATER_LEVEL) console.warn('arena: no hay suelo seco alrededor; el enemigo sale igual')

  const existing = current === null ? undefined : game.sim.enemies.list.find((e) => e.id === current && e.alive)
  const id = existing ? existing.id : (debug.spawnEnemy(best.x, best.z, arena.type) as number)
  if (existing) {
    existing.pos.x = best.x
    existing.pos.z = best.z
    existing.prev.x = best.x
    existing.prev.z = best.z
    existing.home.x = best.x
    existing.home.z = best.z
  }
  debug.teleport(pos.x, pos.z, Math.atan2(-(best.x - pos.x), -(best.z - pos.z)))
  return id
}

/**
 * Arena de desarrollo (`?arena=<id>&modo=vanilla|inmortal`): una partida sola, de día, con un enemigo delante.
 * `vanilla` juega con las reglas normales y el equipo de hierro; `inmortal` no quita vida, no da hambre y silencia
 * la IA (los ataques se disparan a mano). El panel y las teclas se explican solos en pantalla.
 */
export function installArena(game: Game, debug: DebugApi, selection: ArenaSelection) {
  const { arena, mode } = selection
  // Solo en esta página de desarrollo: el enemigo guarda las distancias para que se le vea entero.
  if (arena.keep) ENEMY_DEFS[arena.type].keep = arena.keep
  void game.playSolo('normal')
  debug.setPhase(NOON)

  let immortal = mode === 'inmortal'
  let quiet = mode === 'inmortal'
  const practice = () => {
    game.sim.setPractice({
      invulnerable: immortal,
      noHunger: immortal,
      quietSpecials: quiet,
    })
    if (immortal) debug.setVitals({ health: HEALTH_MAX, hunger: HUNGER_MAX })
  }
  practice()
  giveKit(game)

  let enemyId: number | null = place(game, debug, arena, null)
  const current = () => {
    const id = enemyId
    return id === null ? undefined : game.sim.enemies.list.find((e) => e.id === id && e.alive)
  }
  const ensure = () => {
    if (!current()) enemyId = place(game, debug, arena, enemyId)
    return enemyId!
  }

  const panel = createArenaPanel(game, arena, mode, () => enemyId)
  const previousEvents = game.onEvents
  game.onEvents = (events) => {
    previousEvents?.(events)
    panel.push(events)
  }

  let paused = false
  let speed = 1
  const applyTime = () => {
    game.timeScale = paused ? 0 : speed
  }

  window.addEventListener('keydown', (ev) => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return
    const id = current()
    switch (ev.code) {
      case ARENA_CONTROLS.respawn:
        enemyId = place(game, debug, arena, enemyId)
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.night:
        debug.setPhase(isNight(game.sim.clock.phase) ? NOON : MIDNIGHT)
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.clear:
        if (!arena.clear) return
        for (const spot of game.sim.enemies.calmAll()) game.smokeView.puff(spot.x, spot.z)
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.fury:
        if (!id) return
        if (arena.fury && ENEMY_DEFS[arena.type].fury) {
          // Calmado: se le deja justo encima de su furia y un golpecito lo enfurece, como en el juego (con su aviso).
          if (id.hp <= id.maxHp * ENEMY_DEFS[arena.type].fury!.below) id.hp = id.maxHp
          else {
            id.hp = id.maxHp * ENEMY_DEFS[arena.type].fury!.below + 1
            game.sim.enemies.hit(id, 2, id.pos, game.slot.id)
          }
        } else if (arena.shell && ENEMY_DEFS[arena.type].shell) {
          if (id.shell <= 0) id.shell = ENEMY_DEFS[arena.type].shell!
          else game.sim.enemies.hit(id, ENEMY_DEFS[arena.type].shell!, id.pos, game.slot.id, 'normal', 'pickaxe')
        }
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.immortal:
        immortal = !immortal
        practice()
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.ai:
        quiet = !quiet
        practice()
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.slow:
        speed = speed === 1 ? 0.25 : 1
        applyTime()
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.pause:
        paused = !paused
        applyTime()
        panel.flash(ev.code)
        return
      case ARENA_CONTROLS.tick:
        if (paused) game.advance(STEP)
        else {
          speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1
          applyTime()
        }
        panel.flash(ev.code)
        return
    }
    const attack = arena.attacks.find((a) => a.code === ev.code)
    if (!attack) return
    const target = ensure()
    const ok = attack.special ? debug.special(target, attack.special) : game.sim.enemies.forceAttack(target)
    if (ok) panel.flash(ev.code)
    panel.refresh()
  })
}

/** Punto de entrada de `main.ts`: mira la URL y monta la arena si toca. */
export function installArenaFromQuery(game: Game, debug: DebugApi, params: URLSearchParams) {
  const selection = parseArenaQuery(params)
  if (selection) installArena(game, debug, selection)
}
