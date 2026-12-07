import * as THREE from 'three'
import { GameAudio, listenerFor, type EnemySoundInfo } from '../audio/gameAudio'
import { Sound } from '../audio/sound'
import { createScene, updateSky, type Sky } from '../scene'
import { PropView, CULL_DISTANCE, LOD_DISTANCE } from '../view/PropView'
import { EnemyView } from '../view/EnemyView'
import { EnemyModels } from '../view/enemyModels'
import { loadWeapons } from '../view/weapons'
import { PickupView } from '../view/PickupView'
import { MeteorView } from '../view/MeteorView'
import { SpawnSmokeView } from '../view/SpawnSmokeView'
import { HazardView } from '../view/HazardView'
import { AttackFxView, type Impact } from '../view/AttackFxView'
import { ProjectileView } from '../view/ProjectileView'
import { StructureView } from '../view/StructureView'
import { autoSkin } from '../net/skins'
import { loadSkin } from '../ui/skin'
import { loadCharacter, preloadCharacter } from '../view/characters'
import { LoadTracker } from './loadTracker'
import { MenuStage } from '../view/menuStage'
import { DecorView } from '../view/DecorView'
import { FishView } from '../view/FishView'
import { loadNature, type NatureModels } from '../view/nature'
import { RemotePlayerView } from '../view/RemotePlayerView'
import type { SimEvent } from '../sim/events'
import { isCommon } from '../sim/enemies'
import { clockOf, DIFFICULTY_DEFS, type Difficulty } from '../sim/match'
import { TRAIT_NAMES } from '../sim/threat'
import { BiomeNotice } from '../ui/biomeNotice'
import { BossWatch } from '../ui/bossWatch'
import { compassName } from '../ui/minimap'
import { usableNear } from '../sim/builds'
import { maxHealthOf } from '../sim/boosts'
import { armorCode } from '../sim/equipment'
import { boardingBanner, clockTexts, lightText, planeText, threatText } from '../ui/clockText'
import { stationPrompt, usePrompt } from '../ui/usePrompt'
import { resultLines } from '../ui/results'
import { Hud } from '../ui/hud'
import { MenuScreens } from '../ui/menu/MenuScreens'
import { installCoreScreens } from '../ui/menu/views'
import { bloodOf, moonPhaseOf, skyPhase, sunDirection } from '../world/daycycle'
import { euclideanModulo } from '../sim/world/daycycle'
import { BIOME_NAMES } from '../sim/world/biomes'
import type { Island } from '../sim/world/island'
import { createTerrain } from '../world/terrain'
import { enemyFloor, WATER_LEVEL } from '../sim/world/terrain'
import { isLitCampfire, placeableOf, structureSpot, warmAt, type Structure, type StructureKind, type StructureSpot } from '../sim/structures'
import { warmHeals } from '../sim/survival'
import { CONSUMABLE_DEFS, ENEMY_DEFS, EYE_HEIGHT, HEALTH_MAX, HUNGER_MAX, MAX_FRAME_DT, MAX_STEPS_PER_FRAME, MOUSE_SENSITIVITY, STAMINA_MAX, STEP, WADE_DEPTH, type EnemyType } from '../sim/constants'
import { inputButtons, type ActionData } from '../sim/commands'
import { aimedStation, CLIENT_STATION_RANGE, clientCraftWorld, sendableActions } from '../ui/recipes'
import { missingTool, swingFeedback } from '../ui/tools'
import { enemyChest, enemyImpact, propImpact, rayTo, type Ray, type StruckEnemy } from '../view/strikeImpact'
import { hitEfficacy } from '../sim/tiers'
import type { PropKind } from '../sim/props'
import { Handheld } from './handheld'
import { CameraShake, strikePunch } from './shake'
import { Daze } from './daze'
import { Input } from './input'
import { harvestable, holdsFood, interactActions, stepActions, type InventoryFocus } from './actions'
import { anyOf, bindingLabel, type Bindings } from './bindings'
import { acceptsKeys, afterLockChange, escapeResumes, inGame, POINTER_LOCK_COOLDOWN_MS, rotatesCamera, showsCrosshair, type GameState } from './states'
import { loadSettings, saveSettings, SETTING_RANGES, type Settings } from './settings'
import { interpolate, NO_INPUT, rotatePlayer, type PlayerInput } from '../sim/player'
import { splitRects } from './splitLayout'
import { LocalPlayerView } from './localPlayer'
import { GAMEPAD_BINDINGS, GamepadInput, PAD } from './gamepad'
import type { PlayerSlot, Simulation } from '../sim/Simulation'
import { LocalMultiSession, LocalSession, type MoveInput, type Session } from '../net/session'
import type { NetSession } from '../net/netSession'
import type { Notice, RemotePlayer } from '../net/client'
import type { MatchInfo } from '../net/protocol'
import type { Shown } from '../net/interp'
import { pickNameTags, type PlayerRow } from '../ui/multiplayerHud'
import { playerCss } from '../ui/playerColor'

export type { GameState } from './states'

/** Con `prefers-reduced-motion` no se mueve la cámara: el golpe se sigue viendo y oyendo. */
function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Fase hasta la que la luna sigue asomando tras el amanecer (y aún es la de la noche anterior). */
const MOON_SETTING = 0.05
/** Segundos que tarda en cerrarse la niebla de la Noche Eterna. */
const ETERNAL_FOG_TIME = 12
/** El faro encendido abre la niebla en toda la isla, sea cual sea su tamaño: hasta aquí no hay, y desde aquí ya está cerrada. */
/** Por el tamaño de la isla: hasta aquí el faro abre la niebla del todo, y desde aquí ya no. */
const LIGHTHOUSE_CLEAR = 0.55
const LIGHTHOUSE_REACH = 0.75
/** Con qué rapidez se nota la luz del faro al encenderlo o apagarlo. */
const LIGHTHOUSE_FADE = 1.5


const SHADOW_LOOK_AHEAD = 25
// Distancia a la que deja de oírse una fogata.
const CAMPFIRE_HEARING = 14
/** Lo que dice el aviso al tener una estructura en la mano. */
const PLACE_PROMPT: Record<StructureKind, string> = {
  campfire: 'Clic para colocar la fogata',
  lighthouse: '',
  distiller: 'Clic para colocar el destilador',
  totem: '',
  plane: '',
  grave: '',
  merchant: '',
  workbench: 'Clic para colocar la mesa de trabajo',
  furnace: 'Clic para colocar el horno',
  anvil: 'Clic para colocar el yunque',
}
/** Milisegundos en que el `enemyHit` de un golpe que ya se vio (el predicho, en red) no lo repite. */
const STRUCK_WINDOW = 600
/** Hacia dónde mira la cámara, para el golpe del jugador local. */
const strikeDir = new THREE.Vector3()
/** Segundos que se ve "Necesitas pico de madera" tras golpear algo que no se puede con lo que se lleva. */
const TOOL_WARNING_TIME = 1.5
/** La pantalla de carga no espera más que esto a los modelos (los que falten se ven al llegar). */
const LOADING_MAX_MS = 15_000
/** Los nombres flotan algo por encima de la cabeza. */
const NAME_HEIGHT = EYE_HEIGHT + 0.55
/** Por encima del suelo a esta altura (m), otro jugador está en el aire o flotando: sus pasos no suenan. */
const REMOTE_GROUNDED = 0.2
/** Cámara del espectador: por detrás y por encima del jugador al que mira, y lo que tarda en girar con él. */
const SPECTATOR_BACK = 3.5
const SPECTATOR_UP = 0.9
const SPECTATOR_TURN = 5

/** Solo desarrollo: con `?noaa=1` el contexto se crea sin MSAA (es un atributo que no se puede cambiar después). */
function devAntialias(wanted: boolean): boolean {
  if (!import.meta.env.DEV) return wanted
  return wanted && new URLSearchParams(location.search).get('noaa') !== '1'
}

/**
 * El cliente: convierte la entrada en comandos para la sesión y dibuja, suena y muestra lo que pasa.
 * El estado de la partida vive en `session.sim`; Game solo lo lee (salvo los trucos de debug).
 *
 * Con un jugador (LocalSession) los pasos fijos salen de un acumulador. En red (NetSession) el ritmo lo marca su
 * reloj, `sim` es un espejo y hay más que presentar: los eventos del servidor que tratan del jugador local (al
 * llegar, con sonido) y los de los demás (en el tick de render, con sonido según dónde pasan). Muerto en una sala,
 * mira a los demás (`spectating`, Tab cambia) hasta que el servidor lo hace reaparecer.
 *
 * Con la pantalla de inventario abierta (`inventory`) el ratón está suelto, pero se sigue en partida: el jugador
 * se queda quieto y solo manda lo que genera la pantalla (`move`, `craft`), y la red y la simulación siguen.
 */
export class Game {
  readonly renderer: THREE.WebGLRenderer
  readonly camera: THREE.PerspectiveCamera
  readonly scene: THREE.Scene
  /** Se cambia con setSession (al entrar en una sala o volver a jugar solo). */
  session: Session = new LocalSession()
  /** Se rehace con las colocaciones de cada sesión (ver buildPropView). */
  propView: PropView
  /** Los modelos de naturaleza, cuando llegan, y la decoración que sale de ellos (se rehace con los props). */
  private nature: NatureModels | null = null
  private decor: DecorView | null = null
  readonly hud: Hud
  /** Las pantallas del menú: inicio, sala, pausa, muerte, resultados, ajustes y controles. */
  readonly menu: MenuScreens
  readonly input: Input
  /** Los modelos animados de los mobs: se descargan la primera vez que sale uno de cada tipo (los trasgos, ya al empezar). */
  private enemyModels = new EnemyModels()
  readonly enemyView = new EnemyView(this.enemyModels)
  readonly pickupView = new PickupView()
  readonly projectileView = new ProjectileView()
  readonly meteorView = new MeteorView()
  readonly smokeView = new SpawnSmokeView()
  readonly hazardView = new HazardView()
  readonly attackFx = new AttackFxView()
  readonly fishView = new FishView()
  readonly structureView: StructureView
  readonly remotePlayers = new RemotePlayerView(loadCharacter)
  /** El fondo del menú: el personaje en la isla y la cámara que gira a su alrededor. */
  readonly menuStage = new MenuStage(loadCharacter, () => this.ownSkin())
  /** La skin guardada en el navegador, leída una vez: es la que se manda al entrar en una sala. */
  private savedSkin = loadSkin()
  /** Los modelos que se esperan al abrir el juego: la pantalla de carga los cuenta. */
  readonly loads = new LoadTracker()
  readonly settings: Settings = loadSettings()
  readonly sound = new Sound()
  private audio = new GameAudio(this.sound)
  /** El aviso de "Necesitas …" tras un golpe que no hace nada: a qué tipo de prop y los segundos que le quedan. */
  private toolWarning: { kind: PropKind | null; left: number } = { kind: null, left: 0 }
  /** Dónde estaba cada enemigo en el último frame, y a quién se le acaba de ver el golpe de quién (para `sweepFx`). */
  private enemiesSeen = new Map<number, Omit<StruckEnemy, 'floor'>>()
  private struck = new Map<string, number>()
  readonly handheld = new Handheld(window.innerWidth / window.innerHeight)

  state: GameState = 'menu'
  /** Con reloj manual, la simulación solo avanza con advance() (debug y pruebas). */
  manualClock = false
  /** Escala de tiempo de la partida local (1 normal, 0.5 lento, 0 pausa). Inerte por defecto. */
  timeScale = 1
  /** Gancho de solo lectura para la arena de desarrollo: recibe cada tanda de eventos presentada. */
  onEvents: ((events: readonly SimEvent[]) => void) | null = null
  inputOverride: Partial<PlayerInput> | null = null
  attackOverride: boolean | null = null
  useOverride: boolean | null = null
  /** Al cambiar de estado o de partida (el lobby se rehace). */
  onchange: (() => void) | null = null
  /**
   * Solo desarrollo: con 2–4, dibuja esa cantidad de vistas en los rectángulos de `splitRects` en lugar de la
   * vista única. Sirve para medir el coste de la pantalla dividida antes de implementarla (ver `debugSplit.ts`).
   */
  splitPreview: number | null = null
  /** Metros a los que se separan entre sí las cámaras de prueba. */
  splitSpread = 30
  /** Un solo pase de sombras por frame (lo que se recomienda); con `false`, uno por vista (el caso malo). */
  splitShadowOnce = true
  private splitCameras: THREE.PerspectiveCamera[] = []
  /** Jugadores locales extra (P2–P4) de la pantalla dividida; vacío en solo y en red. */
  private localViews: LocalPlayerView[] = []
  /** Lo elegido al empezar la partida local, para poder repetirla o cerrarla al terminar. */
  private localSetup: { count: number; names: string[]; pads: (number | null)[] } | null = null
  /** Si el jugador principal también juega con mando (4 mandos), este es su input. */
  private primaryGamepad: GamepadInput | null = null
  private readonly container: HTMLElement
  /** Rectángulos del reparto local, para depuración y para el HUD. */
  private localRects: { x: number; y: number; w: number; h: number }[] = []
  /** Fondo borroso de las bandas de 3 jugadores. */
  private blurA: THREE.WebGLRenderTarget | null = null
  private blurB: THREE.WebGLRenderTarget | null = null
  private blurScene: THREE.Scene | null = null
  private blurCamera: THREE.OrthographicCamera | null = null
  private blurMaterial: THREE.ShaderMaterial | null = null
  private blurQuad: THREE.Mesh | null = null
  private blurSize = { w: 0, h: 0 }
  private wideCamera = new THREE.PerspectiveCamera()

  private sky: Sky
  private water: THREE.Mesh
  /** La malla de la isla que se ve, y cuál es: cambia con la de la partida (`syncIsland`). */
  private terrain: THREE.Mesh
  private shownIsland: Island
  private acc = 0
  private lastTime: number | null = null
  private renderPos = { x: 0, y: 0, z: 0 }
  /**
   * Hacia donde mira la cámara. El ratón la gira por frame (a la frecuencia del monitor, no por paso fijo)
   * y cada paso se manda en el `Move`.
   */
  private look = { yaw: 0, pitch: 0 }
  /** Tras empezar o reanudar, el jugador se dibuja donde está, sin interpolar desde antes de la pausa. */
  private snapPlayer = true
  private shadowCenter = new THREE.Vector3()
  /** Cuánto se nota el faro encendido, de 0 a 1: la luz entra y se va poco a poco. */
  private lighthouseGlow = 0
  private spot: StructureSpot = { x: 0, y: 0, z: 0, valid: false }
  private sun = new THREE.Vector3()
  /** Acciones de `__debug` y de la pantalla de inventario (select, move, craft) para el siguiente paso. */
  private queued: ActionData[] = []
  private biomeNotice = new BiomeNotice()
  private bossWatch = new BossWatch()
  private shake = new CameraShake()
  /** Aturdido por una flecha: la cámara se tambalea y la pantalla se nubla con el borde azul (`.daze`). */
  private daze = new Daze()
  private dazeOverlay = document.createElement('div')
  private dazeShown = 0
  /** Ardiendo por el fuego del Guardián: los bordes de la pantalla arden y tiemblan (`.burn`) mientras dura. */
  private burnOverlay = document.createElement('div')
  private burnShown = 0
  /** Las estaciones al fabricar, como las ve el cliente (con margen): para el filtro de envío y la pantalla. */
  private craftWorld = clientCraftWorld(() => this.sim.structures.list)
  /** Dónde un mob ya no hace pie y nada (la regla de la simulación): ahí sus pasos son chapoteos. */
  private mobSwimming = (x: number, z: number) => this.sim.island.heightAt(x, z) < WATER_LEVEL - WADE_DEPTH
  /** El nombre de la tecla de uso en los avisos: se calcula al asignarla, no en cada frame. */
  private useKey = bindingLabel(this.settings.bindings.use)
  /** El `worldVersion` del cliente en red que ya refleja la vista de los props. */
  private worldVersion = -1
  /** `performance.now()` al entrar en pausa: Esc no reanuda hasta pasarse la pulsación que la provocó. */
  private pausedAt = 0
  /** La estación cuyas ranuras enseña la pantalla de inventario (null: las recetas). */
  private openStationId: number | null = null
  /** Con el inventario abierto, se mantiene `R`: el ratón gira la cámara y no toca la pantalla. */
  private inventoryLook = false
  private projected = new THREE.Vector3()
  /** El `generation` de la sesión en red que ya refleja la vista (sube al reconectar). */
  private netGeneration = 0
  /** Espectador: a quién mira y hacia dónde mira la cámara (sigue su yaw con retraso). */
  private spectated: number | null = null
  private spectatorYaw = 0
  private snapSpectator = true
  /** Todos muertos en la sala: el día al que se llegó, hasta que acaba la partida. */
  private gameOverDay: number | null = null
  /** La fase de la sala que ya refleja el estado de Game. */
  private matchPhase: MatchInfo['phase'] | null = null

  constructor(container: HTMLElement) {
    this.container = container
    // El MSAA es un atributo del contexto WebGL y no se puede cambiar con él ya creado: por eso el ajuste del
    // panel se guarda y se aplica al recargar la página, no al momento.
    this.renderer = new THREE.WebGLRenderer({ antialias: devAntialias(this.settings.antialias) })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    // Ajuste guardado: el mapa de sombras nace con el valor que dejó el jugador (se cambia en caliente con `setShadowsEnabled`).
    this.renderer.shadowMap.enabled = this.settings.shadows
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    // Se borra a mano en render(): la mano se dibuja encima del mundo sin borrar el color.
    this.renderer.autoClear = false
    container.appendChild(this.renderer.domElement)
    this.dazeOverlay.className = 'daze'
    container.appendChild(this.dazeOverlay)
    this.burnOverlay.className = 'burn'
    container.appendChild(this.burnOverlay)
    // El meteorito pequeño del Guardián hace temblar el suelo al caer.
    this.attackFx.onImpact = (x, z) => this.shake.start(Math.hypot(x - this.renderPos.x, z - this.renderPos.z))

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.1, 600)
    this.camera.rotation.order = 'YXZ'

    const { scene, sky, water, terrain } = createScene(this.sim.island)
    this.terrain = terrain
    this.shownIsland = this.sim.island
    this.scene = scene
    this.sky = sky
    this.sky.view.setPixelRatio(this.renderer.getPixelRatio())
    this.water = water
    this.propView = this.buildPropView(null)
    // Mientras no llegan (o si fallan) se ven las formas de siempre.
    this.loads.track(loadNature()).then(
      (models) => {
        this.nature = models
        this.propView = this.buildPropView(this.propView)
      },
      (error) => console.warn('No se han podido cargar los modelos de naturaleza', error),
    )
    this.structureView = new StructureView(scene)
    scene.add(this.enemyView.group, this.pickupView.group, this.projectileView.group, this.meteorView.group, this.smokeView.group, this.hazardView.group, this.attackFx.group, this.fishView.group, this.remotePlayers.group, this.menuStage.group)
    this.enemyView.setShadowsEnabled(this.settings.shadows)
    this.lookFromPlayer()

    this.hud = new Hud(container)
    this.hud.minimap.setViewRadius(this.settings.mapRadius)
    this.hud.net.onsay = (text) => this.net?.client.say(text)
    this.hud.inventory.onmove = (from, to) => this.queueAction({ kind: 'move', from, to })
    this.hud.inventory.ondrop = (slot, all) => this.queueAction({ kind: 'drop', slot, all })
    this.hud.inventory.onstation = (action) => this.queueAction(action)
    this.hud.inventory.onshop = (action) => this.queueAction(action)
    this.hud.inventory.onequip = (action) => this.queueAction(action)
    this.hud.inventory.oncraft = (recipe, times) => {
      for (let i = 0; i < times; i++) this.queueAction({ kind: 'craft', recipe })
    }
    this.hud.inventory.onclose = () => this.closeInventory()
    // Esc no es un gesto que permita recapturar el ratón: se queda en pausa.
    this.hud.inventory.onescape = () => this.setState('paused')
    // Mantener la tecla de mirar con el inventario abierto: la cámara gira sin tocar la pantalla.
    this.hud.inventory.onlook = (on) => this.setInventoryLook(on)
    this.bindInventory()
    this.sound.setVolume(this.settings.volume)
    this.hud.setInMenu(this.state === 'menu')
    this.menu = new MenuScreens(container, this)
    installCoreScreens(this.menu)
    // Los trasgos salen la primera noche: que su modelo ya esté al anochecer. Las armas de verdad: hasta que llegan
    // se ven las hechas en código. El personaje, el del fondo del menú. Todo cuenta para la pantalla de carga.
    this.loads.track(this.enemyModels.preload(['goblin', 'spearGoblin'])).catch(() => {})
    this.loads.track(loadWeapons()).then(() => this.handheld.refresh(), () => {})
    this.loads.track(preloadCharacter(this.ownSkin())).catch(() => {})
    this.loads.onChange = () => this.menu.refresh()
    window.setTimeout(() => this.menu.endLoading(false), LOADING_MAX_MS)
    this.menu.refresh()

    this.input = new Input(this.renderer.domElement, {
      isPlaying: () => this.state === 'playing',
      acceptsKeys: () => acceptsKeys(this.state),
      keepsKeys: () => this.state === 'inventory',
      onLockChange: (locked, purpose) => {
        // En modo cámara del inventario (`R`) se captura el ratón para girar sin topes: capturarlo no cierra la
        // pantalla. Si se concede tarde (ya se soltó `R`), tampoco: se suelta y se sigue en el inventario.
        if (locked && this.state === 'inventory' && purpose === 'camera') {
          if (this.inventoryLook) return
          document.exitPointerLock()
          return
        }
        // Si la captura del modo cámara se pierde con `R` aún pulsada (Esc del navegador), se deja de mirar para no
        // quedarse avisando. Sin captura, el ratón vuelve a la pantalla.
        if (!locked && this.state === 'inventory' && this.inventoryLook) {
          this.setInventoryLook(false)
          this.hud.inventory.cancelCamera()
          return
        }
        const next = afterLockChange(this.state, locked)
        if (next) this.setState(next)
        // Muerto con un jugador la pantalla final necesita el ratón suelto para sus botones.
        else if (locked) document.exitPointerLock()
      },
    }, this.settings.bindings)
    this.applyBindings()
    // Con el inventario abierto el ratón ya está suelto: ocultar la pestaña o cambiar de ventana no cambiaría el
    // estado, y en red se seguiría en partida y al volver se re-simularían de golpe todos los ticks perdidos.
    const leave = () => {
      if (this.state === 'inventory') this.setState('paused')
    }
    window.addEventListener('blur', leave)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) leave()
    })

    // Esc también reanuda, además de "Continuar". Va en `keyup` y no en `keydown`: Chrome suelta la captura
    // con el Esc aún pulsado, y si se le pide recapturar mientras ese mismo evento sigue en curso la concede y la
    // suelta al instante (la pausa parpadea y no se sale de ella). Al soltar la tecla ya ha terminado. Va antes que
    // el listener de la pantalla de inventario, así que desde allí Esc pausa y no reanuda en la misma pulsación.
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Escape') return
      // En una sub-pantalla de la pausa (ajustes, controles) Esc vuelve a la pausa, no reanuda.
      if (!this.menu.escapeResumes()) return
      if (escapeResumes(this.state, performance.now() - this.pausedAt)) void this.resumeByEscape()
    })

    // Zoom del minimapa con + y −. Fuera del cauce de las pulsaciones de `Input` (que alimenta los pasos fijos de
    // la simulación): el zoom es de la vista, y así también responde con el inventario abierto.
    window.addEventListener('keydown', (e) => {
      if (e.repeat || !inGame(this.state) || types(e.target)) return
      const step = e.code === 'Equal' || e.code === 'NumpadAdd' ? 1 : e.code === 'Minus' || e.code === 'NumpadSubtract' ? -1 : 0
      if (step) this.zoomMap(step)
    })

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight
      this.camera.updateProjectionMatrix()
      this.handheld.setAspect(this.camera.aspect)
      this.renderer.setSize(window.innerWidth, window.innerHeight)
      if (this.localViews.length) this.layoutLocalViews()
    })

    this.renderer.setAnimationLoop((time) => this.frame(time))
  }

  /** El estado de la partida, para leerlo. Se cambia con comandos a través de `session`. */
  get sim(): Simulation {
    return this.session.sim
  }

  /** El jugador de este cliente. */
  get slot(): PlayerSlot {
    return this.session.slot
  }

  /** La sesión en red, si se está jugando en una sala. */
  get net(): NetSession | null {
    return this.session.networked ? (this.session as NetSession) : null
  }

  /** Cambia de partida (entrar en una sala, o volver a jugar solo): la vista se rehace desde la nueva. */
  setSession(session: Session) {
    if (session === this.session) return
    this.net?.close()
    this.localSetup = null
    this.disposeLocalViews()
    this.session = session
    this.bindInventory()
    this.propView = this.buildPropView(this.propView)
    this.resetViews()
    this.worldVersion = -1
    // El espectador es de la sala que se deja: en la nueva se vuelve a decidir con su `you`.
    if (this.state === 'spectating') this.state = 'playing'
    this.hud.setCrosshair(showsCrosshair(this.state))
    this.netGeneration = this.net?.generation ?? 0
    this.gameOverDay = null
    this.matchPhase = this.net?.client.match?.phase ?? null
    this.menu.results = null
    this.menu.voted = false
    this.lookFromPlayer()
    this.acc = 0
    this.snapPlayer = true
    this.placeCamera(this.slot.player.pos)
    // En el menú o en pausa no predice ni envía: al empezar a jugar pide el estado.
    if (!inGame(this.state)) this.net?.suspend()
    this.hud.net.setVisible(this.net !== null)
    this.menu.overlay = null
    this.menu.refresh()
    this.onchange?.()
  }

  /** `overlay`: el aviso que va con el nuevo estado (`ready`, la cuenta atrás), en el mismo repintado. */
  setState(state: GameState, overlay: 'ready' | null = null) {
    if (state === 'playing' && this.state !== 'playing' && this.state !== 'inventory') {
      // Al empezar, reanudar o reaparecer no se interpola desde la posición de antes (al cerrar el inventario sí:
      // la simulación no se ha parado).
      this.snapPlayer = true
      this.acc = 0
    }
    // El espectador registra teclas que solo consume con ticks: las que queden no se aplican al reaparecer.
    if (state === 'playing' && this.state === 'spectating') this.input.takePresses()
    if (state === 'spectating') this.snapSpectator = true
    // Lo que se pidió en la pantalla justo antes de pausar (Esc, otra pestaña) no se manda al volver, minutos después.
    if (this.state === 'inventory' && state === 'paused') this.queued.length = 0
    // Al abrir el inventario se sigue andando con lo que se mantiene pulsado; lo demás se olvida.
    if (state === 'inventory' && this.state === 'playing') this.input.clearActions()
    else if (state !== 'playing') this.input.clear()
    // Al salir del inventario se deja de mirar con `R`, aunque la tecla siga pulsada.
    if (state !== 'inventory' && this.inventoryLook) this.setInventoryLook(false)
    if (!inGame(state)) this.hud.net.closeChat()
    this.hud.setCrosshair(showsCrosshair(state, this.inventoryLook))
    this.hud.setInMenu(state === 'menu')
    // En red la pausa es solo local: el jugador pasa a ausente y la partida sigue. El espectador y el inventario
    // siguen conectados.
    if (inGame(state)) this.net?.wake()
    else this.net?.suspend()
    if (state === 'paused') this.pausedAt = performance.now()
    this.state = state
    this.hud.inventory.setOpen(state === 'inventory')
    if (state !== 'inventory') this.openStationId = null
    this.menu.overlay = overlay
    this.menu.refresh()
    this.onchange?.()
  }

  /** Empieza o reanuda: captura el ratón (hace falta un gesto del usuario, como un clic). */
  async play() {
    // El clic es el gesto que permite al navegador empezar a sonar.
    this.sound.unlock()
    // Si P1 juega con mando no hay ratón que capturar: se entra directamente.
    if (this.primaryGamepad) {
      if (this.input.locked) document.exitPointerLock()
      this.setState('playing')
      return
    }
    const ok = await this.input.requestLock()
    if (ok) return
    this.menu.showRetry()
  }

  /**
   * Reanudar con Esc. Chrome rechaza recapturar el ratón durante ~1,25 s después de que el usuario la soltara con
   * Esc, y un doble Esc a velocidad normal cae siempre dentro de esa ventana: en vez de acabar en el aviso de "haz
   * clic", se reintenta una vez al pasar. Si también falla, `play()` sí enseña ese aviso.
   */
  private async resumeByEscape() {
    this.sound.unlock()
    if (await this.input.requestLock()) return
    window.setTimeout(() => {
      if (this.state === 'paused') void this.play()
    }, POINTER_LOCK_COOLDOWN_MS)
  }

  /** Partida nueva: inventario vacío, isla restaurada y jugador en el punto de aparición. En red no hace nada (la isla es del servidor). */
  restart() {
    if (this.net) return
    this.session.reset()
    this.afterReset()
  }

  /** Partida nueva en solitario, con su dificultad, y a jugar. */
  async playSolo(difficulty: Difficulty) {
    // Si se viene de una partida local (o de una sala), la sesión actual no es un LocalSession de un jugador.
    let session: LocalSession
    if (this.session instanceof LocalSession) session = this.session
    else {
      session = new LocalSession()
      this.setSession(session)
    }
    session.start({ players: 1, difficulty })
    this.afterReset()
    await this.play()
  }

  /**
   * Empieza una partida local de `count` jugadores en pantalla dividida. P1 puede usar teclado y ratón o un mando;
   * los demás, mando. `pads` es el índice asignado a cada jugador (null en P1 = teclado y ratón).
   */
  startLocal(count: number, names: readonly string[] = [], pads: readonly (number | null)[] = []) {
    const session = new LocalMultiSession(count)
    session.start({ players: count, difficulty: 'normal' })
    this.setSession(session)
    this.localSetup = { count, names: [...names], pads: [...pads] }
    const clean = (index: number) => names[index]?.trim() || `Jugador ${index + 1}`
    this.hud.setName(clean(0))
    // Sin asignación explícita: si hay mandos para todos, P1 también juega con mando; si no, P1 teclado y ratón.
    const connected = Array.from(navigator.getGamepads?.() ?? []).flatMap((pad, index) => (pad?.connected ? [index] : []))
    const primary = pads.length ? pads[0]! : connected.length >= count ? connected[0]! : null
    this.primaryGamepad?.destroy()
    this.primaryGamepad = primary === null ? null : new GamepadInput(primary, this.bindingsForPad(0))
    this.hud.inventory.keyboard = this.primaryGamepad === null
    if (this.primaryGamepad && this.input.locked) document.exitPointerLock()
    const extras = pads.length ? pads.slice(1) : connected.length >= count ? connected.filter((index) => index !== primary) : connected
    this.localViews = session.slots
      .slice(1)
      .map((slot, index) => {
        const assigned = extras[index]
        const gamepad = assigned === undefined ? undefined : assigned
        return new LocalPlayerView(slot, this.container, gamepad ?? -1, this.settings.fov, clean(index + 1), this.bindingsForPad(index + 1))
      })
    this.useKey = bindingLabel((this.primaryGamepad?.bindings ?? this.settings.bindings).use)
    this.snapPlayer = true
    this.acc = 0
    // 3–4 vistas van con calidad de rendimiento: LOD y distancia de dibujado más cortos. Sombras y vegetación
    // siguen sus ajustes (también aquí): encendidas en una iGPU pueden bajar los FPS.
    const low = count >= 3
    this.propView.lodDistance = low ? 25 : LOD_DISTANCE
    this.propView.cullDistance = low ? 200 : CULL_DISTANCE
    this.applyVisualQuality()
    // 4 vistas a 1080p nativo no caben en una iGPU: se baja un poco la resolución interna (el HUD sigue nítido).
    const scale = count >= 4 ? 0.85 : count === 3 ? 0.9 : 1
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * scale)
    this.setState('playing')
    this.layoutLocalViews()
    this.menu.overlay = null
    this.menu.refresh()
  }

  /** Estado del modo local, para el arranque de desarrollo y las pruebas (no lo usa el juego). */
  localDebug() {
    return {
      players: 1 + this.localViews.length,
      state: this.state,
      primaryPad: this.primaryGamepad !== null,
      rects: this.localRects,
      views: this.localViews.map((view) => ({
        id: view.slot.id,
        state: view.state,
        alive: view.slot.alive,
        connected: view.input.connected,
        look: { ...view.look },
        pos: { ...view.renderPos },
      })),
    }
  }

  /** Si se está en una partida local de 2–4 (o en su pantalla final, antes de volver al inicio). */
  get localMatch(): boolean {
    return this.localSetup !== null
  }

  /** Cuántos jugadores tiene la partida local: también al terminar, cuando las vistas ya se han cerrado. */
  get localPlayerCount(): number {
    return this.localViews.length ? 1 + this.localViews.length : (this.localSetup?.count ?? 1)
  }

  /** El índice del mando asignado a un jugador local (null: P1 con teclado y ratón, o sin asignación). */
  localPadFor(player: number): number | null {
    return this.localSetup?.pads[player] ?? null
  }

  /** Vuelve a jugar la misma partida local, con los mismos jugadores y mandos. */
  replayLocal() {
    const setup = this.localSetup
    if (!setup) return this.restart()
    this.startLocal(setup.count, setup.names, setup.pads)
  }

  /**
   * Vuelve al inicio tras una partida local: cierra las vistas extra y deja una sesión de un jugador, para que el
   * menú recupere toda la pantalla. Sin partida local, solo reinicia (el comportamiento de siempre en solitario).
   */
  quitToMenu() {
    if (!this.localMatch) return this.restart()
    this.localSetup = null
    this.setSession(new LocalSession())
    this.setState('menu')
  }

  /** Los botones de mando de un jugador local (0–3), con los de siempre si su configuración falta. */
  private bindingsForPad(player: number): Bindings {
    return this.settings.padBindings[player] ?? GAMEPAD_BINDINGS
  }

  /** Quita las vistas extra y devuelve el HUD principal a pantalla completa. */
  private disposeLocalViews() {
    this.primaryGamepad?.destroy()
    this.primaryGamepad = null
    this.hud.inventory.keyboard = true
    this.useKey = bindingLabel(this.settings.bindings.use)
    if (!this.localViews.length) return
    for (const view of this.localViews) view.dispose()
    this.localViews = []
    this.localRects = []
    this.hud.setViewport(null)
    this.hud.setName(null)
    this.propView.lodDistance = LOD_DISTANCE
    this.propView.cullDistance = CULL_DISTANCE
    // Cerrar la pantalla dividida no toca los ajustes: sombras y vegetación siguen como los dejó el jugador.
    this.applyVisualQuality()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.disposeBlur()
    this.camera.aspect = window.innerWidth / window.innerHeight
    this.camera.updateProjectionMatrix()
    this.handheld.setAspect(this.camera.aspect)
  }

  /** Reparte la pantalla entre el jugador principal y los extra, y ajusta cámaras y HUDs. */
  private layoutLocalViews() {
    const total = 1 + this.localViews.length
    if (total < 2) {
      this.hud.setViewport(null)
      return
    }
    const rects = splitRects(total, window.innerWidth, window.innerHeight)
    this.localRects = rects
    const first = rects[0]!
    this.hud.setViewport(first)
    this.camera.aspect = first.w / first.h
    this.camera.updateProjectionMatrix()
    this.handheld.setAspect(this.camera.aspect)
    this.localViews.forEach((view, i) => view.setViewport(rects[i + 1]!))
  }

  /** La isla acaba de volver a empezar: la vista la sigue. */
  private afterReset() {
    this.resetViews()
    this.menu.setResults(null)
    this.lookFromPlayer()
    this.acc = 0
    this.placeCamera(this.slot.player.pos)
    if (this.state === 'dead') this.setState('menu')
  }

  /** Rendirse: con un jugador se acaba aquí; en una sala es un voto. */
  surrender() {
    this.present(this.session.surrender())
  }

  /**
   * Una acción para el siguiente paso, como si se hubiera pulsado su tecla (`__debug.select`/`craft`/`move` y la
   * pantalla de inventario). Los `craft` que la predicción da por fallidos no se llegan a mandar (`sendableActions`).
   */
  queueAction(action: ActionData) {
    this.queued.push(action)
  }

  /** Orienta la cámara (y lo que se manda en cada `Move`). */
  setLook(yaw: number, pitch: number) {
    this.look.yaw = yaw
    this.look.pitch = pitch
  }

  /** Aplica los ajustes actuales (al mover un deslizador). */
  applySettings() {
    this.camera.fov = this.settings.fov
    this.camera.updateProjectionMatrix()
    this.hud.minimap.setViewRadius(this.settings.mapRadius)
    this.applyVisualQuality()
    // Mover un deslizador es un gesto del usuario: basta para poder sonar.
    this.sound.unlock()
    this.sound.setVolume(this.settings.volume)
  }

  /** Aplica sombras y vegetación al momento. La decoración puede no haber terminado de cargar aún. */
  private applyVisualQuality() {
    this.setShadowsEnabled(this.settings.shadows)
    if (this.decor) this.decor.group.visible = this.settings.decor
  }

  /**
   * Enciende o apaga el mapa de sombras. Three no recompila los materiales al cambiar `shadowMap.enabled`: sin pedir
   * `needsUpdate`, los que ya estaban en pantalla conservan el shader anterior (sombras congeladas al apagarlas, o
   * ninguna al volver a encenderlas).
   */
  private setShadowsEnabled(on: boolean) {
    if (this.renderer.shadowMap.enabled === on) return
    this.renderer.shadowMap.enabled = on
    this.enemyView.setShadowsEnabled(on)
    // Un material compartido por varias mallas se marca una sola vez.
    const materials = new Set<THREE.Material>()
    this.scene.traverse((object) => {
      const material = (object as THREE.Mesh).material
      if (!material) return
      for (const one of Array.isArray(material) ? material : [material]) materials.add(one)
    })
    for (const material of materials) material.needsUpdate = true
  }

  /**
   * Reparte las teclas asignadas entre quienes las leen. Va aparte de `applySettings`: cambiarlas olvida lo que se
   * mantiene pulsado, y no debe pasar en cada paso de un deslizador.
   */
  applyBindings() {
    this.input.setBindings(this.settings.bindings)
    this.hud.inventory.setBindings(this.settings.bindings)
    if (this.primaryGamepad) this.primaryGamepad.bindings = this.bindingsForPad(0)
    for (const view of this.localViews) view.setBindings(this.bindingsForPad(view.slot.id))
    this.useKey = bindingLabel((this.primaryGamepad?.bindings ?? this.settings.bindings).use)
  }

  /** Zoom del minimapa: +1 acerca (cabe menos mundo en el mapa), −1 aleja. Se guarda con los demás ajustes. */
  private zoomMap(direction: 1 | -1) {
    const { min, max, step } = SETTING_RANGES.mapRadius
    const radius = Math.min(max, Math.max(min, this.settings.mapRadius - direction * step))
    if (radius === this.settings.mapRadius) return
    this.settings.mapRadius = radius
    saveSettings(this.settings)
    this.hud.minimap.setViewRadius(radius)
  }

  /**
   * Clic derecho mirando a una estación: la abre. Las de procesar enseñan sus ranuras; la mesa, el yunque y el
   * mercader, lo suyo. Devuelve si la ha abierto.
   */
  private openStation(station: Structure | null): boolean {
    if (!station || this.state !== 'playing') return false
    this.openStationId = station.id
    const opens = station.station !== undefined || station.shop !== undefined
    this.openInventory(opens ? 'slots' : 'recipes')
    return true
  }

  openInventory(focus: InventoryFocus = 'slots') {
    if (this.state !== 'playing') return
    // Con el estado ya en `inventory`, soltar el ratón no pasa a pausa.
    this.setState('inventory')
    this.hud.inventory.focus(focus)
    if (this.input.locked) document.exitPointerLock()
  }

  /** Con el inventario abierto, `R` mantenido: el ratón gira la cámara y no toca la pantalla. */
  private setInventoryLook(on: boolean, keepLock = false) {
    const next = on && this.state === 'inventory'
    if (next === this.inventoryLook) return
    this.inventoryLook = next
    this.input.setCameraLook(next, keepLock)
    this.hud.setCrosshair(showsCrosshair(this.state, next))
  }

  /**
   * Cierra la pantalla de inventario recapturando el ratón: se llama desde el propio evento de teclado, que cuenta
   * como gesto del usuario. Se vuelve a jugar al capturarlo (`afterLockChange`), no antes: la misma tecla llegaría
   * a `Input` y volvería a abrir la pantalla. Si no se puede (el navegador lo rechaza si se soltó hace poco), pausa.
   * Sin guardia contra pulsaciones repetidas: pedirlo otra vez es inocuo, y donde `requestPointerLock` no devuelve
   * promesa un fallo no avisa y la pantalla debe seguir respondiendo.
   */
  closeInventory() {
    if (this.state !== 'inventory') return
    // Si `R` tenía el ratón capturado, se reutiliza para volver a jugar: soltarlo y volver a pedirlo en el mismo
    // gesto puede fallar (el navegador aún no ha procesado la salida de la captura).
    const keepingLock = this.inventoryLook && this.input.locked
    if (this.inventoryLook) this.setInventoryLook(false, keepingLock)
    this.sound.unlock()
    if (keepingLock) {
      this.setState('playing')
      return
    }
    void this.input.requestLock().then((ok) => {
      if (ok || this.state !== 'inventory') return
      this.setState('paused')
      this.menu.showRetry()
    })
  }

  /** Truco de debug: mueve al jugador y la cámara. En red lo hace el servidor: se cumple cuando la predicción lo recoge. */
  teleport(x: number, z: number, yaw = this.look.yaw, pitch = this.look.pitch): Promise<void> | void {
    const { net } = this
    if (net) {
      this.setLook(yaw, pitch)
      return net.dev({ op: 'teleport', x, z, yaw, pitch }).then(() => this.audio.reset())
    }
    this.sim.teleport(this.session.me, x, z, yaw, pitch)
    this.lookFromPlayer()
    this.acc = 0
    this.audio.reset()
    this.placeCamera(this.slot.player.pos)
  }

  /** Ejecuta pasos fijos de forma síncrona y renderiza un frame (debug y pruebas). */
  advance(seconds: number) {
    if (this.net) throw new Error('advance solo con un jugador: en red el ritmo es del servidor')
    const steps = Math.round(seconds / STEP)
    for (let i = 0; i < steps && this.state !== 'dead'; i++) this.step()
    this.acc = 0
    this.followLives()
    this.render(1, seconds, performance.now())
  }

  /** Un frame: lo llama el navegador; con la ventana tapada no lo hace, y las pruebas lo mueven a mano (`__debug.frames`). */
  frame(time: number) {
    let dt = this.lastTime === null ? 0 : Math.min((time - this.lastTime) / 1000, MAX_FRAME_DT)
    this.lastTime = time

    // El ratón se aplica por frame (a la frecuencia del monitor), no por paso fijo. Con el inventario abierto solo
    // gira si se mantiene `R` (modo cámara): el resto del tiempo el ratón es de la pantalla.
    const { dx, dy } = this.input.consumeMouse()
    const sensitivity = MOUSE_SENSITIVITY * this.settings.sensitivity
    if (rotatesCamera(this.state, this.inventoryLook)) rotatePlayer(this.look, -dx * sensitivity, -dy * sensitivity)
    // P1 con mando: se lee y se aplica la mirada como a los demás.
    if (this.primaryGamepad) {
      this.primaryGamepad.poll(dt)
      const look = this.primaryGamepad.takeLook()
      if (rotatesCamera(this.state, this.inventoryLook)) rotatePlayer(this.look, look.dx, look.dy)
      // P1 puede volver de la pausa con Back sin tocar el teclado. Mientras se editan los controles de mando, ese
      // botón se consume pero no reanuda: se está usando para el propio panel.
      if (this.state === 'paused') {
        const resume = this.primaryGamepad.takePresses().has(PAD.pause)
        if (resume && this.menu.top !== 'pad-controls') void this.play()
      }
    }
    // Los mandos se leen una vez por frame: la mirada va a la frecuencia del monitor y los botones al paso fijo.
    for (const view of this.localViews) view.pollInput(dt)

    const { net } = this
    if (net) {
      if (net.generation !== this.netGeneration) this.reconnected(net)
      // El reloj de red dice cuántos ticks predecir (0 en pausa: está suspendida).
      for (let i = 0, n = net.advance(); i < n && inGame(this.state); i++) this.step()
      net.flush()
      const { own, remote } = net.render()
      if (own.some((e) => e.type === 'worldReset')) {
        this.resetViews()
        this.gameOverDay = null
      }
      this.present(own)
      this.present(remote, false)
      this.presentRemote(net, remote)
      this.followMatch(net)
      for (const notice of net.client.takeNotices()) {
        if (notice.type === 'chat') this.hud.net.chat(notice.id, notice.name, notice.text)
        else this.hud.net.notice(noticeText(notice))
      }
      // Muerto, mira a los demás hasta que el servidor dice (en `you`) que ha reaparecido.
      if (this.state === 'playing' && !this.slot.alive) this.setState('spectating')
      else if (this.state === 'spectating' && this.slot.alive) this.setState('playing')
      // Muerto con el inventario abierto: a pausa, para no quedarse de espectador sin ratón ni menú. "Continuar" lo
      // recaptura, pasa a jugar y el frame siguiente a espectador.
      else if (this.state === 'inventory' && !this.slot.alive) this.setState('paused')
      this.render(net.alpha, dt, time)
      return
    }

    // En local la escala de tiempo de la arena (1 normal, 0.5 lento, 0 pausa) solo afecta al avance.
    dt *= this.timeScale
    // Con el inventario abierto la isla sigue: solo se para en el menú, en pausa o muerto.
    if (inGame(this.state) && !this.manualClock) {
      this.acc += dt
      let steps = 0
      while (this.acc >= STEP && steps < MAX_STEPS_PER_FRAME && inGame(this.state)) {
        this.step()
        this.acc -= STEP
        steps++
      }
      if (steps === MAX_STEPS_PER_FRAME) this.acc = Math.min(this.acc, STEP)
    }
    this.followLives()

    this.render(inGame(this.state) && !this.manualClock ? this.acc / STEP : 1, dt, time)
  }

  /** En solitario, mientras queden vidas, muerto se espera a reaparecer. */
  private followLives() {
    if (this.state === 'playing' && !this.slot.alive) this.setState('spectating')
    else if (this.state === 'spectating' && this.slot.alive) this.setState('playing')
  }

  /**
   * La sala ha cambiado de fase. Al empezar, todos los que esperaban en la sala (también el anfitrión) ven la
   * cuenta atrás y entran con "¡Entrar!", el clic que deja capturar el ratón. Al acabar se vuelve a la sala, con el
   * resultado a la vista.
   */
  private followMatch(net: NetSession) {
    const match = net.client.match
    if (!match || match.phase === this.matchPhase) return
    this.matchPhase = match.phase
    // Cada partida de la sala tiene su votación.
    this.menu.voted = false
    if (match.phase === 'playing') {
      this.menu.setResults(null)
      if (this.state !== 'menu') return
      // De una vez: sin montar antes la pausa (y moverle el foco) para cambiarla al momento por la cuenta atrás.
      this.setState('paused', 'ready')
      return
    }
    if (match.result) this.menu.setResults({ end: match.result.end, lines: resultLines(match.result, (id) => this.nameOf(net, id)) })
    if (this.state === 'menu') return
    this.setState('menu')
    if (this.input.locked) document.exitPointerLock()
  }

  /** Un paso fijo: manda el movimiento y las acciones a la sesión y presenta lo que ha pasado. */
  private step() {
    if (this.localViews.length) return this.stepLocal()
    if (this.state === 'spectating') return this.spectatorStep()
    const command = this.primaryCommand()
    this.snapPlayer = false
    const { sim, slot } = this
    // Una vez por tick real (en red, por tick predicho; nunca al re-simular).
    this.audio.step(STEP, slot.player, sim.enemies.list)
    this.audio.enemySteps(sim.enemies.list, this.listener(), this.mobSwimming)
    this.present(this.session.step(command.move, command.actions))
  }

  /**
   * El comando del jugador principal para este tick. Es el mismo en solo, en red y en local: solo cambia lo que
   * hace la sesión con él. Separado de `step` para que el modo local pueda mandar los cuatro comandos en el mismo tick.
   */
  private primaryCommand(): { move: MoveInput; actions: ActionData[] } {
    if (this.state === 'spectating' || this.state === 'dead') {
      return { move: { buttons: 0, yaw: this.look.yaw, pitch: this.look.pitch }, actions: [] }
    }
    const pad = this.primaryGamepad
    const { yaw, pitch } = this.look
    const { inventory, player } = this.slot
    const bindings = pad ? pad.bindings : this.settings.bindings
    // Solo se mandan los `craft` que la predicción da por buenos, con la posición con la que se aplicarán y las
    // estaciones a algo menos de alcance que en la simulación.
    const sendable = (actions: readonly ActionData[]) => sendableActions(actions, inventory, this.craftWorld, player.pos)
    if (this.state === 'inventory') {
      if (pad) {
        const presses = pad.takePresses()
        const wheel = pad.takeWheel()
        if (anyOf(presses, bindings.inventory) || anyOf(presses, bindings.use) || presses.has(PAD.use)) this.closeInventory()
        if (presses.has(PAD.dpadDown) || presses.has(PAD.dpadRight) || wheel > 0) this.hud.inventory.focusStep(1)
        if (presses.has(PAD.dpadUp) || presses.has(PAD.dpadLeft) || wheel < 0) this.hud.inventory.focusStep(-1)
        if (presses.has(PAD.jump)) this.hud.inventory.activateFocused()
        return { move: { buttons: 0, yaw, pitch }, actions: sendable(this.queued.splice(0)) }
      }
      // Se anda y se salta con WASD y Espacio, pero no se corre (Mayúsculas + clic es de la pantalla), ni se golpea ni
      // se usa; las acciones, solo las que manda la pantalla (o `__debug`).
      const input = this.inputOverride ? { ...NO_INPUT, ...this.inputOverride } : { ...this.input.state(), sprint: false, block: false }
      return { move: { buttons: inputButtons(input, false, false), yaw, pitch }, actions: sendable(this.queued.splice(0)) }
    }
    const input = pad ? pad.state() : this.inputOverride ? { ...NO_INPUT, ...this.inputOverride } : this.input.state()
    const shield = inventory.equipped.shield !== null
    const food = holdsFood(inventory.selectedItem)
    const presses = pad ? pad.takePresses() : this.input.takePresses()
    // P1 con mando puede pausar con Back; en la pausa, Back vuelve a entrar.
    if (pad && presses.has(PAD.pause)) {
      this.setState('paused')
      return { move: { buttons: 0, yaw, pitch }, actions: [] }
    }
    const pressed = anyOf(presses, bindings.use)
    const held = pad ? pad.useHeld : this.useOverride ?? this.input.isBindingDown(bindings.use)
    // Prioridad del clic derecho: recoger la planta apuntada, abrir la estación apuntada y, si no, usar/bloquear/comer.
    const harvest = harvestable(this.slot.target)
    const station = aimedStation(this.sim.structures.list, player.pos, yaw, CLIENT_STATION_RANGE)
    const openedStation = pressed && !harvest ? this.openStation(station) : false
    const usable = usableNear(this.sim.structures.list, player.pos) !== null
    const right = interactActions({ held, pressed, harvest, usable, station: station !== null, openedStation, shield, food })
    // Con el escudo arriba se bloquea; el clic derecho ya no come por su cuenta.
    input.block = right.block
    const { actions, inventory: openInventory } = stepActions(this.queued.splice(0), {
      presses,
      wheel: pad ? pad.takeWheel() : this.input.takeWheel(),
      selected: inventory.selected,
      slots: inventory.slots,
      clickSwings: pad ? true : this.attackOverride === null,
      bindings,
    })
    if (right.eat && !actions.some((action) => action.kind === 'eat')) actions.push({ kind: 'eat' })
    // El chat no se abre a la vez que el inventario.
    if (!pad && !openInventory && !openedStation) this.chatKey(presses)
    const attack = pad ? pad.attackHeld : this.attackOverride ?? this.input.attackHeld
    if (openInventory && !openedStation) {
      // Tab y C abren el inventario sin estación: solo se ven las recetas que no piden ninguna.
      this.openStationId = null
      this.openInventory(openInventory)
    }
    return { move: { buttons: inputButtons(input, attack, right.use), yaw, pitch }, actions: sendable(actions) }
  }

  /** Un tick con los comandos de todos los jugadores locales. */
  private stepLocal() {
    const session = this.session as LocalMultiSession
    const commands = new Map<number, { move: MoveInput; actions: readonly ActionData[] }>()
    commands.set(this.slot.id, this.primaryCommand())
    for (const view of this.localViews) {
      if (!view.slot.alive || view.state === 'dead') {
        commands.set(view.slot.id, { move: { buttons: 0, yaw: view.look.yaw, pitch: view.look.pitch }, actions: [] })
        continue
      }
      commands.set(view.slot.id, this.extraCommand(view))
    }
    const events = session.stepAll(commands)
    this.snapPlayer = false
    for (const view of this.localViews) view.snap = false
    const { sim, slot } = this
    this.audio.step(STEP, slot.player, sim.enemies.list)
    this.audio.enemySteps(sim.enemies.list, this.listener(), this.mobSwimming)
    this.present(events)
    this.presentLocal(events)
  }

  /** El comando de un jugador con mando: movimiento, mirada y sus acciones, con su inventario. */
  private extraCommand(view: LocalPlayerView): { move: MoveInput; actions: ActionData[] } {
    const { inventory, player, target } = view.slot
    const { yaw, pitch } = view.look
    const sendable = (actions: readonly ActionData[]) => sendableActions(actions, inventory, this.craftWorld, player.pos)
    const presses = view.input.takePresses()
    const wheel = view.input.takeWheel()
    const bindings = view.input.bindings
    if (view.state === 'inventory') {
      if (anyOf(presses, bindings.inventory) || anyOf(presses, bindings.use) || presses.has(PAD.use)) view.closeInventory()
      if (presses.has(PAD.dpadDown) || presses.has(PAD.dpadRight) || wheel > 0) view.hud.inventory.focusStep(1)
      if (presses.has(PAD.dpadUp) || presses.has(PAD.dpadLeft) || wheel < 0) view.hud.inventory.focusStep(-1)
      if (presses.has(PAD.jump)) view.hud.inventory.activateFocused()
      return { move: { buttons: 0, yaw, pitch }, actions: sendable(view.queued.splice(0)) }
    }
    if (anyOf(presses, bindings.inventory)) {
      view.openInventory()
      return { move: { buttons: 0, yaw, pitch }, actions: [] }
    }
    const input = view.input.state()
    const pressed = anyOf(presses, bindings.use)
    const held = view.input.useHeld
    const harvest = harvestable(target)
    const station = aimedStation(this.sim.structures.list, player.pos, yaw, CLIENT_STATION_RANGE)
    let openedStation = false
    if (pressed && !harvest && station) {
      view.openStationId = station.id
      view.openInventory()
      openedStation = true
    }
    const usable = usableNear(this.sim.structures.list, player.pos) !== null
    const shield = inventory.equipped.shield !== null
    const food = holdsFood(inventory.selectedItem)
    const right = interactActions({ held, pressed, harvest, usable, station: station !== null, openedStation, shield, food })
    input.block = right.block
    const { actions, inventory: openInventory } = stepActions(view.queued.splice(0), {
      presses,
      wheel,
      selected: inventory.selected,
      slots: inventory.slots,
      clickSwings: true,
      bindings,
    })
    if (right.eat && !actions.some((action) => action.kind === 'eat')) actions.push({ kind: 'eat' })
    if (openInventory && !openedStation) {
      view.openStationId = null
      view.openInventory()
    }
    return { move: { buttons: inputButtons(input, view.input.attackHeld, right.use), yaw, pitch }, actions: sendable(actions) }
  }

  /** Los eventos personales de los jugadores extra (daño, golpe, comer) van a su HUD y su mano. */
  private presentLocal(events: readonly SimEvent[]) {
    for (const view of this.localViews) {
      for (const event of events) {
        if (!('id' in event) || event.id !== view.slot.id) continue
        switch (event.type) {
          case 'playerHurt':
            if (!event.burning) view.hud.flashHurt()
            break
          case 'playerSwing':
            view.handheld.play('swing')
            break
          case 'playerPlaced':
          case 'playerDropped':
            view.handheld.play('place', event.item)
            break
          case 'playerEating':
            view.handheld.play('eat', event.item, event.seconds)
            break
          case 'playerEatCancelled':
            view.handheld.stop('eat')
            break
          case 'playerRespawn':
            view.snap = true
            view.state = 'playing'
            break
          case 'playerDied':
            view.state = 'dead'
            break
        }
      }
    }
  }

  /** Muerto en una sala: quieto y sin acciones (el `Move` sirve de keepalive); la tecla del inventario cambia a quién se mira. */
  private spectatorStep() {
    const presses = this.input.takePresses()
    this.input.takeWheel()
    this.queued.length = 0
    this.chatKey(presses)
    if (anyOf(presses, this.settings.bindings.inventory)) this.spectateNext()
    const { yaw, pitch } = this.look
    // En solitario lo que pasa en el mundo llega aquí (en una sala, con `render`).
    this.present(this.session.step({ buttons: 0, yaw, pitch }, []))
    // Muerto también se oyen los mobs, alrededor del compañero al que se mira.
    this.audio.enemySteps(this.sim.enemies.list, this.listener(), this.mobSwimming)
  }

  /** En una sala, Enter abre el chat: lo que se teclee no llega al juego hasta cerrarlo (Enter o Esc). */
  private chatKey(presses: ReadonlySet<string>) {
    if (!this.net || !(presses.has('Enter') || presses.has('NumpadEnter'))) return
    this.input.clear()
    this.hud.net.openChat()
  }

  /** Los compañeros vivos a los que se puede mirar, por id. */
  private watchable(net: NetSession): Shown<RemotePlayer>[] {
    return net.client.shownPlayers.filter((p) => p.data.alive).sort((a, b) => a.id - b.id)
  }

  /** A quién mira el espectador: el mismo mientras siga vivo y, si no, el primero. */
  private watched(net: NetSession): Shown<RemotePlayer> | null {
    const alive = this.watchable(net)
    const target = alive.find((p) => p.id === this.spectated) ?? alive[0] ?? null
    if (target?.id !== this.spectated) this.snapSpectator = true
    this.spectated = target?.id ?? null
    return target
  }

  private spectateNext() {
    const { net } = this
    if (!net) return
    const alive = this.watchable(net)
    if (alive.length < 2) return
    const i = alive.findIndex((p) => p.id === this.spectated)
    this.spectated = alive[(i + 1) % alive.length].id
    this.snapSpectator = true
  }

  /** Se cortó y se ha vuelto a entrar: otro cliente, otro jugador predicho y la isla como la cuenta el servidor. */
  private reconnected(net: NetSession) {
    this.netGeneration = net.generation
    this.bindInventory()
    this.propView = this.buildPropView(this.propView)
    this.resetViews()
    this.worldVersion = -1
    this.snapPlayer = true
    this.gameOverDay = null
    this.hud.net.notice('Conexión recuperada')
  }

  /**
   * Efectos de unos eventos: HUD, mano, vistas y, con `sound`, sonido. La simulación no los llama directamente.
   * Los del jugador local tocan el HUD y la mano; los de los demás, sus avatares.
   */
  private present(events: readonly SimEvent[], sound = true) {
    if (!events.length) return
    this.onEvents?.(events)
    const { sim, slot } = this
    if (sound) this.audio.events(events, slot.id, (id) => sim.world.props[id].kind, (id) => this.enemySound(id))
    this.propView.present(events)
    this.enemyView.present(events)
    this.remotePlayers.present(events)
    this.fishView.present(events)
    for (const e of events) {
      switch (e.type) {
        case 'fishAppeared':
          if (e.id === slot.id) this.hud.showBanner('¡Un pez te ronda! Sal del agua')
          break
        case 'playerHurt':
          // Lo que quita el fuego mientras arde ya se ve en los bordes (`.burn`): no destella cada vez.
          if (e.id === slot.id && !e.burning) this.hud.flashHurt()
          if (e.id === slot.id && e.dazed) this.daze.start()
          break
        case 'playerSwing':
          if (e.id === slot.id) this.handheld.play('swing')
          break
        case 'playerStrike':
          this.swingAtProp(e)
          this.strikeFx(e)
          break
        case 'enemyHit':
          this.sweepFx(e)
          break
        case 'propHit':
        case 'propDestroyed':
          // El golpe en arco de una herramienta también hace rebotar la mano, no solo el apuntado.
          if (e.by === slot.id) this.handheld.hit()
          break
        case 'playerPlaced':
        case 'playerDropped':
          if (e.id === slot.id) this.handheld.play('place', e.item)
          break
        case 'playerEating':
          // Se come aunque se tenga otra cosa en la mano: la animación se hace con lo que se come, lo que tarda.
          if (e.id === slot.id) this.handheld.play('eat', e.item, e.seconds)
          break
        case 'playerEatCancelled':
          if (e.id === slot.id) this.handheld.stop('eat')
          break
        case 'matchEnded':
          // En una sala se vuelve al lobby con el `match` que viene detrás (ver followMatch).
          if (this.net) break
          this.menu.results = { end: e.result.end, lines: resultLines(e.result, () => 'Tú') }
          this.die()
          break
        case 'eternalNight':
          this.hud.showBanner('Cae la Noche Eterna')
          break
        case 'buildProgress':
          if (e.finished) this.hud.showBanner(`${e.finished} terminado`)
          break
        case 'nightLit':
          this.hud.showBanner(`${this.sim.clock.eternal ? 'Campana' : 'Amanece'} · La noche quedó iluminada`)
          break
        case 'totemActivated':
          this.hud.showBanner('El tótem ha despertado')
          this.sound.play('roar')
          break
        case 'graveOpened':
          this.hud.showBanner('Se ha abierto una tumba')
          this.sound.play('roar')
          break
        case 'shellBroken':
          this.hud.showBanner('¡La coraza se ha roto!')
          this.sound.play('breakStone')
          break
        case 'enemyFury': {
          // El sonido va con los demás (GameAudio): aquí, el aviso y el estallido de fuego.
          const boss = this.sim.enemies.list.find((en) => en.id === e.id)
          if (!boss) break
          this.hud.showBanner(`¡El ${ENEMY_DEFS[boss.type].name} se enfurece!`)
          this.attackFx.fury(boss.pos.x, boss.pos.z)
          this.shake.start(Math.hypot(boss.pos.x - this.renderPos.x, boss.pos.z - this.renderPos.z))
          break
        }
        case 'enemySpecial': {
          // El Guardián avisa de lo que prepara con fuego y el Coloso con cristales (los demás jefes, con su pose y su sonido).
          const boss = this.sim.enemies.list.find((en) => en.id === e.id)
          const windup = boss ? ENEMY_DEFS[boss.type].specials?.find((d) => d.id === e.attack)?.windup : undefined
          if (boss && windup !== undefined) {
            if (boss.type === 'guardian') this.attackFx.guardianWindup(boss.pos.x, boss.pos.z, boss.yaw, e.attack, windup)
            else if (boss.type === 'colossus') this.attackFx.colossusWindup(boss.pos.x, boss.pos.z, boss.yaw, e.attack, windup)
          }
          break
        }
        case 'planeCrashed':
          this.hud.showBanner(`El avión ha caído al ${compassName(e.x - this.renderPos.x, e.z - this.renderPos.z)}`)
          this.shake.start(Math.hypot(e.x - this.renderPos.x, e.z - this.renderPos.z))
          this.audio.meteorLanded(e.x, e.z, this.listener())
          break
        case 'planeBoarding':
          this.hud.showBanner(boardingBanner(e.x - this.renderPos.x, e.z - this.renderPos.z, this.sim.structures.byId(e.id)?.radius ?? 0, this.slot.alive))
          this.sound.play('bell')
          break
        case 'mobsRose':
          if (e.trait) this.hud.showBanner(`Campana · Los mobs suben: ${TRAIT_NAMES[e.trait]}`)
          break
        case 'mobsForgot':
          this.hud.showBanner(e.trait ? `Amuleto · Los mobs olvidan: ${TRAIT_NAMES[e.trait]}` : 'Amuleto · No había nada que olvidar')
          break
        case 'mobsCalmed':
          for (const spot of e.spots) this.smokeView.puff(spot.x, spot.z)
          this.hud.showBanner('Incienso · Los mobs se deshacen en humo')
          this.sound.play('spawnPuff')
          break
        case 'meteorIncoming':
          this.hud.showBanner(`¡Cae un meteorito al ${compassName(e.x - this.renderPos.x, e.z - this.renderPos.z)}!`)
          this.audio.meteorIncoming()
          break
        case 'hazardAdded': {
          // El pisotón, el golpe al suelo del Lanzarrocas y el fuego del Guardián (su tajo y su anillo) hacen temblar el
          // suelo; el meteorito pequeño, al caer (`attackFx.onImpact`).
          const { look, x, z, ring, startTick, hitTick, endTick } = e.hazard
          const delay = (hitTick - startTick) * STEP
          if (look === 'stomp' || look === 'rock' || (look === 'fire' && delay === 0)) this.shake.start(Math.hypot(x - this.renderPos.x, z - this.renderPos.z))
          if (look === 'rock') this.attackFx.smash(x, z, this.nearestEnemy('thrower', x, z))
          if (look === 'stomp' && ring) this.attackFx.stomp(x, z, e.hazard.radius, ring.speed)
          if (look === 'fire' && ring) this.attackFx.flameRing(x, z, e.hazard.radius, ring.speed, delay)
          if (look === 'fire' && !ring) this.attackFx.lavaSlash(x, z, this.nearestEnemy('guardian', x, z))
          if (look === 'lava') this.attackFx.lavaPool(x, z, e.hazard.radius, delay, (endTick - hitTick) * STEP)
          if (look === 'meteor') this.attackFx.meteorDrop(x, z, delay, this.nearestEnemy('guardian', x, z))
          if (look === 'crystal') this.attackFx.crystalZone(x, z, e.hazard.radius, delay)
          if (look === 'light') this.attackFx.lightZone(x, z, e.hazard.radius, delay)
          break
        }
        case 'enemyCharge':
          // La embestida del gigante: al salir corriendo y al pararse (pegando o no, en este mismo paso).
          if (e.state === 'rush') this.attackFx.rushStart(e.id)
          if (e.state === 'dazed') this.attackFx.rushEnd(e.id, events.some((other) => other.type === 'enemyAttack' && other.id === e.id))
          break
        case 'enemyIncoming':
          this.smokeView.puff(e.x, e.z)
          this.audio.spawnPuff(e.x, e.z, this.listener())
          break
        case 'enemySpawn':
          // Los comunes ya echaron humo al anunciarse; los jefes y los que llama el Lanzarrocas salen al momento, con su humo.
          if (!isCommon(e.enemy) || e.called) {
            this.smokeView.puff(e.x, e.z)
            this.audio.spawnPuff(e.x, e.z, this.listener())
          }
          break
        case 'meteorLanded':
          this.shake.start(Math.hypot(e.x - this.renderPos.x, e.z - this.renderPos.z))
          this.audio.meteorLanded(e.x, e.z, this.listener())
          break
        case 'gameOver':
          this.gameOverDay = e.day
          break
        case 'gameOverCancelled':
          this.gameOverDay = null
          break
      }
    }
  }

  /**
   * Un golpe a un prop que no le hace nada (sin la herramienta que pide) no tiene evento propio: el cliente lo
   * decide con el objeto del golpe y el tipo del prop. Tiembla igual y, si es propio, se avisa de qué hace falta.
   */
  private swingAtProp(e: Extract<SimEvent, { type: 'playerStrike' }>) {
    if (e.target?.kind !== 'prop') return
    const prop = this.sim.world.props[e.target.id]
    if (!prop) return
    const { wobble, warn } = swingFeedback(e.item, prop.kind, prop.alive, e.id === this.slot.id)
    if (wobble) this.propView.wobble(prop.id)
    if (warn) this.toolWarning = { kind: prop.kind, left: TOOL_WARNING_TIME }
  }

  /**
   * Lo que salta de un golpe que da en algo, en el punto exacto donde da: el del jugador local, por donde mira (con el
   * tajo en la dirección de su golpe, y la herramienta rebota); el de los demás, desde donde están hacia lo que golpean.
   */
  private strikeFx(e: Extract<SimEvent, { type: 'playerStrike' }>) {
    const { target } = e
    if (!target) return
    const own = e.id === this.slot.id
    const slash = own ? (this.handheld.slashAngle() ?? undefined) : undefined
    if (own) this.handheld.hit()
    if (target.kind === 'prop') {
      const prop = this.sim.world.props[target.id]
      const ray = prop && this.strikeRay(e.id, prop.x, prop.y + 1, prop.z)
      if (ray) this.attackFx.impact(propImpact(prop, e.item, ray, slash))
      return
    }
    const enemy = this.struckEnemy(target.id)
    const ray = enemy && this.strikeRay(e.id, enemy.x, enemyChest(enemy), enemy.z)
    if (!ray) return
    const hit = enemyImpact(enemy, e.item, ray, hitEfficacy(e.item, enemy.type), slash)
    this.attackFx.impact(hit)
    this.enemyView.struck(target.id, hit)
    if (own) this.punch(enemy, hit)
    this.struck.set(`${e.id}:${target.id}`, performance.now())
  }

  /** Los demás objetivos que alcanza un golpe en arco: el apuntado ya tuvo lo suyo con `playerStrike`. */
  private sweepFx(e: Extract<SimEvent, { type: 'enemyHit' }>) {
    const key = `${e.by}:${e.id}`
    const at = this.struck.get(key)
    this.struck.delete(key)
    if (at !== undefined && performance.now() - at < STRUCK_WINDOW) return
    const enemy = this.struckEnemy(e.id)
    const ray = enemy && this.strikeRay(e.by, enemy.x, enemyChest(enemy), enemy.z)
    if (!ray) return
    const item = e.by === this.slot.id ? this.slot.inventory.selectedItem : (this.net?.client.shownPlayers.find((p) => p.id === e.by)?.data.item ?? null)
    const hit = enemyImpact(enemy, item, ray, e.efficacy)
    this.attackFx.impact(hit)
    this.enemyView.struck(e.id, hit)
    if (e.by === this.slot.id) this.handheld.hit()
    if (e.by === this.slot.id) this.punch(enemy, hit)
  }

  /** Un golpe del jugador a un enemigo: un empujón corto de cámara, menor en lo pesado y si el golpe es resistido. */
  private punch(enemy: StruckEnemy, hit: Impact) {
    if (systemReducedMotion()) return
    this.shake.punch(strikePunch(ENEMY_DEFS[enemy.type].stagger <= 0, hit.tool, hit.efficacy))
  }

  /** El rayo de un golpe de `id`: el local, por donde mira; el de otro, desde sus ojos hacia (x, y, z). */
  private strikeRay(id: number, x: number, y: number, z: number): Ray | null {
    if (id === this.slot.id) {
      const dir = this.camera.getWorldDirection(strikeDir)
      const eye = this.camera.position
      return { x: eye.x, y: eye.y, z: eye.z, dx: dir.x, dy: dir.y, dz: dir.z }
    }
    const pose = this.net?.client.shownPlayers.find((p) => p.id === id)?.pose
    return pose ? rayTo(pose.x, pose.y + EYE_HEIGHT, pose.z, x, y, z) : null
  }

  /** Un enemigo como lo necesita el golpe: el de la lista o, si acaba de morir del golpe, el último que se vio. */
  private struckEnemy(id: number): StruckEnemy | null {
    const e = this.sim.enemies.list.find((en) => en.id === id)
    const seen = e ? { type: e.type, look: e.look, x: e.pos.x, z: e.pos.z } : this.enemiesSeen.get(id)
    return seen ? { ...seen, floor: enemyFloor(this.sim.island, seen.x, seen.z) } : null
  }

  /** El tipo y la apariencia de un enemigo (aunque acabe de morir), para el peso y la textura de su golpe. */
  private enemySound(id: number): EnemySoundInfo | undefined {
    const e = this.sim.enemies.list.find((en) => en.id === id) ?? this.enemiesSeen.get(id)
    return e ? { type: e.type, look: e.look } : undefined
  }

  /** Lo que hacen los demás, ya en el tick de render: suena donde pasa, y su muerte se avisa. */
  private presentRemote(net: NetSession, events: readonly SimEvent[]) {
    if (!events.length) return
    const { sim } = this
    const shown = net.client.shownPlayers
    const playerAt = (id: number) => shown.find((p) => p.id === id)?.pose ?? null
    const locate = (e: SimEvent): { x: number; z: number } | null => {
      switch (e.type) {
        case 'propDestroyed':
          return sim.world.props[e.id]
        case 'structurePlaced':
        case 'projectileThrown':
        case 'projectileHit':
          return e
        case 'hazardAdded':
          return e.hazard
        case 'enemyDied':
          return sim.enemies.list.find((en) => en.id === e.id)?.pos ?? playerAt(e.by)
        case 'playerSwing':
        case 'playerStrike':
        case 'playerHurt':
        case 'playerDied':
        case 'playerAte':
        case 'playerCrafted':
        case 'playerDropped':
        case 'fishAppeared':
          return playerAt(e.id)
        default:
          return null
      }
    }
    this.audio.remote(events, this.listener(), locate, (id) => sim.world.props[id].kind, (id) => this.enemySound(id))
    for (const e of events) if (e.type === 'playerDied' && e.id !== net.me) this.hud.net.notice(`${this.nameOf(net, e.id)} ha muerto`)
  }

  /**
   * Los bordes que arden mientras quedan `left` segundos de fuego: fuertes al prender, temblando, y se apagan en el
   * último medio segundo. Solo se toca el DOM cuando cambia de verdad.
   */
  private showBurn(left: number, time: number) {
    const flicker = 0.85 + 0.1 * Math.sin(time * 0.023) + 0.05 * Math.sin(time * 0.061)
    const shown = left > 0 ? Math.round(Math.min(1, left / 0.5) * flicker * 50) / 50 : 0
    if (shown === this.burnShown) return
    this.burnShown = shown
    this.burnOverlay.style.opacity = String(shown)
  }

  /** El borde azul y lo nublado del aturdimiento; solo se toca el DOM cuando cambia de verdad. */
  private showDaze(amount: number) {
    const shown = Math.round(amount * 50) / 50
    if (shown === this.dazeShown) return
    this.dazeShown = shown
    this.dazeOverlay.style.opacity = String(shown)
    this.renderer.domElement.style.filter = shown > 0 ? `blur(${(shown * 2.5).toFixed(2)}px)` : ''
  }

  /** El enemigo de tipo `type` más cercano a (x, z), para saber desde dónde viene un golpe. */
  private nearestEnemy(type: EnemyType, x: number, z: number) {
    let best: { x: number; z: number } | undefined
    let distance = Infinity
    for (const e of this.sim.enemies.list) {
      const d = Math.hypot(e.pos.x - x, e.pos.z - z)
      if (e.type !== type || !e.alive || d >= distance) continue
      distance = d
      best = e.pos
    }
    return best
  }

  /** Quién escucha: en espectador, el compañero al que se mira (renderPos ya es él) con el giro de la cámara que lo sigue. */
  private listener() {
    const watching = this.net && this.state === 'spectating' && this.spectated !== null
    return listenerFor(this.renderPos, this.look.yaw, watching ? this.spectatorYaw : null)
  }

  private nameOf(net: NetSession, id: number): string {
    return net.client.names.get(id) || `Jugador ${id + 1}`
  }

  /** En una sala: conexión, lista de jugadores, nombres sobre los demás y sus pasos. */
  private renderNet(net: NetSession) {
    const { hud, slot } = this
    const shown = net.client.shownPlayers
    const rtt = Math.round(net.client.clock.rtt)
    if (net.closed) hud.net.setStatus('lost', net.closeReason ?? 'Sin conexión con el servidor.')
    else if (net.status === 'reconnecting') hud.net.setStatus('connecting', `Sala ${net.room} · ${net.waitReason ?? 'reconectando…'}`)
    else hud.net.setStatus('online', `Sala ${net.room}${rtt > 0 ? ` · ${rtt} ms` : ''}`)
    hud.net.setBanner(this.banner(net))

    const rows: PlayerRow[] = [
      {
        id: net.me,
        name: net.name || 'Jugador',
        health: slot.player.health,
        maxHealth: HEALTH_MAX,
        ping: rtt,
        absent: !inGame(this.state) && slot.alive,
        alive: slot.alive,
        me: true,
      },
    ]
    for (const { id, data } of [...shown].sort((a, b) => a.id - b.id)) {
      rows.push({ id, name: this.nameOf(net, id), health: data.health, maxHealth: HEALTH_MAX, ping: data.ping, absent: data.connection === 'absent', alive: data.alive, me: false })
    }
    hud.net.setPlayers(rows)

    const { camera, projected } = this
    camera.updateMatrixWorld()
    const tags = pickNameTags(
      shown.map(({ id, pose }) => ({ id, name: this.nameOf(net, id), x: pose.x, y: pose.y + NAME_HEIGHT, z: pose.z })),
      camera.position,
      (x, y, z) => projected.set(x, y, z).project(camera),
      window.innerWidth,
      window.innerHeight,
    )
    hud.net.setNames(inGame(this.state) ? tags : [])

    this.audio.remoteSteps(
      shown.map(({ id, pose, data }) => {
        const ground = this.sim.island.heightAt(pose.x, pose.z)
        return { id, x: pose.x, z: pose.z, grounded: pose.y - ground < REMOTE_GROUNDED, inWater: ground < WATER_LEVEL, alive: data.alive }
      }),
      this.listener(),
    )
  }

  /**
   * La luna de esta noche. Sin partida (el menú) el reloj no tiene Noche Eterna y la luna da vueltas a sus fases.
   * El día sube al amanecer, pero la luna tarda un poco en esconderse: hasta entonces es la de la noche anterior.
   */
  private moonPhase() {
    const { clock } = this.sim
    const eternalDay = Number.isFinite(clock.eternalAt) ? clockOf(this.sim.rules.players).eternalDay : Infinity
    const setting = !clock.eternal && clock.phase < MOON_SETTING
    return moonPhaseOf(setting ? clock.day - 1 : clock.day, eternalDay)
  }

  /** Cuánto ha cerrado la niebla de la Noche Eterna, de 0 a 1: con el faro encendido se abre. */
  private eternalFog() {
    const { clock, structures } = this.sim
    const closing = THREE.MathUtils.clamp((clock.elapsed - clock.eternalAt) / ETERNAL_FOG_TIME, 0, 1)
    const lighthouse = structures.list.find((s) => s.fire)
    if (!closing || !lighthouse) return closing
    const distance = Math.hypot(lighthouse.x - this.renderPos.x, lighthouse.z - this.renderPos.z)
    return closing * (1 - this.lighthouseGlow * (1 - THREE.MathUtils.smoothstep(distance, LIGHTHOUSE_CLEAR * this.sim.island.size, LIGHTHOUSE_REACH * this.sim.island.size)))
  }

  /** Muerto en solitario: lo que falta para reaparecer y las vidas que quedan. */
  private waitingToRespawn(): string {
    const { respawnAt, deaths } = this.slot
    const lives = DIFFICULTY_DEFS[this.sim.rules.difficulty].lives - deaths
    if (lives <= 0 || respawnAt === null) return 'Sin vidas'
    return `Has muerto — vuelves en ${Math.max(0, Math.ceil((respawnAt - this.sim.tick) * STEP))} s · Vidas: ${lives}`
  }

  /** "Has muerto" con la cuenta atrás y a quién se mira, o "Game over" con todos muertos. */
  private banner(net: NetSession): { title: string; detail: string } | null {
    if (this.gameOverDay !== null) return { title: 'Game over', detail: `Habéis llegado al día ${this.gameOverDay}.` }
    if (this.state !== 'spectating') return null
    const { respawnAt } = this.slot
    const left = respawnAt === null ? 0 : Math.max(0, Math.ceil((respawnAt - net.client.clock.serverTick(performance.now())) * STEP))
    const parts = [left > 0 ? `Reapareces en ${left} s` : 'Reapareciendo…']
    const watched = this.spectated === null ? null : this.nameOf(net, this.spectated)
    if (watched) parts.push(this.watchable(net).length > 1 ? `Viendo a ${watched} (Tab: cambiar)` : `Viendo a ${watched}`)
    else parts.push('No queda nadie en pie')
    return { title: 'Has muerto', detail: parts.join(' · ') }
  }

  /** El HUD sigue el inventario del jugador de la sesión actual. */
  private bindInventory() {
    const { inventory } = this.slot
    this.hud.setInventory(inventory)
    inventory.onChange(() => {
      if (inventory === this.slot.inventory) this.hud.setInventory(inventory)
    })
  }

  /**
   * Una vista de los props nueva, con las colocaciones de la sesión actual, en lugar de la anterior. En red son las
   * del servidor: las locales no valen, porque `heightAt` difiere en los últimos bits entre motores (la `y` siempre, y
   * con props cerca de un umbral, hasta qué prop lleva cada id). Por eso no se compara: se rehace siempre.
   */
  /**
   * Si la partida es en otra isla (una nueva en solitario, o la que manda la sala), la vista pasa a ella: el terreno, el
   * minimapa, los props y la decoración, y el suelo de enemigos y meteoritos.
   */
  private syncIsland() {
    const { island } = this.sim
    if (island !== this.shownIsland) {
      this.shownIsland = island
      this.scene.remove(this.terrain)
      this.terrain.geometry.dispose()
      ;(this.terrain.material as THREE.Material).dispose()
      this.terrain = createTerrain(island)
      this.scene.add(this.terrain)
      this.hud.minimap.setIsland(island)
      this.enemyView.island = this.meteorView.island = this.smokeView.island = this.hazardView.island = this.attackFx.island = island
    }
    if (this.propView.placements !== this.sim.world.placements) this.propView = this.buildPropView(this.propView)
  }

  private buildPropView(old: PropView | null): PropView {
    const view = new PropView(this.sim.world.placements)
    if (old) {
      this.scene.remove(old.group)
      old.dispose()
    }
    this.scene.add(view.group)
    if (this.localViews.length >= 2) {
      view.lodDistance = 25
      view.cullDistance = 200
    }
    if (this.nature) {
      view.useModels(this.nature)
      // Lo que ya se había roto sigue roto.
      view.sync(this.sim.world.props)
      if (this.decor) {
        this.scene.remove(this.decor.group)
        this.decor.dispose()
      }
      this.decor = new DecorView(this.nature, this.sim.world.placements, this.sim.island)
      // El ajuste de vegetación decide si se ve; `applyVisualQuality` lo mantiene al día.
      this.decor.group.visible = this.settings.decor
      this.scene.add(this.decor.group)
    }
    return view
  }

  /** Vistas como la isla recién generada, sin enemigos, objetos, estructuras ni otros jugadores. */
  private resetViews() {
    this.propView.reset()
    this.enemyView.reset()
    this.pickupView.reset()
    this.projectileView.reset()
    this.meteorView.reset()
    this.smokeView.reset()
    this.hazardView.reset()
    this.attackFx.reset()
    this.enemiesSeen.clear()
    this.struck.clear()
    this.fishView.reset()
    this.structureView.reset()
    this.remotePlayers.reset()
    this.audio.reset()
    this.toolWarning.left = 0
  }

  private die() {
    this.setState('dead')
    // Con el estado ya en 'dead', perder el ratón no lo cambia a pausa.
    if (this.input.locked) document.exitPointerLock()
    // La pantalla final es para todos: se cierra la pantalla dividida y se recupera la vista completa.
    if (this.localViews.length) this.disposeLocalViews()
  }

  /** La cámara mira hacia donde mira el jugador (al empezar, al reiniciar o tras un teletransporte). */
  private lookFromPlayer() {
    const { yaw, pitch } = this.slot.player
    this.look.yaw = yaw
    this.look.pitch = pitch
  }

  private placeCamera(pos: { x: number; y: number; z: number }) {
    this.camera.position.set(pos.x, pos.y + EYE_HEIGHT, pos.z)
    this.camera.rotation.set(this.look.pitch, this.look.yaw, 0)
  }

  private render(alpha: number, dt: number, time: number) {
    this.syncIsland()
    const { sim, slot, net } = this
    const { structures, enemies } = sim
    const p = slot.player
    // Espectador: la cámara (y el minimapa, las sombras y el oído) siguen al compañero al que mira.
    const watched = net && this.state === 'spectating' ? this.watched(net) : null
    const look = watched ? { yaw: this.spectatorYaw, pitch: 0 } : this.look
    interpolate(p, this.snapPlayer ? 1 : alpha, this.renderPos)
    if (net) {
      // La corrección de la última reconciliación se desvanece al dibujar, sin tocar la predicción.
      this.renderPos.x += net.offset.x
      this.renderPos.y += net.offset.y
      this.renderPos.z += net.offset.z
      // Un estado completo (al entrar, al volver de la pausa): los props se dibujan como dice.
      if (net.client.worldVersion !== this.worldVersion) {
        this.worldVersion = net.client.worldVersion
        this.propView.sync(sim.world.props)
      }
    }
    // En el menú (inicio, sala…) la cámara es la del escenario; en la pausa, la muerte y la cuenta atrás, la del jugador.
    const staged = this.state === 'menu' && this.placeStage(dt)
    if (!staged) {
      this.menuStage.hide()
      this.menu.setStageTags([])
    }
    if (watched) this.placeSpectatorCamera(watched.pose, dt)
    else if (!staged) this.placeCamera(this.renderPos)
    const shake = this.shake.update(dt)
    if (!staged) {
      this.camera.position.x += shake.x
      this.camera.position.y += shake.y
    }
    // Aturdido por una flecha: la cámara se tambalea y la pantalla se nubla (en el menú, nada).
    const daze = this.daze.update(dt)
    if (!staged) {
      this.camera.rotation.z += daze.roll
      this.camera.translateX(daze.sway)
    }
    this.showDaze(staged ? 0 : daze.amount)
    this.showBurn(staged || !slot.alive ? 0 : p.burnLeft, time)
    this.enemyView.update(dt, enemies.list, alpha, this.localViews.length ? this.localViewPoints() : this.renderPos)
    // El enemigo que muera del próximo golpe ya no estará en la lista: su sitio, para lo que salta del golpe.
    this.enemiesSeen.clear()
    for (const e of enemies.list) this.enemiesSeen.set(e.id, { type: e.type, look: e.look, x: e.pos.x, z: e.pos.z })
    this.pickupView.update(sim.pickups.list, alpha)
    this.projectileView.update(dt, sim.projectiles.list, alpha)
    this.attackFx.update(dt, sim.projectiles.list, alpha, enemies.list, this.camera)
    // La roca del Lanzarrocas silba mientras vuela (en pausa o en el menú, se calla).
    this.audio.flyby(inGame(this.state) ? sim.projectiles.list : [], this.listener())
    this.smokeView.update(dt)
    // Las zonas y las ondas, en el tick que se ve: el predicho en red (como los proyectiles).
    this.hazardView.update(sim.hazards.list, net ? (net.client.predictedTick ?? net.client.renderTick()) : sim.tick)
    this.meteorView.update(dt, sim.worldEvents.meteor, net ? net.client.renderTick() : sim.tick)
    this.fishView.update(dt, sim.fishes.list, (id) => (id === slot.id ? this.renderPos : (net?.client.shownPlayers.find((p) => p.id === id)?.pose ?? null)))
    this.propView.update(dt)
    // El LOD y la decoración miran a todos los jugadores locales (o a la cámara, en solitario); el prototipo de
    // pantalla dividida usa sus cámaras de prueba.
    const lookPoints =
      this.localViews.length
        ? this.localViewPoints()
        : this.splitPreview && this.splitPreview > 1
          ? this.splitOrigins(this.splitPreview)
          : this.camera.position
    this.propView.updateLod(lookPoints)
    if (this.decor?.group.visible) this.decor.update(lookPoints, time / 1000)
    this.remotePlayers.update(
      dt,
      net ? net.client.shownPlayers : this.localViews.length ? this.localShownPlayers() : [],
      (id) => (id === this.slot.id ? this.ownSkin() : net?.client.skins.get(id) ?? autoSkin(id)),
    )
    this.updateLocalViews(dt, alpha)

    this.water.position.y = WATER_LEVEL + Math.sin(time * 0.0008) * 0.08

    // Las sombras se centran por delante del jugador según el yaw (no depende del pitch); en el menú, en el personaje.
    // En pantalla dividida, en el centro del grupo: un solo mapa (±60 m de lado) no cubre a todos si se separan.
    const stage = staged ? this.menuStage.center : null
    if (stage) this.shadowCenter.set(stage.x, stage.y, stage.z)
    else if (this.localViews.length) {
      let x = this.renderPos.x
      let y = this.renderPos.y
      let z = this.renderPos.z
      for (const view of this.localViews) {
        x += view.renderPos.x
        y += view.renderPos.y
        z += view.renderPos.z
      }
      const n = this.localViews.length + 1
      this.shadowCenter.set(x / n, y / n, z / n)
    } else
      this.shadowCenter.set(
        this.renderPos.x - Math.sin(look.yaw) * SHADOW_LOOK_AHEAD,
        this.renderPos.y,
        this.renderPos.z - Math.cos(look.yaw) * SHADOW_LOOK_AHEAD,
      )
    this.lighthouseGlow = THREE.MathUtils.damp(this.lighthouseGlow, structures.burning ? 1 : 0, LIGHTHOUSE_FADE, dt)
    // El cielo frena poco a poco en la Noche Eterna (`skyPhase`), y su luna es de sangre.
    const sky = skyPhase(sim.clock)
    updateSky(this.sky, sky, this.shadowCenter, this.camera.position, this.eternalFog(), this.lighthouseGlow, this.moonPhase(), bloodOf(sim.clock))
    this.structureView.update(time, sky, this.renderPos, structures.list)
    const placing = this.state === 'playing' ? placeableOf(slot.inventory.selectedItem) : null
    const spot = placing ? structureSpot(this.renderPos, look.yaw, placing.radius, sim.obstacles, this.spot, sim.island) : null
    this.structureView.setGhost(placing && spot && { kind: placing.kind, spot, yaw: look.yaw })

    // Con el jugador vivo: el espectador no se calienta.
    const warm = slot.alive && warmAt(structures.list, p.pos)
    this.hud.setHealth(p.health, maxHealthOf(p.boosts), p.regenLeft, warmHeals(p, warm))
    this.hud.setHunger(p.hunger, HUNGER_MAX)
    this.hud.setStamina(p.stamina, STAMINA_MAX, p.exhausted)
    this.hud.setEffects({ breath: p.breathLeft, speed: p.speedLeft, guard: p.guardLeft, warm, burn: slot.alive ? p.burnLeft : 0 })
    const eating = p.eatItem && CONSUMABLE_DEFS[p.eatItem]
    this.hud.setEating(eating && p.eatLeft > 0 ? 1 - p.eatLeft / eating.time : null)
    this.toolWarning.left = Math.max(0, this.toolWarning.left - dt)
    // Se va antes de tiempo si ya se lleva en la mano lo que hacía falta.
    const missing = this.toolWarning.left > 0 && this.toolWarning.kind && missingTool(slot.inventory.selectedItem, this.toolWarning.kind)
    const usable = this.state === 'playing' ? usableNear(structures.list, p.pos) : null
    // El contorno va en lo que se puede usar ahora: cerca (construcciones) o mirándolo para abrirlo (estaciones).
    const aimed = this.state === 'playing' ? aimedStation(structures.list, p.pos, this.look.yaw, CLIENT_STATION_RANGE) : null
    this.structureView.setOutline(aimed ?? usable)
    if (net?.closed) this.hud.setPrompt('Sin conexión con el servidor')
    else if (net?.status === 'reconnecting') this.hud.setPrompt(net.waitReason ?? 'Reconectando…')
    else if (this.state === 'spectating' && !net) this.hud.setPrompt(this.waitingToRespawn())
    else if (this.state === 'spectating' || this.state === 'inventory') this.hud.setPrompt('')
    else if (placing && spot) this.hud.setPrompt(spot.valid ? PLACE_PROMPT[placing.kind] : 'No se puede colocar aquí')
    else if (missing) this.hud.setPrompt(`Necesitas ${missing}`)
    else if (slot.inventoryFull && !slot.target) this.hud.setPrompt('Inventario lleno')
    else if (aimed && !slot.target) {
      this.hud.setPrompt(aimed.shop ? `Mercader — ${this.useKey} para comprar y vender` : stationPrompt(aimed, this.useKey))
    } else if (usable && !slot.target) this.hud.setPrompt(usePrompt(usable, sim.rules, sim.threat.state.totem, this.useKey))
    else this.hud.setTarget(slot.target, slot.inventory.selectedItem, this.useKey)
    if (this.state === 'inventory') {
      // Lejos de la estación abierta (o si ya no está) se vuelve a las recetas sin estación.
      const station = this.openStationId === null ? undefined : this.sim.structures.byId(this.openStationId)
      const near = station && Math.hypot(station.x - p.pos.x, station.z - p.pos.z) - station.radius <= CLIENT_STATION_RANGE
      if (!near) this.openStationId = null
      const active = near ? station : null
      this.hud.inventory.updateRecipes(this.craftWorld, p.pos, active?.kind ?? null)
      this.hud.inventory.setStation(active, this.sim.threat.canForget, p.boosts, sim.rules)
    }
    this.hud.setClock(clockTexts(sim.clock))
    const boss = enemies.list.find((e) => ENEMY_DEFS[e.type].boss)
    const { banner, tonight } = this.bossWatch.update(sim.clock.day, boss?.type ?? null)
    if (banner) this.hud.showBanner(banner)
    this.hud.setTonight(tonight ?? threatText(sim.threat.state))
    this.hud.setLight(planeText(structures.list) ?? lightText(structures.list, sim.clock))
    const shown = enemies.list.find((e) => ENEMY_DEFS[e.type].light) ?? boss
    this.hud.setBoss(shown ? { name: ENEMY_DEFS[shown.type].name, hp: shown.hp, maxHp: shown.maxHp } : null)
    if (this.state === 'playing') {
      const entered = this.biomeNotice.update(sim.island.biomeAt(p.pos.x, p.pos.z), dt)
      if (entered) this.hud.showBiome(BIOME_NAMES[entered])
    }
    this.hud.minimap.draw({
      x: this.renderPos.x,
      z: this.renderPos.z,
      yaw: look.yaw,
      // La tumba hay que encontrarla: en el mapa solo sale cuando la luz la delata.
      structures: sim.threat.state.totem ? structures.list : structures.list.filter((s) => s.kind !== 'grave'),
      // En la Noche Eterna solo se ve lo que hay delante.
      enemies: sim.clock.eternal ? [] : enemies.list,
      meteor: sim.worldEvents.meteor,
      players: this.localViews.length
        ? sim.inWorld().map(({ id, player: other, alive }) => ({ x: other.pos.x, z: other.pos.z, yaw: other.yaw, color: playerCss(id), alive }))
        : net?.client.shownPlayers.map(({ id, pose, data }) => ({ x: pose.x, z: pose.z, yaw: pose.yaw, color: playerCss(id), alive: data.alive })),
    })
    if (net) this.renderNet(net)
    this.updateAmbient(dt)

    this.handheld.setItem(slot.inventory.selectedItem)
    this.handheld.setShield(slot.inventory.equipped.shield, p.blocking)
    this.handheld.update(dt, Math.hypot(p.vel.x, p.vel.z), p.grounded, this.sky, this.look)
    if (this.localViews.length) {
      this.renderLocalViews()
      return
    }
    // Prototipo de pantalla dividida (solo desarrollo): mide el coste real de 2–4 vistas con el mundo ya montado.
    if (this.splitPreview && this.splitPreview > 1) {
      this.renderSplit(this.splitPreview)
      return
    }
    this.renderer.clear()
    // Primero el cielo (no escribe profundidad) y encima la isla.
    this.renderer.render(this.sky.view.scene, this.camera)
    this.renderer.render(this.scene, this.camera)
    // La mano no se dibuja muerto, bajo la pantalla de inventario ni en el menú (la cámara no es la del jugador).
    if (this.state !== 'dead' && this.state !== 'spectating' && this.state !== 'inventory' && this.state !== 'menu') this.handheld.render(this.renderer)
  }

  /** Los jugadores de la partida local como los vería la vista de red, para dibujar sus personajes. */
  private localShownPlayers(): Shown<RemotePlayer>[] {
    return this.sim.inWorld().map((slot) => ({
      id: slot.id,
      pose: { x: slot.player.pos.x, y: slot.player.pos.y, z: slot.player.pos.z, yaw: slot.player.yaw, pitch: slot.player.pitch },
      data: {
        item: slot.inventory.selectedItem,
        shield: slot.inventory.equipped.shield,
        blocking: slot.player.blocking,
        armor: armorCode(slot.inventory.equipped),
        health: slot.player.health,
        alive: slot.alive,
        connection: slot.connection,
        ping: 0,
      },
    }))
  }

  /** Los puntos de los jugadores locales, para el LOD y las sombras de los enemigos. */
  private localViewPoints(): { x: number; z: number }[] {    return [{ x: this.renderPos.x, z: this.renderPos.z }, ...this.localViews.map((view) => ({ x: view.renderPos.x, z: view.renderPos.z }))]
  }

  /** Posición, HUD, inventario y mano de cada jugador extra. Se hace una vez por frame, no por vista. */
  private updateLocalViews(dt: number, alpha: number) {
    if (!this.localViews.length) return
    for (const view of this.localViews) {
      view.interpolate(alpha)
      view.placeCamera()
      view.updateHud(this.sim, bindingLabel(view.input.bindings.use))
      if (!view.slot.alive) view.state = 'dead'
      else if (view.state === 'dead') {
        view.state = 'playing'
        view.snap = true
      }
      if (!view.input.connected) view.hud.setPrompt('Mando desconectado — pulsa un botón')
      if (view.state === 'inventory') {
        const p = view.slot.player
        const station = view.openStationId === null ? undefined : this.sim.structures.byId(view.openStationId)
        const near = station && Math.hypot(station.x - p.pos.x, station.z - p.pos.z) - station.radius <= CLIENT_STATION_RANGE ? station : null
        if (!near) view.openStationId = null
        view.hud.inventory.updateRecipes(this.craftWorld, p.pos, near?.kind ?? null)
        view.hud.inventory.setStation(near, this.sim.threat.canForget, p.boosts, this.sim.rules)
      }
      view.updateHandheld(dt, this.sky)
    }
  }

  /** Dibuja una vista por jugador en su rectángulo, compartiendo escena y un solo pase de sombras. */
  private renderLocalViews() {
    const { renderer } = this
    const size = renderer.getSize(new THREE.Vector2())
    const rects = splitRects(1 + this.localViews.length, size.x, size.y)
    const cameras = [this.camera, ...this.localViews.map((view) => view.camera)]
    const hands = [this.handheld, ...this.localViews.map((view) => view.handheld)]
    const own = [this.slot.id, ...this.localViews.map((view) => view.slot.id)]
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    // Las bandas que deja el reparto de 3 no las cubre ninguna vista: se limpian una vez.
    renderer.setScissorTest(false)
    renderer.setScissor(0, 0, size.x, size.y)
    renderer.clear()
    renderer.setScissorTest(true)
    // Con 3 jugadores, las bandas laterales llevan el fondo borroso de la vista de abajo.
    if (this.localViews.length === 2) this.renderThreeBackdrop(size.x, size.y)
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i]!
      const y = size.y - rect.y - rect.h
      renderer.setViewport(rect.x, y, rect.w, rect.h)
      renderer.setScissor(rect.x, y, rect.w, rect.h)
      renderer.clear()
      // Cada cámara no ve su propio cuerpo, pero sí el de los demás.
      const hidden = own[i]
      if (hidden !== undefined) this.remotePlayers.setPlayerVisible(hidden, false)
      renderer.render(this.sky.view.scene, cameras[i]!)
      renderer.render(this.scene, cameras[i]!)
      if (hidden !== undefined) this.remotePlayers.setPlayerVisible(hidden, true)
      const view = this.localViews[i - 1]
      const hand =
        i === 0
          ? this.state !== 'dead' && this.state !== 'spectating' && this.state !== 'inventory' && this.state !== 'menu'
          : view !== undefined && view.state === 'playing' && view.slot.alive
      if (hand) hands[i]!.render(renderer)
    }
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, size.x, size.y)
    renderer.setScissor(0, 0, size.x, size.y)
    renderer.shadowMap.autoUpdate = shadowAutoUpdate
  }

  /** Prepara (o rehace) los render targets y el quad del blur de 3 jugadores. */
  private ensureBlur(width: number, height: number) {
    if (this.blurA && this.blurSize.w === width && this.blurSize.h === height) return
    this.disposeBlur()
    this.blurSize = { w: width, h: height }
    const linear = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }
    this.blurA = new THREE.WebGLRenderTarget(width, height, { ...linear, depthBuffer: true })
    this.blurB = new THREE.WebGLRenderTarget(width, height, { ...linear, depthBuffer: false })
    this.blurA.texture.generateMipmaps = false
    this.blurB.texture.generateMipmaps = false
    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, direction: { value: new THREE.Vector2() } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 direction;
        varying vec2 vUv;
        void main() {
          vec4 sum = texture2D(tDiffuse, vUv) * 0.2270270270;
          sum += (texture2D(tDiffuse, vUv + direction * 1.3846153846) + texture2D(tDiffuse, vUv - direction * 1.3846153846)) * 0.3162162162;
          sum += (texture2D(tDiffuse, vUv + direction * 3.2307692308) + texture2D(tDiffuse, vUv - direction * 3.2307692308)) * 0.0702702703;
          gl_FragColor = sum;
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
    this.blurScene = new THREE.Scene()
    this.blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.blurQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMaterial)
    this.blurQuad.frustumCulled = false
    this.blurScene.add(this.blurQuad)
    this.wideCamera = new THREE.PerspectiveCamera(this.camera.fov, 1, this.camera.near, this.camera.far)
  }

  private blurPass(source: THREE.WebGLRenderTarget, target: THREE.WebGLRenderTarget, dx: number, dy: number, width: number, height: number) {
    const { renderer } = this
    renderer.setRenderTarget(target)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, width, height)
    renderer.clear()
    this.blurMaterial!.uniforms.tDiffuse.value = source.texture
    this.blurMaterial!.uniforms.direction.value.set(dx, dy)
    renderer.render(this.blurScene!, this.blurCamera!)
  }

  /**
   * 3 jugadores: la vista de P3 va abajo centrada y deja dos bandas. Se renderiza una versión ancha de esa misma
   * cámara a 1/8, se difumina en dos pasadas y se pinta en toda la fila inferior; la vista nítida de P3 tapa el centro
   * y las bandas quedan con el fondo borroso, no en negro.
   */
  private renderThreeBackdrop(width: number, height: number) {
    const third = this.localViews[1]
    if (!third) return
    const bandHeight = Math.floor(height / 2)
    const w = Math.max(64, Math.round(width / 8))
    const h = Math.max(36, Math.round(bandHeight / 8))
    this.ensureBlur(w, h)
    const { renderer } = this
    renderer.setRenderTarget(this.blurA!)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, w, h)
    renderer.clear()
    this.wideCamera.copy(third.camera)
    this.wideCamera.aspect = width / bandHeight
    this.wideCamera.updateProjectionMatrix()
    // La vista ancha es la de P3: su propio cuerpo no debe salir en el fondo.
    this.remotePlayers.setPlayerVisible(third.slot.id, false)
    renderer.render(this.sky.view.scene, this.wideCamera)
    renderer.render(this.scene, this.wideCamera)
    this.remotePlayers.setPlayerVisible(third.slot.id, true)
    this.blurPass(this.blurA!, this.blurB!, 2 / w, 0, w, h)
    this.blurPass(this.blurB!, this.blurA!, 0, 2 / h, w, h)
    renderer.setRenderTarget(null)
    renderer.setScissorTest(true)
    renderer.setViewport(0, 0, width, bandHeight)
    renderer.setScissor(0, 0, width, bandHeight)
    this.blurMaterial!.uniforms.tDiffuse.value = this.blurA!.texture
    this.blurMaterial!.uniforms.direction.value.set(0, 0)
    renderer.render(this.blurScene!, this.blurCamera!)
  }

  private disposeBlur() {
    this.blurA?.dispose()
    this.blurB?.dispose()
    this.blurMaterial?.dispose()
    if (this.blurQuad) {
      this.blurQuad.geometry.dispose()
      this.blurScene?.remove(this.blurQuad)
    }
    this.blurA = this.blurB = null
    this.blurScene = null
    this.blurCamera = null
    this.blurMaterial = null
    this.blurQuad = null
    this.blurSize = { w: 0, h: 0 }
  }

  /**
   * Solo desarrollo: dibuja `players` vistas de la misma escena en los rectángulos de `splitRects`, cada una con
   * una cámara separada `splitSpread` metros y mirando al jugador. No es la implementación definitiva (no hay
   * HUD por vista ni blur de 3), pero usa el mismo reparto y el mismo mundo, así que sirve para medir.
   *
   * Con `splitShadowOnce` el mapa de sombras se calcula una vez por frame y lo reutilizan las demás vistas; sin
   * él, cada `render` lo vuelve a calcular (el caso malo que hay que evitar en el modo real).
   */
  private renderSplit(players: number) {
    const { renderer } = this
    const size = renderer.getSize(new THREE.Vector2())
    const rects = splitRects(players, size.x, size.y)
    const origins = this.splitOrigins(players)
    const shadowAutoUpdate = renderer.shadowMap.autoUpdate
    if (this.splitShadowOnce) {
      renderer.shadowMap.autoUpdate = false
      renderer.shadowMap.needsUpdate = true
    }
    // Con 3 jugadores quedan dos bandas laterales que ninguna vista cubre: se limpian una vez para que no
    // arrastren el frame anterior. En el modo real las rellenará el blur.
    renderer.setScissorTest(false)
    renderer.setScissor(0, 0, size.x, size.y)
    renderer.clear()
    renderer.setScissorTest(true)
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i]!
      // WebGL cuenta desde abajo; el reparto de `splitRects`, desde arriba.
      const y = size.y - rect.y - rect.h
      renderer.setViewport(rect.x, y, rect.w, rect.h)
      renderer.setScissor(rect.x, y, rect.w, rect.h)
      // `autoClear` está apagado: sin esto, cada vista arrastraría la anterior. El scissor limita el borrado.
      renderer.clear()
      const camera = this.splitCamera(i, rect.w / rect.h, origins[i]!)
      renderer.render(this.sky.view.scene, camera)
      renderer.render(this.scene, camera)
    }
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, size.x, size.y)
    renderer.setScissor(0, 0, size.x, size.y)
    renderer.shadowMap.autoUpdate = shadowAutoUpdate
  }

  /** Dónde se colocan las cámaras del prototipo: un círculo de `splitSpread` metros alrededor del jugador. */
  private splitOrigins(players: number): { x: number; y: number; z: number }[] {
    const origins: { x: number; y: number; z: number }[] = []
    for (let i = 0; i < players; i++) {
      const angle = (i / Math.max(1, players)) * Math.PI * 2 + Math.PI / 4
      const x = this.camera.position.x + Math.cos(angle) * this.splitSpread
      const z = this.camera.position.z + Math.sin(angle) * this.splitSpread
      const y = Math.max(this.sim.island.heightAt(x, z) + EYE_HEIGHT, WATER_LEVEL + 0.6)
      origins.push({ x, y, z })
    }
    return origins
  }

  /** La cámara de la vista `index` del prototipo: el mismo FOV que la del jugador, con el aspecto de su rectángulo. */
  private splitCamera(index: number, aspect: number, origin: { x: number; y: number; z: number }): THREE.PerspectiveCamera {
    let camera = this.splitCameras[index]
    if (!camera) {
      camera = new THREE.PerspectiveCamera(this.camera.fov, aspect, this.camera.near, this.camera.far)
      camera.rotation.order = 'YXZ'
      this.splitCameras[index] = camera
    }
    camera.fov = this.camera.fov
    camera.aspect = aspect
    camera.near = this.camera.near
    camera.far = this.camera.far
    camera.updateProjectionMatrix()
    camera.position.set(origin.x, origin.y, origin.z)
    // Con separación 0 todas las cámaras caen en el mismo punto: mirar al centro sería un `lookAt` a sí misma.
    if (this.splitSpread < 0.01) camera.quaternion.copy(this.camera.quaternion)
    else camera.lookAt(this.camera.position.x, this.camera.position.y, this.camera.position.z)
    return camera
  }

  /** La cámara del menú, en la isla que se ve. `false`: no se pudo (se usa la del jugador). */
  private placeStage(dt: number): boolean {
    const { sim, menu } = this
    this.menuStage.setIsland(sim.island, sim.obstacles, sim.spawnCenter)
    // Encima del tablón normal (ajustes y controles son más anchos; los resultados de la sala, una tarjeta centrada)
    // el personaje quedaría tapado.
    const showCharacter = menu.top === null && menu.screen !== 'results' && menu.screen !== 'loading'
    // En la sala de espera, todos en fila con su nombre.
    const client = this.net?.client
    const match = client?.match
    this.menuStage.setCast(
      menu.screen === 'room' && match?.phase === 'lobby' ? match.players.map(({ id, name }) => ({ id, name, skin: client!.skins.get(id) ?? autoSkin(id) })) : null,
    )
    const placed = this.menuStage.place(this.camera, dt, window.innerWidth, showCharacter)
    menu.setStageTags(placed ? this.menuStage.tags(this.camera, window.innerWidth, window.innerHeight) : [])
    return placed
  }

  /** La skin del personaje del menú: en una sala, la que ven los demás; si no, la guardada. */
  private ownSkin(): number {
    const client = this.net?.client
    if (client && client.id >= 0) return client.skins.get(client.id) ?? autoSkin(client.id)
    return this.savedSkin ?? 0
  }

  /** Detrás y por encima del compañero, girando con él poco a poco; nunca bajo el suelo ni bajo el agua. */
  private placeSpectatorCamera(pose: { x: number; y: number; z: number; yaw: number }, dt: number) {
    if (this.snapSpectator) this.spectatorYaw = pose.yaw
    else this.spectatorYaw += (euclideanModulo(pose.yaw - this.spectatorYaw + Math.PI, 2 * Math.PI) - Math.PI) * (1 - Math.exp(-dt * SPECTATOR_TURN))
    this.snapSpectator = false
    const yaw = this.spectatorYaw
    const x = pose.x + Math.sin(yaw) * SPECTATOR_BACK
    const z = pose.z + Math.cos(yaw) * SPECTATOR_BACK
    const y = Math.max(pose.y + EYE_HEIGHT + SPECTATOR_UP, this.sim.island.heightAt(x, z) + 0.6, WATER_LEVEL + 0.6)
    this.renderPos.x = pose.x
    this.renderPos.y = pose.y
    this.renderPos.z = pose.z
    this.camera.position.set(x, y, z)
    this.camera.lookAt(pose.x, pose.y + EYE_HEIGHT, pose.z)
  }

  private updateAmbient(dt: number) {
    const { sim } = this
    let nearest = Infinity
    for (const s of sim.structures.list) {
      if (isLitCampfire(s)) nearest = Math.min(nearest, Math.hypot(s.x - this.renderPos.x, s.z - this.renderPos.z))
    }
    // En una sala el mundo sigue en pausa, y su ambiente también. Con el inventario abierto también sigue.
    const online = this.net !== null && !this.net.closed
    this.sound.update(dt, {
      active: inGame(this.state) || online,
      night: 1 - THREE.MathUtils.smoothstep(sunDirection(skyPhase(sim.clock), this.sun).y, -0.1, 0.25),
      campfire: Math.max(0, 1 - nearest / CAMPFIRE_HEARING),
    })
  }
}

function noticeText(notice: Exclude<Notice, { type: 'chat' }>): string {
  switch (notice.type) {
    case 'join':
      return `${notice.name} se ha unido`
    case 'leave':
      return `${notice.name} se ha ido`
    case 'islandReset':
      return 'La isla se ha reiniciado por una actualización'
  }
}

/** Si el foco está en un campo de texto (el chat, el código de una sala): esas teclas son suyas, no del juego. */
function types(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
}
