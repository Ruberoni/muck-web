import type { DebugApi } from './debug'
import { splitBands, splitRects, type ViewRect } from './game/splitLayout'
import type { Game } from './game/Game'
import { LOD_DISTANCE } from './view/PropView'

/**
 * Prototipo de pantalla dividida, solo en desarrollo. No es el modo local: dibuja 2–4 cámaras sobre la partida
 * en solitario, con el mismo reparto que usará el modo real, para medir cuánto cuesta antes de implementarlo.
 *
 * Se activa con la URL (ver README):
 *
 *   ?split=4                2, 3 o 4 vistas.
 *   ?spread=30              metros entre las cámaras de prueba (30 por defecto; 0 = mismo punto, distinta mirada).
 *   ?shadow=all             un pase de sombras por vista (el caso malo); por defecto, uno por frame.
 *   ?labels=0               oculta los rótulos del reparto.
 *   ?bench=1                mide 1, 2, 3 y 4 vistas (p50/p95, llamadas y triángulos) y enseña la tabla.
 *   ?frames=30              frames por medida (30 por defecto).
 *   ?views=1,2,4            qué cantidades medir con `bench=1`.
 *
 * La medida se hace con `__debug.measureSplit` (ver `debug.ts`): espera a los modelos, fuerza a la GPU a
 * terminar cada frame y devuelve también la GPU, el DPR y el MSAA que se están usando.
 */
export function installSplitPreview(game: Game, debug: DebugApi) {
  const params = new URLSearchParams(location.search)
  const requested = Number(params.get('split') ?? 0)
  const players = Number.isFinite(requested) ? Math.min(4, Math.max(1, Math.round(requested))) : 0

  if (players >= 2) {
    const spread = Number(params.get('spread') ?? 30)
    game.splitPreview = players
    game.splitSpread = Number.isFinite(spread) ? Math.max(0, spread) : 30
    game.splitShadowOnce = params.get('shadow') !== 'all'
    if (params.get('labels') !== '0') mountLabels(players)
    // Para mirarlo sin pelear con el menú; `?play=0` lo deja en el menú. La medida (`bench`) arranca sola.
    if (params.get('bench') !== '1' && params.get('play') !== '0') debug.start()
  }

  if (params.get('probe') === '1') void runProbe(game, debug, params)
  else if (params.get('bench') === '1') void runBench(game, debug, params)
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Noche y 12 trasgos alrededor, con el reloj congelado para que la medida sea estable. En `playing` la espera ya
 * dibuja los mobs: sus esqueletos y shaders se compilan antes de medir.
 */
async function prepareStress(game: Game, debug: DebugApi) {
  game.manualClock = true
  game.setState('playing')
  debug.setPhase(0.86)
  const player = debug.player()
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2
    const radius = 9 + (i % 4) * 2
    const enemy = i % 3 === 0 ? 'spearGoblin' : 'goblin'
    debug.spawnEnemy(player.x + Math.cos(angle) * radius, player.z + Math.sin(angle) * radius, enemy)
  }
  await wait(1500)
}

/**
 * Fuerza el framebuffer a `WxH` sin cambiar el tamaño CSS del canvas: así se puede medir 1080p en una pantalla
 * más pequeña (la GPU trabaja a esa resolución; el navegador solo escala la imagen al mostrarla).
 */
function forceResolution(game: Game, res: string | null) {
  const match = /^(\d+)x(\d+)$/.exec(res ?? '')
  if (!match) return
  const width = Number(match[1])
  const height = Number(match[2])
  if (!(width > 0 && height > 0)) return
  game.renderer.setPixelRatio(Math.min(3, Math.max(0.5, width / window.innerWidth)))
}

/** Un marco con su nombre encima, para ver el reparto sobre la imagen. */
function labeledBox(rect: ViewRect, label: string, faint = false): HTMLElement {
  const node = document.createElement('div')
  Object.assign(node.style, {
    position: 'absolute',
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.w}px`,
    height: `${rect.h}px`,
    boxSizing: 'border-box',
    border: `1px solid ${faint ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.65)'}`,
    backgroundImage: faint ? 'repeating-linear-gradient(45deg, rgba(255,255,255,.06) 0 8px, transparent 8px 16px)' : 'none',
  })
  const tag = document.createElement('span')
  tag.textContent = label
  Object.assign(tag.style, {
    position: 'absolute',
    left: '6px',
    top: '6px',
    padding: '2px 6px',
    borderRadius: '4px',
    background: 'rgba(0,0,0,.65)',
    color: faint ? 'rgba(255,255,255,.6)' : '#fff',
    fontSize: '11px',
    lineHeight: '1.3',
  })
  node.appendChild(tag)
  return node
}

/** Los rótulos del reparto (P1…P4 y las bandas de blur de 3 jugadores), encima del canvas y del HUD. */
function mountLabels(players: number) {
  const root = document.createElement('div')
  root.dataset.splitLabels = ''
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '60',
    pointerEvents: 'none',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  })
  document.body.appendChild(root)

  const paint = () => {
    root.replaceChildren()
    const width = window.innerWidth
    const height = window.innerHeight
    const rects = splitRects(players, width, height)
    rects.forEach((rect, i) => root.appendChild(labeledBox(rect, `P${i + 1} · ${rect.w}×${rect.h}`)))
    const bands = splitBands(players, width, height)
    if (bands) {
      root.appendChild(labeledBox(bands.left, 'blur (fase 4)', true))
      root.appendChild(labeledBox(bands.right, 'blur (fase 4)', true))
    }
  }

  paint()
  window.addEventListener('resize', paint)
}

interface BenchRow {
  players: number
  ms: number
  p50: number
  p95: number
  calls: number
  triangles: number
}

/** Pasa `?bench=1` a una tabla en pantalla, la consola y `window.__splitBench`, y deja el título con el p95. */
async function runBench(game: Game, debug: DebugApi, params: URLSearchParams) {
  const count = Math.max(1, Math.round(Number(params.get('frames') ?? 30)))
  const requested = (params.get('views') ?? '1,2,3,4')
    .split(',')
    .map((value) => Math.round(Number(value)))
    .filter((value) => Number.isFinite(value) && value >= 1 && value <= 4)
  const players = requested.length ? [...new Set(requested)].sort((a, b) => a - b) : [1, 2, 3, 4]
  forceResolution(game, params.get('res'))
  game.splitShadowOnce = params.get('shadow') !== 'all'
  if (params.get('shadows') === '0') {
    game.renderer.shadowMap.enabled = false
    game.enemyView.setShadowsEnabled(false)
  }
  const lod = Number(params.get('lod') ?? 0)
  if (Number.isFinite(lod) && lod > 0) game.propView.lodDistance = lod
  // Peor caso: noche y una docena de trasgos alrededor.
  if (params.get('stress') === '1' && !game.net) await prepareStress(game, debug)

  const panel = document.createElement('pre')
  panel.dataset.splitBench = ''
  Object.assign(panel.style, {
    position: 'fixed',
    left: '12px',
    top: '12px',
    zIndex: '10000',
    margin: '0',
    padding: '12px 16px',
    borderRadius: '8px',
    border: '1px solid rgba(255,255,255,.22)',
    background: 'rgba(8,10,14,.9)',
    color: '#d8f5d0',
    font: '12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace',
    whiteSpace: 'pre',
    pointerEvents: 'none',
  })
  panel.textContent = `Midiendo ${players.join(', ')} vista(s)…\nEsperando a los modelos; la ventana tiene que estar visible.`
  document.body.appendChild(panel)

  try {
    const { gpu, results } = await debug.measureSplit(players, count)
    const rows = results as BenchRow[]
    const lines = [
      `GPU: ${gpu.renderer}`,
      `Canvas: ${gpu.width}×${gpu.height} · buffer ${gpu.bufferWidth}×${gpu.bufferHeight} · DPR ${gpu.pixelRatio} · MSAA ${gpu.samples ? `${gpu.samples}×` : 'off'}`,
      '',
      'vistas   p50 ms   p95 ms   media   llamadas   triángulos',
      ...rows.map(
        (row) =>
          `${String(row.players).padStart(6)}   ${row.p50.toFixed(1).padStart(6)}   ${row.p95.toFixed(1).padStart(6)}   ${row.ms
            .toFixed(1)
            .padStart(5)}   ${String(row.calls).padStart(8)}   ${String(row.triangles).padStart(10)}`,
      ),
      '',
      'Objetivo 30 fps: p95 ≤ 33 ms. Cada medida incluye un pase de sombras por frame.',
    ]
    panel.textContent = lines.join('\n')
    console.table(rows)
    console.info('GPU', gpu)
    if (params.get('stress') === '1') game.manualClock = false
    ;(window as unknown as { __splitBench?: unknown }).__splitBench = { gpu, results }
    document.title = `split-bench · ${rows.map((row) => `${row.players}v p95 ${row.p95}ms`).join(' · ')}`
  } catch (error) {
    panel.textContent = `La medida ha fallado: ${String(error)}`
    console.error(error)
  }
}

interface ProbeRow {
  name: string
  ms: number
  p50: number
  p95: number
  calls: number
  triangles: number
}

/**
 * Perfil del peor caso a 1 vista: mide el mismo frame con partes apagadas para saber dónde se va el tiempo
 * (animación/esqueletos, enemigos, sombras, props). Solo desarrollo.
 */
async function runProbe(game: Game, debug: DebugApi, params: URLSearchParams) {
  const count = Math.max(1, Math.round(Number(params.get('frames') ?? 30)))
  forceResolution(game, params.get('res'))
  if (!game.net) await prepareStress(game, debug)
  const deadline = performance.now() + 15_000
  while (game.loads.pending > 0 && performance.now() < deadline) await wait(100)

  const panel = document.createElement('pre')
  Object.assign(panel.style, {
    position: 'fixed',
    left: '12px',
    top: '12px',
    zIndex: '10000',
    margin: '0',
    padding: '12px 16px',
    borderRadius: '8px',
    border: '1px solid rgba(255,255,255,.22)',
    background: 'rgba(8,10,14,.9)',
    color: '#d8f5d0',
    font: '12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace',
    whiteSpace: 'pre',
    pointerEvents: 'none',
  })
  panel.textContent = 'Perfilando 1 vista en la noche…'
  document.body.appendChild(panel)

  const conditions: { name: string; apply?: () => void; reset?: () => void }[] = [
    { name: 'completo' },
    {
      name: 'sin animación',
      apply: () => (game.enemyView.animationPaused = true),
      reset: () => (game.enemyView.animationPaused = false),
    },
    {
      name: 'sin enemigos',
      apply: () => (game.enemyView.group.visible = false),
      reset: () => (game.enemyView.group.visible = true),
    },
    {
      name: 'sin enemigos ni animación',
      apply: () => {
        game.enemyView.group.visible = false
        game.enemyView.animationPaused = true
      },
      reset: () => {
        game.enemyView.group.visible = true
        game.enemyView.animationPaused = false
      },
    },
    {
      name: 'LOD 35',
      apply: () => (game.propView.lodDistance = 35),
      reset: () => (game.propView.lodDistance = LOD_DISTANCE),
    },
    {
      name: 'sin sombras',
      apply: () => {
        game.renderer.shadowMap.enabled = false
        game.enemyView.setShadowsEnabled(false)
      },
      reset: () => {
        game.renderer.shadowMap.enabled = true
        game.enemyView.setShadowsEnabled(true)
      },
    },
    {
      name: 'sin sombras + LOD 35',
      apply: () => {
        game.renderer.shadowMap.enabled = false
        game.enemyView.setShadowsEnabled(false)
        game.propView.lodDistance = 35
      },
      reset: () => {
        game.renderer.shadowMap.enabled = true
        game.enemyView.setShadowsEnabled(true)
        game.propView.lodDistance = LOD_DISTANCE
      },
    },
    {
      name: 'sin props',
      apply: () => (game.propView.group.visible = false),
      reset: () => (game.propView.group.visible = true),
    },
    {
      name: 'sin props ni enemigos',
      apply: () => {
        game.propView.group.visible = false
        game.enemyView.group.visible = false
      },
      reset: () => {
        game.propView.group.visible = true
        game.enemyView.group.visible = true
      },
    },
  ]

  const rows: ProbeRow[] = []
  try {
    for (const condition of conditions) {
      condition.apply?.()
      const { results } = await debug.measureSplit([1], count)
      const row = results[0]!
      rows.push({ name: condition.name, ms: row.ms, p50: row.p50, p95: row.p95, calls: row.calls, triangles: row.triangles })
      condition.reset?.()
    }
    const lines = [
      'condición                   p50 ms   p95 ms   media   llamadas   triángulos',
      ...rows.map(
        (row) =>
          `${row.name.padEnd(26)} ${row.p50.toFixed(1).padStart(6)}   ${row.p95.toFixed(1).padStart(6)}   ${row.ms
            .toFixed(1)
            .padStart(5)}   ${String(row.calls).padStart(8)}   ${String(row.triangles).padStart(10)}`,
      ),
    ]
    panel.textContent = lines.join('\n')
    console.table(rows)
    ;(window as unknown as { __splitProbe?: unknown }).__splitProbe = rows
    document.title = `split-probe · ${rows.map((row) => `${row.name} ${row.p50}ms`).join(' · ')}`
  } catch (error) {
    panel.textContent = `El perfil ha fallado: ${String(error)}`
    console.error(error)
  } finally {
    game.enemyView.animationPaused = false
    game.enemyView.group.visible = true
    game.renderer.shadowMap.enabled = true
    game.propView.group.visible = true
    game.manualClock = false
  }
}
