import type { Game } from './game/Game'

/**
 * Arranque de desarrollo para la pantalla dividida: `?local=2|3|4` empieza una partida local con ese número de
 * jugadores. El 1 usa teclado y ratón; los demás, mandos (0, 1, 2). El primer clic captura el ratón del jugador 1.
 *
 * Esto es solo el banco de pruebas del modo; la pantalla de sala con nicks y asignación de mandos va aparte.
 */
export function installLocalFromQuery(game: Game) {
  const params = new URLSearchParams(location.search)
  const count = Math.round(Number(params.get('local') ?? 0))
  if (!Number.isInteger(count) || count < 2 || count > 4) return
  try {
    const p1pad = params.get('p1pad') === '1'
    const pads = params.get('pads') === '1' || p1pad ? installFakePads(p1pad ? 4 : 3) : null
    game.startLocal(count, [], p1pad ? [0, 1, 2, 3].slice(0, count) : [])
    console.info('local-started', game.localDebug())
    const huds = [...document.querySelectorAll<HTMLElement>('.hud')].map((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        x: rect.x,
        y: rect.y,
        w: rect.width,
        h: rect.height,
        inline: element.getAttribute('style'),
        position: style.position,
        left: style.left,
        top: style.top,
        parent: element.parentElement?.className ?? element.parentElement?.tagName,
      }
    })
    console.info('local-huds', huds)
    const info = game.renderer.info
    const autoReset = info.autoReset
    info.autoReset = false
    info.reset()
    game.advance(0)
    console.info('local-mode', { ...game.localDebug(), calls: info.render.calls, triangles: info.render.triangles })
    info.autoReset = autoReset
    if (pads) runFakePadDemo(game, pads, p1pad)
    if (params.get('localbench') === '1') {
      const timer = window.setInterval(() => {
        if (game.loads.pending > 0) return
        clearInterval(timer)
        const debug = (window as unknown as { __debug?: { renderCost: (frames: number) => unknown } }).__debug
        if (debug) console.info('local-bench', debug.renderCost(60))
      }, 250)
    }
    // Sin un gesto del usuario el navegador no deja capturar el ratón; el primero que llegue lo pide.
    window.addEventListener('pointerdown', () => void game.play(), { once: true })
  } catch (error) {
    console.error('local-start-failed', error)
  }
}

interface FakePad {
  connected: boolean
  index: number
  axes: number[]
  buttons: { pressed: boolean; value: number }[]
}

/** Tres mandos falsos (P2–P4), o cuatro con P1, para comprobar el input sin hardware. Solo con `?pads=1`/`?p1pad=1`. */
function installFakePads(count = 3): FakePad[] {
  const pads = Array.from({ length: count }, (_, index) => ({
    connected: true,
    index,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  }))
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads })
  return pads
}

/** Mueve a P1 (si juega con mando) o a P2 con el stick y abre su inventario con Start. */
function runFakePadDemo(game: Game, pads: FakePad[], p1pad: boolean) {
  const view = () => game.localDebug().views[0]!
  const before = p1pad ? { ...game.slot.player.pos } : { ...view().pos }
  const pad = pads[0]!
  pad.axes[1] = -1
  for (let i = 0; i < 30; i++) game.frame(performance.now() + i * 16)
  pad.axes[1] = 0
  console.info('local-pad-move', { p1pad, before, after: p1pad ? game.slot.player.pos : view().pos })

  pad.buttons[9] = { pressed: true, value: 1 }
  game.frame(performance.now() + 600)
  pad.buttons[9] = { pressed: false, value: 0 }
  game.frame(performance.now() + 616)
  const active = document.activeElement as HTMLElement | null
  const rect = active?.getBoundingClientRect()
  console.info('local-pad-inventory', {
    p1pad,
    state: p1pad ? game.state : view().state,
    focus: active?.getAttribute('data-focus'),
    rect: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null,
  })
}
