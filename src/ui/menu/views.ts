import { saveSettings } from '../../game/settings'
import { ACTION_LABELS, bindingLabel, rebind } from '../../game/bindings'
import { DEFAULT_PAD_BINDINGS, PAD, PAD_ACTIONS, type PadAction } from '../../game/gamepad'
import { DIFFICULTIES, DIFFICULTY_DEFS, type Difficulty } from '../../sim/match'
import { createSettingsPanel } from '../settings'
import { allFailed, loadFraction } from '../../game/loadTracker'
import { controlGroups } from './controls'
import { countdownNumber } from './countdown'
import { pickTip } from './tips'
import type { MenuScreens, ScreenView } from './MenuScreens'

export const TAGLINE = 'Sobrevive a la noche en la isla'

/** Lo que se lee bajo cada dificultad. */
export const DIFFICULTY_TEXT: Record<Difficulty, string> = {
  easy: 'Un paseo por la playa… casi.',
  normal: 'La isla no perdona, pero avisa.',
  hard: 'Cada noche huele a colmillos.',
  ultra: 'Ni las bayas están de tu lado.',
}

export const livesText = (lives: number) => (lives === 1 ? '1 vida' : `${lives} vidas`)

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  parent?.appendChild(node)
  return node
}

/** Un botón del menú: `kind` es la variante (`primary`, `small`, `ghost`, `danger`; vacío, el de madera). */
export function button(parent: HTMLElement, text: string, kind: string, onClick: () => void) {
  const b = make('button', kind ? `btn ${kind}` : 'btn', parent)
  b.type = 'button'
  b.textContent = text
  b.addEventListener('click', onClick)
  return b
}

/** El tablón (o la tarjeta) de una pantalla. */
export const panel = () => make('div', '')

/** El logo y, si se quiere, el lema. */
export function logo(parent: HTMLElement, tagline = true) {
  const box = make('div', 'menu-logo', parent)
  make('h1', '', box).textContent = 'muck-web'
  if (tagline) make('p', '', box).textContent = TAGLINE
  return box
}

const BACK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg>'

/** "Volver": cierra la sub-pantalla o vuelve al inicio, como Esc. */
export function backButton(parent: HTMLElement, menu: MenuScreens) {
  const b = make('button', 'menu-back', parent)
  b.type = 'button'
  b.innerHTML = `${BACK_ICON}Volver`
  b.addEventListener('click', () => menu.back())
  return b
}

/** Cabecera de una sub-pantalla: "Volver" y el título. */
export function header(parent: HTMLElement, menu: MenuScreens, title: string) {
  const head = make('div', 'menu-head', parent)
  backButton(head, menu)
  make('h1', 'menu-title', head).textContent = title
  return head
}

/** Controles y Ajustes, uno al lado del otro (en la pausa). */
export function subScreenButtons(parent: HTMLElement, menu: MenuScreens, kind = 'ghost') {
  const row = make('div', 'menu-row', parent)
  button(row, 'Controles', kind, () => menu.push('controls')).dataset.opens = 'controls'
  button(row, 'Ajustes', kind, () => menu.push('settings')).dataset.opens = 'settings'
  return row
}

/** Un campo con su etiqueta encima. */
export function field(parent: HTMLElement, label: string, input: HTMLInputElement) {
  const row = make('label', 'menu-field', parent)
  make('span', '', row).textContent = label
  row.appendChild(input)
  return row
}

/**
 * Las tarjetas de dificultad: un grupo de radio (flechas para cambiar, como cualquier grupo de opciones). `onPick`
 * llega al elegir otra.
 */
export function difficultyCards(parent: HTMLElement, value: Difficulty, onPick: (difficulty: Difficulty) => void) {
  const list = make('div', 'difficulty-list', parent)
  list.setAttribute('role', 'radiogroup')
  list.setAttribute('aria-label', 'Dificultad')
  const cards = DIFFICULTIES.map((difficulty) => {
    const card = make('button', 'difficulty', list)
    card.type = 'button'
    card.setAttribute('role', 'radio')
    card.dataset.difficulty = difficulty
    const name = make('span', 'name', card)
    name.textContent = DIFFICULTY_DEFS[difficulty].name
    make('small', '', name).textContent = livesText(DIFFICULTY_DEFS[difficulty].lives)
    make('span', 'desc', card).textContent = DIFFICULTY_TEXT[difficulty]
    card.addEventListener('click', () => pick(difficulty))
    return card
  })
  const pick = (difficulty: Difficulty, focus = false) => {
    value = difficulty
    cards.forEach((card, i) => {
      const on = DIFFICULTIES[i] === difficulty
      card.setAttribute('aria-checked', String(on))
      card.tabIndex = on ? 0 : -1
      if (on && focus) card.focus()
    })
    onPick(difficulty)
  }
  list.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = DIFFICULTIES.indexOf(value)
    pick(DIFFICULTIES[(i + step + DIFFICULTIES.length) % DIFFICULTIES.length]!, true)
  })
  pick(value)
  // El foco entra por la elegida.
  cards[DIFFICULTIES.indexOf(value)]!.dataset.autofocus = ''
  return list
}

/** Las líneas de la pantalla final (sin el título, que va aparte). */
function resultLines(parent: HTMLElement, lines: readonly string[]) {
  const box = make('div', 'menu-results', parent)
  for (const line of lines) make('p', '', box).textContent = line
  return box
}

let soloDifficulty: Difficulty = 'normal'

const LOCAL_NICKS_KEY = 'muck-local-nicks'
const DEFAULT_LOCAL_NICKS = ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4']
let localPlayers = 2
let localNicks = loadLocalNicks()
/** Mando asignado a cada jugador; en P1, null significa teclado y ratón. */
let localDevices: (number | null)[] = [null, null, null, null]
let localReady = [true, true, true, true]
/** Jugador cuyos controles de mando se están viendo en la sub-pantalla. */
let localPadTab = 0
/** Mientras sea true, P1 usa mando si hay uno para cada jugador; al elegir dispositivo a mano, se respeta. */
let localPrimaryAuto = true

function loadLocalNicks(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_NICKS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    if (Array.isArray(parsed) && parsed.every((name) => typeof name === 'string')) {
      return DEFAULT_LOCAL_NICKS.map((fallback, i) => (parsed[i] as string | undefined)?.slice(0, 12) || fallback)
    }
  } catch {
    // Sin almacenamiento o con datos rotos: los nombres por defecto.
  }
  return [...DEFAULT_LOCAL_NICKS]
}

function saveLocalNicks() {
  try {
    localStorage.setItem(LOCAL_NICKS_KEY, JSON.stringify(localNicks))
  } catch {
    // Sin almacenamiento no pasa nada: solo se pierden los nombres al recargar.
  }
}

/** Mandos conectados que la Gamepad API conoce ahora (puede ser 0 hasta que se pulse un botón). */
const connectedPadList = () =>
  (navigator.getGamepads?.() ?? []).flatMap((pad, index) => (pad?.connected ? [{ index, id: pad.id }] : []))

/** Reparte los mandos libres entre los jugadores que no tengan uno; no duplica índices. */
function assignLocalPads() {
  const pads = connectedPadList().map((pad) => pad.index)
  if (localPrimaryAuto) localDevices[0] = pads.length >= localPlayers ? pads[0]! : null
  else if (localDevices[0] !== null && !pads.includes(localDevices[0])) localDevices[0] = null
  for (let i = 1; i < 4; i++) if (localDevices[i] !== null && !pads.includes(localDevices[i]!)) localDevices[i] = null
  const used = new Set(localDevices.filter((value): value is number => value !== null))
  for (let i = 1; i < localPlayers; i++) {
    if (localDevices[i] !== null) continue
    const free = pads.find((index) => !used.has(index))
    if (free !== undefined) {
      localDevices[i] = free
      used.add(free)
    }
  }
}

/** Lo que impide empezar: mandos sin asignar, repetidos, desconectados o jugadores sin "Listo". */
function localProblems(): string[] {
  const problems: string[] = []
  const used = new Map<number, number>()
  for (let i = 0; i < localPlayers; i++) {
    const pad = localDevices[i]
    // P1 puede jugar con teclado y ratón (null): no necesita mando.
    if (pad === null) {
      if (i > 0) problems.push(`Jugador ${i + 1}: falta un mando`)
      continue
    }
    if (!connectedPadList().some((connected) => connected.index === pad)) problems.push(`Jugador ${i + 1}: mando ${pad + 1} desconectado`)
    if (used.has(pad)) problems.push(`Mando ${pad + 1} asignado a dos jugadores`)
    used.set(pad, i)
  }
  for (let i = 0; i < localPlayers; i++) if (!localReady[i]) problems.push(`Jugador ${i + 1}: falta Listo`)
  return problems
}

/** Las pantallas que no dependen de la red: también sin la bandera multijugador. */
export function installCoreScreens(menu: MenuScreens) {
  const { game } = menu

  // Inicio sin lobby: jugar solo, controles y ajustes.
  menu.register('home', (menu) => {
    const root = panel()
    logo(root)
    const actions = make('div', 'menu-stack', root)
    button(actions, 'Jugar solo', 'primary', () => menu.go('solo-difficulty'))
    button(actions, 'Partida local', '', () => menu.go('local'))
    return { root }
  })

  menu.register('local', (menu) => {
    // Al entrar, reparte los mandos libres entre los jugadores que no tengan uno.
    assignLocalPads()
    const root = panel()
    backButton(root, menu)
    make('h1', 'menu-title', root).textContent = 'Sala local'
    make('p', 'menu-text', root).textContent =
      'Sin red: todos en este navegador. Jugador 1 puede usar teclado y ratón o un mando; los demás, su mando. Los mandos funcionan por USB o Bluetooth (lo que importa es que el navegador los detecte). Si el navegador no los ve, pulsa un botón en cada uno y usa "Actualizar mandos".'

    const counts = make('div', 'menu-row', root)
    const countButtons = [2, 3, 4].map((count) => {
      const b = button(counts, `${count} jugadores`, 'small', () => {
        localPlayers = count
        for (let i = 0; i < count; i++) localReady[i] = true
        assignLocalPads()
        render()
      })
      b.dataset.localCount = String(count)
      return b
    })

    const list = make('div', 'menu-local-players', root)
    const status = make('p', 'menu-status', root)
    status.setAttribute('role', 'status')
    const hint = make('p', 'menu-status', root)
    const devicesRow = make('div', 'menu-row', root)
    button(devicesRow, 'Actualizar mandos', 'small', () => {
      assignLocalPads()
      render()
    })
    button(devicesRow, 'Controles de mando', 'small', () => {
      localPadTab = 0
      menu.push('pad-controls')
    })

    const foot = make('div', 'menu-foot menu-stack', root)
    const start = button(foot, 'Empezar', 'primary', () => {
      if (localProblems().length) return
      localNicks = localNicks.map((value, i) => value.trim() || `Jugador ${i + 1}`)
      saveLocalNicks()
      menu.choice = null
      game.startLocal(localPlayers, localNicks.slice(0, localPlayers), localDevices.slice(0, localPlayers))
      void game.play()
    })
    start.dataset.primary = ''

    const render = () => {
      // Preserva el foco (al repintar la lista se recrean los inputs).
      const active = root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
      const focusKey = active?.dataset.focusKey ?? null
      const selectionStart = active instanceof HTMLInputElement ? active.selectionStart : null
      const selectionEnd = active instanceof HTMLInputElement ? active.selectionEnd : null

      for (const b of countButtons) {
        const on = Number(b.dataset.localCount) === localPlayers
        b.className = on ? 'btn small primary' : 'btn small'
        b.setAttribute('aria-pressed', String(on))
      }

      list.replaceChildren()
      const pads = connectedPadList()
      for (let i = 0; i < localPlayers; i++) {
        const row = make('div', 'menu-local-row', list)
        make('span', 'menu-local-tag', row).textContent = `P${i + 1}`
        const name = make('input', 'menu-local-name', row)
        name.type = 'text'
        name.maxLength = 12
        name.value = localNicks[i]!
        name.spellcheck = false
        name.setAttribute('aria-label', `Nick del jugador ${i + 1}`)
        name.dataset.focusKey = `name-${i}`
        name.addEventListener('input', () => {
          localNicks[i] = name.value.slice(0, 12)
          // No repinta: escribir no debe mover el foco ni reconstruir la lista.
        })

        const select = make('select', 'menu-local-device', row)
        const none = make('option', '', select)
        none.value = ''
        none.textContent = i === 0 ? 'Teclado + ratón' : '— sin mando —'
        for (const pad of pads) {
          const option = make('option', '', select)
          option.value = String(pad.index)
          option.textContent = `Mando ${pad.index + 1} · ${pad.id.slice(0, 18)}`
        }
        const current = localDevices[i]
        if (current !== null && !pads.some((pad) => pad.index === current)) {
          const option = make('option', '', select)
          option.value = String(current)
          option.textContent = `Mando ${current + 1} (desconectado)`
        }
        select.value = current === null ? '' : String(current)
        select.setAttribute('aria-label', i === 0 ? 'Dispositivo del jugador 1' : `Mando del jugador ${i + 1}`)
        select.dataset.focusKey = `pad-${i}`
        select.addEventListener('change', () => {
          localPrimaryAuto = false
          localDevices[i] = select.value === '' ? null : Number(select.value)
          // El mismo mando no puede estar en dos jugadores: se libera el otro.
          for (let other = 0; other < localPlayers; other++) {
            if (other !== i && localDevices[other] === localDevices[i]) localDevices[other] = null
          }
          assignLocalPads()
          render()
        })

        const ready = button(row, localReady[i] ? 'Listo' : 'No listo', localReady[i] ? 'small primary' : 'small', () => {
          localReady[i] = !localReady[i]
          render()
        })
        ready.setAttribute('aria-pressed', String(localReady[i]))
        ready.dataset.focusKey = `ready-${i}`
      }

      const problems = localProblems()
      status.className = problems.length ? 'menu-status error' : 'menu-status'
      status.textContent = problems.length ? problems.join(' · ') : 'Todo listo. Pulsa Empezar.'
      hint.hidden = pads.length > 0
      hint.textContent = 'No se detectan mandos. Funcionan por USB o Bluetooth, pero el navegador suele mostrarlos solo después de pulsar un botón en cada uno; luego pulsa "Actualizar mandos".'
      start.disabled = problems.length > 0

      if (focusKey) {
        const next = root.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)
        if (next) {
          next.focus({ preventScroll: true })
          if (next instanceof HTMLInputElement && selectionStart !== null && selectionEnd !== null) {
            next.setSelectionRange(selectionStart, selectionEnd)
          }
        }
      }
    }

    render()
    // Mientras la sala local está abierta, detectar mandos conectados/desconectados.
    const onPads = () => {
      assignLocalPads()
      render()
    }
    window.addEventListener('gamepadconnected', onPads)
    window.addEventListener('gamepaddisconnected', onPads)

    return { root, update: render, dispose: () => {
      window.removeEventListener('gamepadconnected', onPads)
      window.removeEventListener('gamepaddisconnected', onPads)
    } }
  })

  // Controles de cada mando. La Gamepad API no avisa de los botones: mientras se espera una asignación se sondea el
  // mando del jugador (o cualquiera conectado para P1 con teclado) y se toma el primer botón que se pulsa.
  menu.register('pad-controls', (menu) => {
    const count = game.localMatch ? game.localPlayerCount : localPlayers
    if (localPadTab >= count) localPadTab = 0
    const root = panel()
    header(root, menu, 'Controles de mando')
    make('p', 'menu-text', root).textContent =
      'Elige un jugador y, en cada acción, pulsa el botón de su mando. Back queda reservado para la pausa y las teclas del jugador 1 se cambian en Ajustes → Teclas. En el inventario, A confirma, B cierra y el D-pad mueve el foco.'
    const tabs = make('div', 'menu-tabs', root)
    tabs.setAttribute('role', 'tablist')
    tabs.setAttribute('aria-label', 'Jugador')
    const keys = make('div', 'keys-grid', root)
    const status = make('p', 'menu-status', root)
    status.setAttribute('role', 'status')
    let timer: number | null = null
    let waiting: HTMLButtonElement | null = null

    const bindings = () => game.settings.padBindings[localPadTab] ?? DEFAULT_PAD_BINDINGS
    const assignedPad = () => (game.localMatch ? game.localPadFor(localPadTab) : localDevices[localPadTab])
    const readPad = (index: number | null) => {
      const pads = navigator.getGamepads?.() ?? []
      const pad = index === null ? pads.find((candidate) => candidate?.connected) : pads[index]
      if (!pad || !pad.connected) return { connected: false, codes: new Set<string>() }
      const codes = new Set<string>()
      pad.buttons.forEach((button, i) => {
        if (i <= 15 && (button.pressed || button.value > 0.5)) codes.add(`Pad${i}`)
      })
      return { connected: true, codes }
    }

    const stopListening = () => {
      if (timer !== null) window.clearInterval(timer)
      timer = null
      if (waiting) {
        const action = waiting.dataset.padAction as PadAction | undefined
        waiting.classList.remove('waiting')
        if (action) waiting.textContent = bindingLabel(bindings()[action])
      }
      waiting = null
    }

    const note = () => {
      const pad = assignedPad()
      status.className = 'menu-status'
      if (pad !== null) status.textContent = `Jugador ${localPadTab + 1}: mando ${pad + 1}. Pulsa "Pulsa un botón…" y después el botón que quieras.`
      else if (localPadTab === 0) status.textContent = 'Jugador 1 juega con teclado y ratón; esto configura su mando por si usa uno.'
      else status.textContent = `Jugador ${localPadTab + 1}: conéctale un mando y pulsa un botón para que el navegador lo detecte.`
    }

    const listen = (action: PadAction, button: HTMLButtonElement) => {
      stopListening()
      const pad = assignedPad()
      let previous = readPad(pad).codes
      waiting = button
      button.classList.add('waiting')
      button.textContent = 'Pulsa un botón…'
      status.className = 'menu-status'
      status.textContent = pad === null ? 'Pulsa un botón en cualquier mando conectado.' : `Pulsa un botón del mando ${pad + 1}.`
      timer = window.setInterval(() => {
        const { connected, codes } = readPad(pad)
        if (!connected) {
          status.className = 'menu-status error'
          status.textContent = pad === null ? 'No hay ningún mando conectado.' : `El mando ${pad + 1} no está conectado.`
          previous = codes
          return
        }
        for (const code of codes) {
          if (previous.has(code) || code === PAD.pause) continue
          game.settings.padBindings[localPadTab] = rebind(bindings(), action, code)
          saveSettings(game.settings)
          game.applyBindings()
          const label = ACTION_LABELS[action]
          stopListening()
          status.className = 'menu-status'
          status.textContent = `${label}: ${bindingLabel(bindings()[action])}`
          return
        }
        previous = codes
      }, 40)
    }

    const renderRows = () => {
      keys.replaceChildren()
      for (const action of PAD_ACTIONS) {
        const row = make('div', 'setting keys', keys)
        make('span', 'name', row).textContent = ACTION_LABELS[action]
        const button = make('button', 'keybind', row)
        button.type = 'button'
        button.dataset.padAction = action
        button.textContent = bindingLabel(bindings()[action])
        button.title = 'Clic y pulsa un botón del mando'
        button.addEventListener('click', () => listen(action, button))
      }
    }

    const renderTabs = () => {
      tabs.replaceChildren()
      for (let i = 0; i < count; i++) {
        const tab = make('button', 'menu-tab', tabs)
        tab.type = 'button'
        tab.textContent = `P${i + 1}`
        tab.setAttribute('role', 'tab')
        tab.setAttribute('aria-selected', String(i === localPadTab))
        tab.setAttribute('aria-label', `Controles del jugador ${i + 1}`)
        tab.addEventListener('click', () => select(i))
      }
    }

    const select = (index: number) => {
      if (index === localPadTab) return
      stopListening()
      localPadTab = index
      renderTabs()
      renderRows()
      note()
    }

    const reset = button(root, 'Restaurar este mando', 'small', () => {
      stopListening()
      game.settings.padBindings[localPadTab] = { ...DEFAULT_PAD_BINDINGS }
      saveSettings(game.settings)
      game.applyBindings()
      renderRows()
      note()
    })
    reset.dataset.padReset = ''

    renderTabs()
    renderRows()
    note()
    return { root, size: 'wide', dispose: stopListening }
  })

  menu.register('solo-difficulty', (menu) => {
    const root = panel()
    backButton(root, menu)
    make('h1', 'menu-title', root).textContent = 'Jugar solo'
    difficultyCards(root, soloDifficulty, (d) => (soloDifficulty = d))
    const start = button(make('div', 'menu-foot menu-stack', root), 'Empezar', 'primary', () => {
      menu.lobby?.beforeSolo()
      // Ya no se está eligiendo: si no se puede capturar el ratón se queda en el inicio, con el aviso.
      menu.choice = null
      void game.playSolo(soloDifficulty)
    })
    start.dataset.primary = ''
    return { root }
  })

  menu.register('pause', (menu) => {
    const root = panel()
    make('h1', 'menu-title', root).textContent = 'Pausa'
    const online = make('p', 'menu-text', root)
    online.textContent = 'En una sala la partida sigue mientras tanto'
    const actions = make('div', 'menu-stack', root)
    button(actions, 'Continuar', 'primary', () => void game.play())
    subScreenButtons(actions, menu, 'small')
    if (game.localMatch) {
      button(actions, 'Controles de mando', 'small', () => {
        localPadTab = 0
        menu.push('pad-controls')
      })
    }
    const surrender = button(actions, 'Rendirse', 'danger', () => {
      menu.voted = game.net !== null
      game.surrender()
      menu.refresh()
    })
    const leave = button(actions, 'Salir de la sala', 'ghost', () => menu.lobby?.leave())
    const status = make('p', 'menu-status', root)
    status.setAttribute('role', 'status')
    const update = () => {
      const net = game.net
      const match = net?.client.match ?? null
      online.hidden = !net
      const line = net && menu.lobby ? menu.lobby.status() : { text: '', error: false }
      status.textContent = line.text
      status.classList.toggle('error', line.error)
      status.hidden = !line.text
      leave.hidden = !net || !menu.lobby
      // En una sala solo se vota mientras se juega.
      surrender.hidden = !!net && match?.phase !== 'playing'
      surrender.disabled = !!net && menu.voted
      const votes = `(${match?.votes ?? 0}/${match?.players.length ?? 0})`
      surrender.textContent = !net ? 'Rendirse' : menu.voted ? `Has votado rendirse ${votes}` : `Votar rendirse ${votes}`
    }
    return { root, update }
  })

  // La partida de la sala ha empezado: 3, 2, 1 para todos (también el anfitrión) y luego "¡Entrar!", el clic que
  // deja capturar el ratón.
  menu.register('countdown', () => {
    const root = panel()
    make('p', 'menu-text', root).textContent = 'La partida empieza'
    const number = make('div', 'countdown-number', root)
    number.setAttribute('aria-hidden', 'true')
    const enter = button(root, '¡Entrar!', 'primary big', () => void game.play())
    enter.hidden = true
    const started = performance.now()
    let shown: number | null | undefined
    const tick = () => {
      const left = countdownNumber(performance.now() - started)
      if (left === shown) return
      shown = left
      if (left === null) {
        number.hidden = true
        enter.hidden = false
        enter.focus({ preventScroll: true })
        window.clearInterval(timer)
        return
      }
      number.textContent = String(left)
      // Vuelve a lanzar la animación del número (sin ella con el movimiento reducido: ver menu.css).
      number.classList.remove('pop')
      void number.offsetWidth
      number.classList.add('pop')
      game.sound.play('uiTick')
    }
    const timer = window.setInterval(tick, 100)
    tick()
    return { root, dispose: () => window.clearInterval(timer) }
  })

  // Al abrir el juego, mientras llegan los modelos: el logo, la barra y un consejo.
  menu.register('loading', (menu) => {
    const root = panel()
    logo(root, false)
    const bar = make('div', 'load-bar', root)
    bar.setAttribute('role', 'progressbar')
    bar.setAttribute('aria-label', 'Cargando')
    bar.setAttribute('aria-valuemin', '0')
    bar.setAttribute('aria-valuemax', '100')
    const fill = make('div', 'load-fill', bar)
    const tip = make('p', 'load-tip', root)
    tip.textContent = pickTip()
    const failed = make('div', 'menu-stack', root)
    make('p', 'menu-status error', failed).textContent = 'No se pudieron cargar los modelos'
    button(failed, 'Recargar', 'primary', () => location.reload())
    button(failed, 'Seguir sin ellos', 'ghost', () => menu.endLoading())
    const update = () => {
      const progress = game.loads.state
      const percent = Math.round(loadFraction(progress) * 100)
      fill.style.width = `${percent}%`
      bar.setAttribute('aria-valuenow', String(percent))
      const lost = allFailed(progress)
      failed.hidden = !lost
      bar.hidden = lost
      tip.hidden = lost
      if (lost && !root.contains(document.activeElement)) failed.querySelector('button')?.focus({ preventScroll: true })
    }
    return { root, update }
  })

  // Fin en solitario: "Jugar otra vez" reinicia la isla con la misma dificultad. En local repite la misma partida
  // (mismos jugadores y mandos) y "Menú principal" cierra las vistas extra para recuperar toda la pantalla.
  const endButtons = (parent: HTMLElement) => {
    const actions = make('div', 'menu-stack', parent)
    button(actions, 'Jugar otra vez', 'primary', () => {
      if (game.localMatch) game.replayLocal()
      else game.restart()
      void game.play()
    })
    button(actions, 'Menú principal', '', () => {
      game.quitToMenu()
      menu.go(null)
    })
  }

  menu.register('dead', (menu) => {
    const root = panel()
    const [title, ...lines] = menu.results?.lines ?? ['Has muerto']
    make('h1', 'menu-title danger', root).textContent = title === 'Fin de la partida' ? 'Has muerto' : title!
    resultLines(root, lines)
    endButtons(root)
    return { root }
  })

  menu.register('results', (menu) => {
    const root = panel()
    const [title, ...lines] = menu.results?.lines ?? ['Fin de la partida']
    // Escapar en el avión es ganar: el título, dorado.
    make('h1', menu.results?.end === 'escaped' ? 'menu-title win' : 'menu-title', root).textContent = title!
    resultLines(root, lines)
    if (game.net) {
      button(root, 'Volver a la sala', 'primary', () => menu.setResults(null))
    } else {
      endButtons(root)
    }
    return { root }
  })

  menu.register('controls', (menu) => {
    const root = panel()
    header(root, menu, 'Controles')
    const grid = make('div', 'controls-grid', root)
    for (const group of controlGroups(game.settings.bindings)) {
      const box = make('section', 'menu-section', grid)
      make('h2', '', box).textContent = group.title
      for (const row of group.rows) {
        const line = make('div', 'control', box)
        make('kbd', 'kbd', line).textContent = row.key
        make('span', '', line).textContent = row.text
      }
    }
    return { root, size: 'full' }
  })

  menu.register('settings', (menu) => {
    const root = panel()
    header(root, menu, 'Ajustes')
    const { dispose } = createSettingsPanel(
      root,
      game.settings,
      () => game.applySettings(),
      (settings, key) => {
        saveSettings(settings)
        if (key === 'volume') game.sound.play('pickup')
        if (key === 'bindings') game.applyBindings()
      },
    )
    // Se puede cerrar con un deslizador a medio arrastrar (empieza la partida de la sala, se muere…): su valor ya está
    // aplicado pero el `change` que lo guarda no llegará. Se guarda sin más, sin el sonido de prueba del volumen.
    const close = () => {
      saveSettings(game.settings)
      dispose()
    }
    return { root, dispose: close, size: 'wide' } satisfies ScreenView
  })
}
