import { aimPose } from './sim/interaction'
import type { Game } from './game/Game'
import { INVENTORY_SIZE, SLOT_COUNT, type ItemId } from './sim/inventory'
import type { EquipSlot } from './sim/equipment'
import type { PlayerInput } from './sim/player'
import { computeWorldHash } from './world/hash'
import { islandMeshes } from './view/PropView'
import { enemyFloor, WATER_LEVEL } from './sim/world/terrain'
import { EYE_HEIGHT, FLOAT_DEPTH, PLAYER_RADIUS, PROP_DEFS, WADE_DEPTH, type EnemyType, type SpecialId } from './sim/constants'
import type { PropKind } from './sim/props'
import { enemyAimHeight } from './sim/enemies'
import type { Difficulty } from './sim/match'
import { STRUCTURE_DEFS, STRUCTURE_KINDS, structureSpot, type StructureKind } from './sim/structures'
import { isRecipeId, RECIPE_IDS, type RecipeId } from './sim/crafting'
import type { DevOp } from './net/protocol'
import { CRAFT_MANY } from './ui/recipes'
import { LocalSession } from './net/session'
import { NetSession, startBot, type Bot } from './net/netSession'

/** Espera a que se dibujen `n` frames (en red, para que el objetivo se recalcule tras un truco). */
const frames = (n = 2) => new Promise<void>((resolve) => {
  const next = () => (--n <= 0 ? resolve() : requestAnimationFrame(next))
  requestAnimationFrame(next)
})

/**
 * Helpers de depuración y pruebas, solo en desarrollo. Con un jugador los trucos cambian la simulación local
 * directamente y devuelven el resultado al momento. En red (`__debug.net`) los hace el servidor de desarrollo
 * (mensajes `dev`): devuelven una promesa que se cumple cuando la predicción ya los recoge. Los de solo lectura
 * leen siempre `game.sim`, que en red es el espejo del cliente. `advance`, `start({manual})` y `restart` son solo
 * de un jugador; `select`, `craft` y `move` pasan por acciones, como las teclas (se aplican en el siguiente paso).
 */
export function installDebug(game: Game) {
  const sim = () => game.sim
  const slot = () => game.slot
  const player = () => game.slot.player
  const inventory = () => game.slot.inventory
  // Se calcula antes de que el jugador toque nada: es la huella del mundo generado.
  const worldHash = computeWorldHash(islandMeshes(game.propView), game.sim.island)
  // Lo mismo para los props de los niveles, que van en sus propios meshes (abedules y menas de hierro).
  const levelPropsHash = computeWorldHash([...game.propView.byKind.birch, ...game.propView.byKind.iron_ore])
  // Y los del mithril (pinos oscuros y menas de mithril), que van detrás sin cambiar el anterior.
  const mithrilPropsHash = computeWorldHash([...game.propView.byKind.darkpine, ...game.propView.byKind.mithril_ore])
  // Solo ids de props: los enemigos tienen su propia numeración (ver enemies()).
  const targetPropId = () => {
    const t = slot().target
    return t && t.kind !== 'enemy' ? t.id : null
  }
  /** En red, el truco va al servidor; con un jugador, `local` lo hace aquí. */
  function dev<T>(op: DevOp, local: () => T): T | Promise<void> {
    const { net } = game
    return net ? net.dev(op) : local()
  }
  const localOnly = (what: string) => {
    if (game.net) throw new Error(`${what} solo con un jugador`)
  }
  const bots: Bot[] = []

  const net = {
    /** Crea una sala nueva y entra en ella; devuelve su código (queda en la URL como `?room=`). */
    async create(name = 'Jugador') {
      return enter(await NetSession.create(name))
    },
    /** Entra en la sala `code` (con el token guardado si ya se estuvo). */
    async join(code: string, name = 'Jugador') {
      return enter(await NetSession.open('join', code.toUpperCase(), name))
    },
    /** El anfitrión empieza la partida (con `difficulty`, la cambia antes). */
    start(difficulty?: Difficulty) {
      if (difficulty) game.net?.client.setDifficulty(difficulty)
      game.net?.client.start()
    },
    match: () => game.net?.client.match ?? null,
    /** Sale de la sala y vuelve a jugar solo. */
    leave() {
      for (const bot of bots.splice(0)) bot.stop()
      game.setSession(new LocalSession())
      history.replaceState(null, '', location.pathname)
    },
    room: () => game.net?.room ?? null,
    me: () => game.net?.me ?? null,
    /** Los demás jugadores tal como se dibujan ahora. */
    players: () =>
      (game.net?.client.shownPlayers ?? []).map(({ id, pose, data }) => ({
        id,
        name: game.net!.client.names.get(id) ?? '',
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        ...data,
      })),
    /** Retraso artificial en cada sentido (ms), para probar con latencia en local. */
    setLatency(ms: number, jitter = 0) {
      const transport = game.net?.transport
      if (!transport) throw new Error('no se está en una sala')
      transport.latency = ms
      transport.jitter = jitter
    },
    /** Otro jugador en esta pestaña que anda en círculos, tala y pica lo que puede y se fabrica un hacha y un pico de madera; devuelve su id. */
    async addBot() {
      const room = game.net?.room
      if (!room) throw new Error('no se está en una sala')
      const bot = await startBot(room, `Bot ${bots.length + 1}`)
      bots.push(bot)
      return bot.id
    },
    /** Hace que el jugador `id` dé un golpe con `item` en esta pantalla, para ver su animación. */
    swing(id: number, item: ItemId | null = null) {
      game.remotePlayers.present([{ type: 'playerSwing', id, item, target: null }])
    },
    /** Corta la conexión como si se cayera la red: la sesión vuelve a entrar sola (`reconnecting`). */
    drop() {
      const transport = game.net?.transport
      if (!transport) throw new Error('no se está en una sala')
      transport.close(4999)
    },
    /** online | reconnecting | lost */
    status: () => game.net?.status ?? null,
    removeBots() {
      for (const bot of bots.splice(0)) bot.stop()
    },
    /** Reloj y predicción: RTT, margen, correcciones. */
    stats() {
      const client = game.net?.client
      if (!client) return null
      const { rtt, rttDev, margin, lead, targetMargin } = client.clock
      return { rtt, rttDev, margin, targetMargin, lead, ...client.predictor!.stats }
    },
  }

  function enter(session: NetSession) {
    game.setSession(session)
    history.replaceState(null, '', `?room=${session.room}`)
    return session.room
  }

  /**
   * Lo que cuesta dibujar un frame, esperando a que acabe la GPU (`readPixels` la obliga a terminar), y lo que
   * dibuja (llamadas y triángulos, con las sombras). Los primeros frames no cuentan: compilan shaders y suben
   * texturas. Además de la media devuelve p50 y p95, que es lo que decide si un framerate se sostiene.
   */
  function renderCost(count = 30) {
    const { renderer } = game
    const gl = renderer.getContext()
    const pixel = new Uint8Array(4)
    const previousAutoReset = renderer.info.autoReset
    renderer.info.autoReset = false
    let calls = 0
    let triangles = 0
    const samples: number[] = []
    const measure = (record: boolean) => {
      const start = performance.now()
      renderer.info.reset()
      game.frame(performance.now())
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      if (!record) return
      samples.push(performance.now() - start)
      calls = renderer.info.render.calls
      triangles = renderer.info.render.triangles
    }
    for (let i = 0; i < 4; i++) measure(false)
    for (let i = 0; i < count; i++) measure(true)
    renderer.info.autoReset = previousAutoReset
    const sorted = [...samples].sort((a, b) => a - b)
    const percentile = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!
    const mean = samples.reduce((sum, ms) => sum + ms, 0) / samples.length
    const round = (ms: number) => Math.round(ms * 10) / 10
    return { ms: round(mean), p50: round(percentile(0.5)), p95: round(percentile(0.95)), calls, triangles }
  }

  /** La GPU y el framebuffer que se están usando, para que la tabla de medidas se pueda interpretar. */
  function gpuInfo() {
    const gl = game.renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      samples: Number(gl.getParameter(gl.SAMPLES)),
      pixelRatio: game.renderer.getPixelRatio(),
      width: window.innerWidth,
      height: window.innerHeight,
      bufferWidth: Number(gl.drawingBufferWidth),
      bufferHeight: Number(gl.drawingBufferHeight),
    }
  }

  const api = {
    /** El juego entero, para las capturas y las pruebas del menú (cuenta atrás, carga…). */
    game,
    worldHash,
    levelPropsHash,
    mithrilPropsHash,
    net,
    start({ manual = false }: { manual?: boolean } = {}) {
      if (manual) localOnly('el reloj manual')
      game.manualClock = manual
      game.setState('playing')
    },
    advance: (seconds: number) => game.advance(seconds),
    /** Mueve el juego a mano durante `ms`, en frames de 16 ms: con la ventana tapada el navegador deja de pedirlos. */
    async frames(ms: number) {
      const end = performance.now() + ms
      while (performance.now() < end) {
        game.frame(performance.now())
        await new Promise((resolve) => setTimeout(resolve, 16))
      }
    },
    /**
     * Lo que cuesta dibujar un frame, esperando a que acabe la GPU, y lo que dibuja (llamadas y triángulos, con las
     * sombras): una medida que no depende de que la ventana esté a la vista. Ver la función de arriba.
     */
    renderCost,
    /** Solo desarrollo: activa (`2`–`4`) o desactiva (`null`/`1`) el prototipo de pantalla dividida. */
    split(players: number | null = null, options: { spread?: number; shadowOnce?: boolean } = {}) {
      if (players !== null && !Number.isInteger(players)) throw new Error('players debe ser un entero entre 1 y 4')
      game.splitPreview = players !== null && players > 1 ? Math.min(4, players) : null
      if (options.spread !== undefined) game.splitSpread = Math.max(0, options.spread)
      if (options.shadowOnce !== undefined) game.splitShadowOnce = options.shadowOnce
      return { players: game.splitPreview, spread: game.splitSpread, shadowOnce: game.splitShadowOnce }
    },
    /**
     * Mide 1–4 vistas con `renderCost` y devuelve p50/p95, llamadas y triángulos. Deja la partida local en
     * `playing` con reloj manual y espera a que lleguen los modelos: si no, mediría las formas de respaldo.
     */
    async measureSplit(players: number[] = [1, 2, 3, 4], count = 30) {
      localOnly('medir las vistas divididas')
      const previous = { preview: game.splitPreview, manual: game.manualClock }
      // Sin `requestAnimationFrame`: en una pestaña oculta el navegador lo frena y la medida se quedaría colgada.
      const delay = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))
      game.manualClock = true
      game.setState('playing')
      const deadline = performance.now() + 20_000
      while (game.loads.pending > 0 && performance.now() < deadline) await delay(100)
      await delay(100)
      const results = []
      for (const n of players) {
        game.splitPreview = n > 1 ? Math.min(4, Math.max(2, n)) : null
        await delay(50)
        results.push({ players: n, ...renderCost(count) })
      }
      game.splitPreview = previous.preview
      game.manualClock = previous.manual
      return { gpu: gpuInfo(), results }
    },
    setKeys(keys: Partial<PlayerInput> | null) {
      game.inputOverride = keys
    },
    setAttack(held: boolean | null) {
      game.attackOverride = held
    },
    /** Mantiene la tecla de uso (null: la de verdad). */
    setUse(held: boolean | null) {
      game.useOverride = held
    },
    /** Pulsación única de tecla (e.code), se consume en el siguiente paso. */
    press: (code: string) => game.input.press(code),
    /** Pasos de rueda (positivo hacia abajo), se consumen en el siguiente paso. */
    scroll: (steps: number) => game.input.scroll(steps),
    setVitals: (vitals: { health?: number; hunger?: number }) => dev({ op: 'setVitals', ...vitals }, () => void Object.assign(player(), vitals)),
    state: () => game.state,
    /** Partida en solitario con esta dificultad, sin capturar el ratón. */
    solo(difficulty: Difficulty) {
      localOnly('la partida en solitario')
      ;(game.session as LocalSession).start({ players: 1, difficulty })
      game.setState('playing')
    },
    surrender: () => game.surrender(),
    rules: () => sim().rules,
    deaths: () => slot().deaths,
    result: () => sim().result,
    restart() {
      localOnly('restart')
      game.restart()
    },
    player: () => {
      const p = player()
      return {
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        yaw: p.yaw,
        stamina: p.stamina,
        grounded: p.grounded,
        exhausted: p.exhausted,
        sprintLocked: p.sprintLocked,
        health: p.health,
        hunger: p.hunger,
      }
    },
    /** `pitch`: hacia dónde mira en vertical (0 = al frente), para las capturas del cielo. */
    teleport: (x: number, z: number, yaw?: number, pitch = 0) => game.teleport(x, z, yaw, pitch),
    /** Se pone delante del prop mirándolo; devuelve el prop apuntado (en red, en una promesa). */
    aimAt(propId: number) {
      const { world } = sim()
      const prop = world.props[propId]
      const isFree = (x: number, z: number) => {
        if (sim().island.heightAt(x, z) < WATER_LEVEL - WADE_DEPTH) return false
        for (const other of world.grid.query(x, z, PLAYER_RADIUS + world.grid.maxRadius)) {
          if (other.alive && Math.hypot(other.x - x, other.z - z) < other.radius + PLAYER_RADIUS) return false
        }
        return true
      }
      const pose = aimPose(prop, isFree, sim().island.heightAt)
      const eyeY = Math.max(sim().island.heightAt(pose.x, pose.z), WATER_LEVEL - FLOAT_DEPTH) + EYE_HEIGHT
      const moved = game.teleport(pose.x, pose.z, pose.yaw, Math.atan2(pose.aimY - eyeY, pose.horizontal))
      if (moved) return moved.then(() => frames()).then(targetPropId)
      sim().interaction.updateTarget(slot())
      game.advance(0)
      return targetPropId()
    },
    inventory: () => inventory().toJSON(),
    hotbar: () => ({ slots: inventory().slots.slice(0, SLOT_COUNT), selected: inventory().selected }),
    /** Las casillas de la mochila (9–26). */
    backpack: () => inventory().slots.slice(SLOT_COUNT),
    give: (item: ItemId, amount = 1) => dev({ op: 'give', item, amount }, () => inventory().add(item, amount)),
    select: (index: number) => {
      // En red, una casilla fuera de la hotbar hace que la sala expulse al jugador.
      if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) throw new Error(`no existe la casilla ${index} de la hotbar`)
      game.queueAction({ kind: 'select', slot: index })
    },
    /** Fabrica como un clic en la receta (`times`: Mayúsculas + clic); los que no se puedan no se mandan. */
    craft: (id: RecipeId, times = 1) => {
      // En red, una receta que no existe hace que la sala expulse al jugador.
      if (!isRecipeId(id)) throw new Error(`no existe la receta ${id} (son ${RECIPE_IDS.join(', ')})`)
      if (!Number.isInteger(times) || times < 1 || times > CRAFT_MANY) throw new Error(`times debe ser un entero de 1 a ${CRAFT_MANY}`)
      for (let i = 0; i < times; i++) game.queueAction({ kind: 'craft', recipe: id })
    },
    /** Intercambia dos casillas del inventario (0–8 hotbar, 9–26 mochila). */
    move: (from: number, to: number) => {
      const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < INVENTORY_SIZE
      if (!valid(from) || !valid(to)) throw new Error(`casillas fuera de rango: ${from}, ${to}`)
      game.queueAction({ kind: 'move', from, to })
    },
    /** Se pone el peto o el escudo de la casilla `slot` (en red, lo manda como cualquier acción). */
    equip: (slot: number) => game.queueAction({ kind: 'equip', slot }),
    /** Se quita lo del hueco `which` al inventario. */
    unequip: (which: EquipSlot) => game.queueAction({ kind: 'unequip', which }),
    /** Lo que lleva puesto. */
    equipped: () => ({ ...inventory().equipped }),
    /** Tira uno de la casilla `slot` del inventario (0–8 hotbar, 9–26 mochila), o la pila entera con `all` (Q y Ctrl + Q). */
    drop: (slot: number, all = false) => {
      // En red, una casilla fuera de rango hace que la sala expulse al jugador.
      if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) throw new Error(`no existe la casilla ${slot}`)
      game.queueAction({ kind: 'drop', slot, all })
    },
    /**
     * Abre (jugando) o cierra la pantalla de inventario. Cerrarla desde aquí no recaptura el ratón (no hay gesto del
     * usuario): vuelve a jugar sin él, como `start`.
     */
    inventoryScreen(open: boolean) {
      if (open) game.openInventory()
      else if (game.state === 'inventory') game.setState('playing')
      return game.state
    },
    structures: () => sim().structures.list.map(({ id, kind, x, y, z }) => ({ id, kind, x, y, z })),
    /** Lo que hay en las ranuras de una estación de procesar (fogata, horno, destilador). */
    station: (id: number) => sim().structures.byId(id)?.station ?? null,
    /**
     * Coloca una estructura `kind` delante de (x, z) mirando a `yaw`, sin gastar materiales; sin (x, z), delante del
     * jugador, y sin `yaw`, hacia donde mira. Devuelve si se pudo (con un jugador).
     */
    placeStructure: (kind: StructureKind, x?: number, z?: number, yaw?: number) => {
      // En red, un tipo que no existe hace que la sala expulse al jugador.
      if (!STRUCTURE_KINDS.includes(kind)) throw new Error(`no existe la estructura ${kind} (son ${STRUCTURE_KINDS.join(', ')})`)
      if ((x === undefined) !== (z === undefined)) throw new Error('x y z van juntas')
      // En red, un número no finito llega como null y la sala expulsa al jugador.
      if ([x, z, yaw].some((n) => n !== undefined && !Number.isFinite(n))) throw new Error('x, z y yaw deben ser números finitos')
      const op: DevOp = { op: 'placeStructure', kind }
      if (x !== undefined && z !== undefined) Object.assign(op, { x, z })
      if (yaw !== undefined) Object.assign(op, { yaw })
      return dev(op, () => {
        const s = sim()
        const from = x !== undefined && z !== undefined ? { x, z } : player().pos
        const spot = structureSpot(from, yaw ?? player().yaw, STRUCTURE_DEFS[kind].radius, [s.world.grid, s.structures.grid], undefined, s.island)
        return s.structures.place(spot, kind, slot().id, yaw ?? player().yaw) !== null
      })
    },
    /** Los props; con `kind`, solo los de ese tipo (p. ej. `props({ kind: 'mithril_ore' })`). */
    props: ({ kind }: { kind?: PropKind } = {}) => {
      if (kind !== undefined && !Object.hasOwn(PROP_DEFS, kind)) throw new Error(`no existe el tipo de prop ${kind} (son ${Object.keys(PROP_DEFS).join(', ')})`)
      return sim()
        .world.props.filter((p) => kind === undefined || p.kind === kind)
        .map(({ id, kind, x, y, z, radius, hp, alive }) => ({ id, kind, x, y, z, radius, hp, alive }))
    },
    target: targetPropId,
    /** Objetos en el suelo, por recoger. */
    pickups: () => sim().pickups.list.map(({ id, item, pos, grounded }) => ({ id, item, x: pos.x, y: pos.y, z: pos.z, grounded })),
    enemies: () =>
      sim().enemies.list.map(({ id, type, pos, hp }) => {
        const target = slot().target
        return { id, type, x: pos.x, z: pos.z, hp, targeted: target?.kind === 'enemy' && target.id === id }
      }),
    /** Lanza una roca desde (x, z) hacia el jugador. */
    throwRock: (x: number, z: number) => dev({ op: 'throwRock', x, z }, () => sim().throwRock(x, z, slot().id)),
    projectiles: () => sim().projectiles.list.map(({ id, kind, pos }) => ({ id, kind, x: pos.x, y: pos.y, z: pos.z })),
    /** Hace caer un meteorito: en (x, z) o, sin ellos, donde toque. Con un jugador lo avanza `advance`. */
    meteor: (x?: number, z?: number) => dev({ op: 'meteor', x, z }, () => sim().meteor(x, z)),
    /** El meteorito que haya, cayendo o en el suelo. */
    meteorState: () => sim().worldEvents.meteor,
    /** Con un jugador devuelve su id; en red aparece en el siguiente `snap`. */
    spawnEnemy: (x: number, z: number, enemy: EnemyType = 'goblin') => dev({ op: 'spawnEnemy', x, z, enemy }, () => sim().enemies.spawnAt(x, z, enemy).id),
    /** Con un jugador: el enemigo `id` empieza ya su ataque especial `attack` (p. ej. `special(3, 'smash')`); devuelve si ha podido. */
    special(id: number, attack: SpecialId) {
      localOnly('forzar un ataque especial')
      return sim().enemies.forceSpecial(id, attack)
    },
    /** Gira la cámara hacia el enemigo sin mover al jugador; devuelve si queda apuntado (en red, en una promesa). */
    aimAtEnemy(id: number) {
      const e = sim().enemies.list.find((en) => en.id === id)
      if (!e) return false
      const p = player()
      const dx = e.pos.x - p.pos.x
      const dz = e.pos.z - p.pos.z
      const dy = enemyFloor(sim().island, e.pos.x, e.pos.z) + enemyAimHeight(e.type, e.look) - (p.pos.y + EYE_HEIGHT)
      const yaw = Math.atan2(-dx, -dz)
      const pitch = Math.atan2(dy, Math.hypot(dx, dz))
      // En red solo cambia la mirada, que es del cliente: el objetivo sale del siguiente paso.
      if (game.net) {
        game.setLook(yaw, pitch)
        return frames().then(() => slot().target?.kind === 'enemy' && slot().target?.id === id)
      }
      game.teleport(p.pos.x, p.pos.z, yaw, pitch)
      sim().interaction.updateTarget(slot())
      game.advance(0)
      return slot().target === e
    },
    hand: () => ({ item: game.handheld.item, action: game.handheld.action }),
    /** La altura del suelo de la isla de la partida. */
    heightAt: (x: number, z: number) => sim().island.heightAt(x, z),
    /** La semilla de la isla de la partida. */
    island: () => sim().island.seed,
    /** La escena, para medir qué cuesta cada cosa (ocultándola y con `renderCost`). */
    scene: () => game.scene,
    camera: () => game.camera,
    /** Los lagos de la isla de la partida (centro y radio). */
    lakes: () => sim().island.lakes,
    clock: () => ({ day: sim().clock.day, phase: sim().clock.phase }),
    /** Salta a una hora del día actual (0 = amanecer, redondeada al tick) y renderiza. */
    setPhase: (phase: number) =>
      dev({ op: 'setPhase', phase }, () => {
        sim().setPhase(phase)
        game.advance(0)
      }),
    /** Salta al día `day` (desde 1) a la misma hora, para probar las noches de un día concreto, y renderiza. */
    setDay: (day: number) => {
      // En red, un día no válido hace que la sala expulse al jugador.
      if (!Number.isInteger(day) || day < 1) throw new Error(`el día debe ser un entero desde 1`)
      return dev({ op: 'setDay', day }, () => {
        sim().setDay(day)
        game.advance(0)
      })
    },
  }

  window.__debug = api
  return api
}

export type DebugApi = ReturnType<typeof installDebug>
