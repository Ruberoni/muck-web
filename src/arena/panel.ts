import { maxHealthOf } from '../sim/boosts'
import { ENEMY_DEFS, HUNGER_MAX, SPECIAL_ATTACK_STATS, STEP } from '../sim/constants'
import type { SimEvent } from '../sim/events'
import { armorReduce } from '../sim/equipment'
import type { Game } from '../game/Game'
import { ARENA_CONTROLS, type ArenaDef, type ArenaMode } from './catalog'

/** Lo que se acumula mientras se juega: el panel lo enseña, no decide nada. */
interface DamageLog {
  taken: number
  blocked: number
  hits: number
  attacks: number
  enemyHits: number
  last: string | null
}

export interface ArenaPanel {
  /** Guarda los eventos para la lista de abajo; no toca el DOM (llegan a 20 Hz). */
  push(events: readonly SimEvent[]): void
  /** Repinta el estado con lo que hay ahora en la simulación. */
  refresh(): void
  /** Marca una tecla como pulsada un momento. */
  flash(code: string): void
}

const f1 = (value: number) => value.toFixed(1)
const f2 = (value: number) => value.toFixed(2)

const keyLabel = (code: string) => {
  if (code === 'BracketRight') return ']'
  if (code === 'BracketLeft') return '['
  return code.replace(/^Key/, '')
}

const CHARGE_LABELS: Readonly<Record<string, string>> = {
  idle: 'quieto',
  crouch: 'agachado (aviso)',
  rush: 'embistiendo',
  dazed: 'aturdido',
  aim: 'apuntando',
  throw: 'acabando el lanzamiento',
}

const HAZARD_LABELS: Readonly<Record<string, string>> = {
  stomp: 'pisotón',
  rock: 'roca',
  fire: 'fuego',
  lava: 'lava',
  meteor: 'meteorito',
  light: 'luz',
  crystal: 'cristal',
}

/** Texto de un evento para la lista; null para los que no cuentan nada en la arena. */
function describe(e: SimEvent, enemyId: number | null): string | null {
  switch (e.type) {
    case 'enemySpawn':
      return `Aparece ${ENEMY_DEFS[e.enemy].name} (#${e.id})`
    case 'enemySpecial':
      return `Ataque de jefe: ${SPECIAL_ATTACK_STATS[e.attack].name}`
    case 'enemyCharge':
      return `Estado de carga: ${CHARGE_LABELS[e.state] ?? e.state}`
    case 'enemySwing':
      return e.id === enemyId ? 'El enemigo empieza el golpe' : null
    case 'enemyAttack':
      return e.id === enemyId ? '¡Golpe del enemigo!' : null
    case 'enemyHit':
      return e.id === enemyId ? `Golpe al enemigo: le quedan ${e.hp} de vida` : null
    case 'enemyDied':
      return e.id === enemyId ? 'El enemigo ha muerto (R lo vuelve a poner)' : null
    case 'enemyFury':
      return e.id === enemyId ? 'El enemigo se enfurece' : null
    case 'shellBroken':
      return e.id === enemyId ? 'La coraza se ha roto' : null
    case 'hazardAdded':
      return `Peligro: ${HAZARD_LABELS[e.hazard.look] ?? e.hazard.look} · ${e.hazard.damage} daño`
    case 'projectileThrown':
      return `Proyectil: ${e.kind} · ${e.id}`
    case 'projectileHit':
      return `Proyectil #${e.id} termina (${String(e.end)})`
    case 'playerHurt':
      return `Daño recibido: ${e.dmg}${e.blocked ? ` (+${e.blocked} bloqueado)` : ''}${e.ignited ? ' · fuego' : ''}`
    case 'playerDied':
      return 'El jugador ha muerto'
    case 'playerRespawn':
      return 'El jugador reaparece'
    case 'mobsCalmed':
      return `Mobs calmados: ${e.spots.length}`
    default:
      return null
  }
}

/**
 * Panel de la arena: estado del jugador y del enemigo, avisos de los ataques, daño acumulado, peligros y los
 * últimos eventos. Se repinta cada poco; los eventos se apuntan al presentarlos, para no perder ninguno.
 */
export function createArenaPanel(game: Game, arena: ArenaDef, mode: ArenaMode, enemyId: () => number | null): ArenaPanel {
  document.getElementById('arena-style')?.remove()
  const style = document.createElement('style')
  style.id = 'arena-style'
  style.textContent = `
    .arena { position: fixed; top: 56px; left: 12px; z-index: 50; pointer-events: none; width: min(560px, calc(100vw - 24px));
      padding: 10px 14px; border-radius: 10px; background: rgb(0 0 0 / 0.62); color: #fff;
      font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; text-align: left; }
    .arena-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
    .arena-head b { font: 600 14px/1.4 system-ui, sans-serif; }
    .arena-mode { padding: 1px 7px; border-radius: 999px; background: #2b6; color: #041; font: 600 10px/1.6 system-ui, sans-serif; }
    .arena-mode.vanilla { background: #fb3; color: #210; }
    .arena-note { color: #cbd; margin-bottom: 6px; }
    .arena-cols { display: grid; grid-template-columns: 1.35fr 1fr; gap: 12px; }
    .arena h4 { margin: 7px 0 1px; color: #9cf; font: 600 10px/1.5 system-ui, sans-serif; text-transform: uppercase; letter-spacing: .04em; }
    .arena pre { margin: 0; white-space: pre-wrap; font: inherit; color: #e8eef5; }
    .arena .dim { color: #9aa8b5; }
    .arena .hot { color: #ffd76a; }
    .arena-keys { border-left: 1px solid rgb(255 255 255 / 0.14); padding-left: 12px; }
    .arena-keys div { margin: 1px 0; }
    .arena-key kbd, .arena-keys kbd { display: inline-block; min-width: 1.4em; text-align: center; margin-right: 5px; border-radius: 4px;
      background: #fff; color: #222; font: 600 10px/1.6 system-ui, sans-serif; }
    .arena-key.on, .arena-keys div.on { color: #ffd76a; }
    .arena-keys div.on kbd { background: #ffd76a; }
  `
  document.head.append(style)

  const panel = document.createElement('div')
  panel.className = 'arena'
  const keys = [
    ...arena.attacks.map((attack) => `<div data-key="${attack.code}"><kbd>${keyLabel(attack.code)}</kbd> ${attack.label}</div>`),
    `<div data-key="${ARENA_CONTROLS.respawn}"><kbd>${keyLabel(ARENA_CONTROLS.respawn)}</kbd> Recolocar enemigo</div>`,
    `<div data-key="${ARENA_CONTROLS.night}"><kbd>${keyLabel(ARENA_CONTROLS.night)}</kbd> Día / noche</div>`,
    arena.clear ? `<div data-key="${ARENA_CONTROLS.clear}"><kbd>${keyLabel(ARENA_CONTROLS.clear)}</kbd> ${arena.clear}</div>` : '',
    arena.fury ? `<div data-key="${ARENA_CONTROLS.fury}"><kbd>${keyLabel(ARENA_CONTROLS.fury)}</kbd> ${arena.fury}</div>` : '',
    arena.shell ? `<div data-key="${ARENA_CONTROLS.fury}"><kbd>${keyLabel(ARENA_CONTROLS.fury)}</kbd> ${arena.shell}</div>` : '',
    `<div data-key="${ARENA_CONTROLS.immortal}"><kbd>${keyLabel(ARENA_CONTROLS.immortal)}</kbd> Invulnerable / normal</div>`,
    `<div data-key="${ARENA_CONTROLS.ai}"><kbd>${keyLabel(ARENA_CONTROLS.ai)}</kbd> IA automática / silenciada</div>`,
    `<div data-key="${ARENA_CONTROLS.slow}"><kbd>${keyLabel(ARENA_CONTROLS.slow)}</kbd> Cámara lenta</div>`,
    `<div data-key="${ARENA_CONTROLS.pause}"><kbd>${keyLabel(ARENA_CONTROLS.pause)}</kbd> Pausa</div>`,
    `<div data-key="${ARENA_CONTROLS.tick}"><kbd>]</kbd> Un tick (en pausa) / velocidad</div>`,
  ].join('')
  panel.innerHTML = `
    <div class="arena-head"><b>Arena · ${arena.name}</b><span class="arena-mode ${mode}">${mode}</span><span class="dim">#${arena.id}</span></div>
    <div class="arena-note">${arena.note}</div>
    <div class="arena-cols">
      <div>
        <h4>Jugador</h4><pre data-player>—</pre>
        <h4>Enemigo</h4><pre data-enemy>—</pre>
        <h4>Avisos</h4><pre data-warnings>—</pre>
        <h4>Daño</h4><pre data-damage>—</pre>
        <h4>Peligros y proyectiles</h4><pre data-hazards>—</pre>
        <h4>Eventos</h4><pre data-events>—</pre>
      </div>
      <div class="arena-keys">
        <h4>Teclas</h4>${keys}
      </div>
    </div>`
  document.body.append(panel)

  const el = <T extends HTMLElement>(name: string) => panel.querySelector<T>(`[data-${name}]`)!
  const playerEl = el<HTMLPreElement>('player')
  const enemyEl = el<HTMLPreElement>('enemy')
  const warningsEl = el<HTMLPreElement>('warnings')
  const damageEl = el<HTMLPreElement>('damage')
  const hazardsEl = el<HTMLPreElement>('hazards')
  const eventsEl = el<HTMLPreElement>('events')

  const damage: DamageLog = { taken: 0, blocked: 0, hits: 0, attacks: 0, enemyHits: 0, last: null }
  const log: string[] = []
  const MAX_LOG = 7

  const refresh = () => {
    const { sim, slot } = game
    const player = slot.player
    const inv = slot.inventory
    const maxHp = maxHealthOf(player.boosts)
    const owned = Object.values(inv.equipped).filter((item) => item !== null).length
    const practice = sim.practice
    playerEl.textContent = [
      `Vida       ${Math.round(player.health)} / ${maxHp}`,
      `Hambre     ${Math.round(player.hunger)} / ${HUNGER_MAX}`,
      `Armadura   ${Math.round(armorReduce(inv.equipped) * 100)} % · ${owned} piezas`,
      `Estado     ${player.grounded ? 'en el suelo' : 'en el aire'}${player.inWater ? ' · mojado' : ''}${player.exhausted ? ' · agotado' : ''}`,
      `Fuego      ${player.burnLeft > 0 ? `${f1(player.burnLeft)} s` : 'no'} · aturdimiento ${player.slowLeft > 0 ? `${f1(player.slowLeft)} s` : 'no'}`,
      `Prácticas  ${practice.invulnerable ? 'invulnerable' : 'normal'} · IA ${practice.quietSpecials ? 'silenciada' : 'automática'}`,
    ].join('\n')

    const e = enemyId() === null ? undefined : sim.enemies.list.find((enemy) => enemy.id === enemyId() && enemy.alive)
    if (!e) {
      enemyEl.textContent = '— (muerto: R lo vuelve a poner)'
    } else {
      const def = ENEMY_DEFS[e.type]
      const distance = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z)
      const s = e.special
      const lines = [
        `${def.name} (#${e.id})`,
        `Vida       ${Math.round(e.hp)} / ${e.maxHp} (${Math.round((e.hp / e.maxHp) * 100)} %)`,
        `Distancia  ${f1(distance)} m · objetivo ${e.target ?? '—'}`,
      ]
      if (s?.id) {
        const stats = SPECIAL_ATTACK_STATS[s.id]
        lines.push(`Ataque     ${stats.name} · ${s.recover ? 'recuperación' : 'aviso'} ${f2(s.time)} s`)
      } else if (e.strike > 0) {
        lines.push(`Ataque     golpe en ${f2(e.strike)} s`)
      } else {
        lines.push(`Ataque     ninguno · siguiente en ${f2(Math.max(0, e.attackCooldown))} s`)
      }
      lines.push(`Espera     ${s ? `${f2(s.gap)} s` : '—'} · carga ${CHARGE_LABELS[e.charge.state] ?? e.charge.state}`)
      if (def.specials) {
        const cooldowns = def.specials
          .map((special) => `${SPECIAL_ATTACK_STATS[special.id].name} ${f1(s?.cooldowns[special.id] ?? 0)} s`)
          .join(' · ')
        lines.push(`Enfriando  ${cooldowns}`)
      }
      if (def.fury) lines.push(`Furia      ${e.hp <= e.maxHp * def.fury.below ? 'SÍ' : 'no'} (≤ ${Math.round(def.fury.below * 100)} %)`)
      if (def.shell) lines.push(`Coraza     ${Math.round(Math.max(0, e.shell))} / ${def.shell}${e.shell <= 0 ? ' · rota' : ''}`)
      enemyEl.textContent = lines.join('\n')
    }

    const warnings: string[] = []
    if (e?.special?.id && !e.special.recover) {
      const stats = SPECIAL_ATTACK_STATS[e.special.id]
      warnings.push(`${stats.name}: en ${f2(e.special.time)} s · ${stats.damage} daño`)
    }
    for (const h of sim.hazards.list) {
      const left = (h.hitTick - sim.tick) * STEP
      if (left <= 0) continue
      warnings.push(`${HAZARD_LABELS[h.look] ?? h.look}: en ${f2(left)} s · ${h.damage} daño${h.burn ? ' + fuego' : ''}`)
    }
    warningsEl.textContent = warnings.length ? warnings.join('\n') : '—'

    damageEl.textContent = [
      `Recibido   ${Math.round(damage.taken)} en ${damage.hits} golpes`,
      `Bloqueado  ${Math.round(damage.blocked)}`,
      `Enemigos   ${damage.attacks} ataques · ${damage.enemyHits} golpes que le diste`,
      `Último     ${damage.last ?? '—'}`,
      game.sim.practice.invulnerable ? 'Modo invulnerable: el daño se anula y la vida no baja.' : '',
    ].filter(Boolean).join('\n')

    const hazards = sim.hazards.list.map((h) => {
      const left = (h.hitTick - sim.tick) * STEP
      const when = left > 0 ? `en ${f2(left)} s` : h.pulse ? `activo ${f2((h.endTick - sim.tick) * STEP)} s` : 'ya'
      return `${HAZARD_LABELS[h.look] ?? h.look} · ${h.damage} daño · r=${f1(h.radius)} m · ${when}${h.burn ? ' · quema' : ''}`
    })
    for (const p of sim.projectiles.list) hazards.push(`proyectil ${p.kind} · ${p.damage} daño · #${p.id}`)
    hazardsEl.textContent = hazards.length ? hazards.join('\n') : '—'

    eventsEl.textContent = log.length ? log.join('\n') : '—'
  }

  const push = (events: readonly SimEvent[]) => {
    const id = enemyId()
    for (const e of events) {
      if (e.type === 'playerHurt') {
        damage.taken += e.dmg
        damage.blocked += e.blocked ?? 0
        damage.hits += 1
        damage.last = `${e.dmg}${e.blocked ? ` (+${e.blocked} bloqueado)` : ''}${e.ignited ? ' · fuego' : ''}`
      } else if (e.type === 'enemyAttack') {
        damage.attacks += 1
      } else if (e.type === 'enemyHit' && e.id === id) {
        damage.enemyHits += 1
      }
      const text = describe(e, id)
      if (!text) continue
      log.unshift(`[${e.tick}] ${text}`)
      if (log.length > MAX_LOG) log.length = MAX_LOG
    }
  }

  let flashTimer: number | null = null
  const flash = (code: string) => {
    const row = panel.querySelector(`[data-key="${code}"]`)
    row?.classList.add('on')
    if (flashTimer !== null) window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => row?.classList.remove('on'), 500)
  }

  refresh()
  window.setInterval(refresh, 150)
  return { push, refresh, flash }
}
