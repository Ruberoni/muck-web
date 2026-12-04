import type { ItemId } from './inventory'
import type { Biome } from './world/biomes'

export const STEP = 1 / 60
export const MAX_FRAME_DT = 0.1
export const MAX_STEPS_PER_FRAME = 6

export const EYE_HEIGHT = 1.7
export const PLAYER_RADIUS = 0.4
export const WALK_SPEED = 6
export const SPRINT_SPEED = 10
export const WATER_SPEED_FACTOR = 0.5
export const GRAVITY = 20
export const JUMP_VELOCITY = 7
export const GROUND_SNAP = 0.2
export const WORLD_BOUND_FACTOR = 0.48

// Por debajo de esta altura de terreno el jugador vadea; por debajo de FLOAT_DEPTH, flota.
export const WADE_DEPTH = 0.3
export const FLOAT_DEPTH = 1.1

export const STAMINA_MAX = 100
export const SPRINT_COST_PER_SEC = 20
export const JUMP_COST = 10
export const STAMINA_REGEN_PER_SEC = 15
export const STAMINA_REGEN_DELAY = 1
export const STAMINA_RECOVER_THRESHOLD = 15

export const HEALTH_MAX = 100
export const HUNGER_MAX = 100
// De lleno a vacío en unos 4 minutos; con hambre a 0 la vida baja hasta morir en 50 s.
export const HUNGER_DRAIN_PER_SEC = 0.4
export const STARVE_DAMAGE_PER_SEC = 2
// Por encima de este hambre la vida se regenera.
export const HEALTH_REGEN_HUNGER = 30
export const HEALTH_REGEN_PER_SEC = 1
/** Segundos sin regeneración natural tras recibir daño: esperando no se cura en mitad de una pelea. */
export const HEALTH_REGEN_DELAY = 8
/** El calor de una fogata encendida cura a esta distancia o menos (en horizontal, del jugador al borde de la fogata). */
export const CAMPFIRE_HEAL_RANGE = 4
/**
 * Vida por segundo que da ese calor, además de la natural: también durante la pausa tras recibir daño y con cualquier
 * hambre por encima de 0. La mejora "regen" del mercader no la cambia, y varias fogatas no se suman.
 */
export const CAMPFIRE_HEAL_PER_SEC = 0.5
export const EAT_KEY = 'KeyF'
/** Comiendo o bebiendo se anda a esta parte de la velocidad, sin correr. */
export const EAT_SPEED_FACTOR = 0.5
/** Una flecha del trasgo gigante aturde un poco: tantos segundos andando a esta parte de la velocidad. */
export const ARROW_DAZE = { seconds: 0.5, factor: 0.6 }
/**
 * El fuego del Guardián del meteorito prende al que le da: arde `seconds` segundos y cada `every` pierde `damage` (lo
 * resta la armadura, no el escudo). Otro fuego vuelve a empezar la cuenta; meterse en el agua lo apaga.
 */
export const BURN = { seconds: 3, every: 0.5, damage: 4 }

export interface ConsumableDef {
  /** Segundos que se tarda en comerlo o beberlo: el efecto llega al acabar. */
  time: number
  /** Hambre que devuelve. */
  food: number
  /** Vida que cura al momento. */
  heal?: number
  /** Curación poco a poco: se suma a la natural, sigue aunque se reciba daño y otra solo renueva el tiempo. */
  regen?: { perSec: number; seconds: number }
  /** Resistencia que devuelve al momento. */
  stamina?: number
  /** Segundos en los que correr y saltar no gastan resistencia (el escudo sí). Otra solo renueva el tiempo. */
  breath?: number
  /** Segundos con la velocidad multiplicada por `factor`. */
  speed?: { factor: number; seconds: number }
  /** Segundos con el daño recibido multiplicado por `factor` (menos de 1). */
  guard?: { factor: number; seconds: number }
  /** Lo que hace en el mundo, no en quien lo toma (lo decide la simulación): calmar a los mobs u olvidar un rasgo. */
  world?: 'calm' | 'forget'
}

export const CONSUMABLE_DEFS: Partial<Record<ItemId, ConsumableDef>> = {
  berry: { time: 0.6, food: 15 },
  // Se puede comer, pero llena poco: compensa asarla.
  raw_meat: { time: 0.9, food: 8 },
  cooked_meat: { time: 0.9, food: 45, heal: 15 },
  berry_infusion: { time: 1, food: 0, regen: { perSec: 2, seconds: 20 } },
  healing_herb: { time: 0.7, food: 0, heal: 25 },
  // Llena la resistencia y deja correr sin gastarla: con varias seguidas se corre sin parar.
  mint: { time: 0.6, food: 0, stamina: STAMINA_MAX, breath: 20 },
  // Lo que vende el mercader (merchant.ts).
  healing_potion: { time: 1.1, food: 0, heal: 60 },
  speed_potion: { time: 1.1, food: 0, speed: { factor: 1.3, seconds: 60 } },
  stamina_potion: { time: 1.1, food: 0, stamina: STAMINA_MAX, breath: 60 },
  stone_potion: { time: 1.1, food: 0, guard: { factor: 0.7, seconds: 60 } },
  calm_incense: { time: 1.2, food: 0, world: 'calm' },
  forget_amulet: { time: 1, food: 0, world: 'forget' },
}

export const MOUSE_SENSITIVITY = 0.002
export const MAX_PITCH = (89 * Math.PI) / 180
// Solo se aplica sin unadjustedMovement: descarta los picos de movementX/Y de Chrome.
export const MOUSE_SPIKE_LIMIT = 450
// Rueda: un paso de hotbar cada tantos píxeles seguidos; tras una pausa el primer evento cuenta ya.
export const WHEEL_STEP_PX = 50
export const WHEEL_LINE_PX = 40
export const WHEEL_GESTURE_GAP_MS = 150

export const REACH = 3.5
/**
 * Segundos entre golpes, salvo que el arma diga otra cosa (ToolDef.cooldown). Los golpes van un 50 % más lentos que
 * al principio (0,45 y 0,28 s), para que se vea cómo se prepara, cae y vuelve cada uno; a cambio, todo el daño de los
 * golpes (herramientas, espadas y mano) es ×1,5, y la armadura y la coraza de los jefes también: se tala, se pica y se
 * mata casi en el mismo tiempo que antes, con menos golpes y más contundentes.
 */
export const HIT_COOLDOWN = 0.675
const SWORD_COOLDOWN = 0.42
/**
 * Segundos desde que empieza un golpe (`playerSwing`, la animación) hasta que pega (`playerStrike`), por clase de
 * arma: casi la mitad del golpe, que es lo que tarda en echarse atrás y caer. Siempre menos que la espera entre golpes.
 */
export const STRIKE_DELAY: Record<WeaponClass, number> = { sword: 0.2, axe: 0.31, pickaxe: 0.31, hand: 0.26 }
/** Enemigos a los que alcanza un golpe de espada como mucho, contando al apuntado (Interaction). */
export const SWEEP_TARGETS = 4
/** Enemigos y props a los que alcanza un golpe de hacha o pico como mucho, contando al apuntado (Interaction). */
export const TOOL_SWEEP_TARGETS = 2
export const WOBBLE_DURATION = 0.15

/** Familia de un prop: decide su forma, su hitbox, de dónde cae lo que suelta y cómo suena. */
export type PropFamily = 'tree' | 'rock' | 'bush' | 'herb'
/** Familia de una herramienta: el hacha tala árboles, el pico rompe rocas y la espada solo sirve para pelear. */
export type ToolFamily = 'axe' | 'pickaxe' | 'sword'

export interface PropDef {
  name: string
  verb: string
  family: PropFamily
  /** Herramienta que le hace más daño (y la única que sirve desde el nivel 1); null: ninguna (arbustos). */
  tool: ToolFamily | null
  /** Nivel 0: cualquier cosa sirve. Desde el 1, solo una herramienta de su familia de ese nivel o más (tiers.ts). */
  tier: number
  hp: number
  drop: { item: ItemId; amount: number }
  /**
   * Se recoge poco a poco: cada golpe quita 1 de vida y da el drop; a 0 no se destruye y se rellena solo. `regrow`
   * son los segundos que tarda en volver cada unidad, y `empty`, lo que dice el HUD cuando no queda nada.
   */
  harvest?: { regrow: number; empty: string }
}

// Cada baya es un punto de vida del arbusto. Las que faltan vuelven de una en una: vacío se llena en 90 s.
export const BERRIES_PER_BUSH = 6
export const BERRY_REGROW = 15

// Las claves son los tipos de prop: `PropKind` (props.ts) se saca de aquí, así que un tipo nuevo solo se añade aquí.
export const PROP_DEFS: Record<'tree' | 'birch' | 'darkpine' | 'rock' | 'iron_ore' | 'mithril_ore' | 'bush' | 'healing_herb' | 'coal_ore' | 'crystal_ore' | 'deadtree' | 'mint', PropDef> = {
  // Recolectar lleva tiempo, y el tiempo es lo que falta: mejorar una herramienta es ganarlo.
  tree: { name: 'Árbol', verb: 'talar', family: 'tree', tool: 'axe', tier: 0, hp: 16, drop: { item: 'wood', amount: 4 } },
  birch: { name: 'Abedul', verb: 'talar', family: 'tree', tool: 'axe', tier: 2, hp: 40, drop: { item: 'birch_wood', amount: 4 } },
  darkpine: { name: 'Pino oscuro', verb: 'talar', family: 'tree', tool: 'axe', tier: 3, hp: 72, drop: { item: 'dark_wood', amount: 4 } },
  // En la playa y la montaña: su madera seca arde el doble en el horno.
  deadtree: { name: 'Árbol muerto', verb: 'talar', family: 'tree', tool: 'axe', tier: 2, hp: 30, drop: { item: 'dry_wood', amount: 3 } },
  rock: { name: 'Roca', verb: 'picar', family: 'rock', tool: 'pickaxe', tier: 1, hp: 20, drop: { item: 'stone', amount: 3 } },
  iron_ore: { name: 'Mena de hierro', verb: 'picar', family: 'rock', tool: 'pickaxe', tier: 2, hp: 60, drop: { item: 'iron_ore', amount: 3 } },
  mithril_ore: { name: 'Mena de mithril', verb: 'picar', family: 'rock', tool: 'pickaxe', tier: 3, hp: 96, drop: { item: 'mithril_ore', amount: 5 } },
  // El combustible bueno del horno y del destilador: arde cuatro veces más que la madera.
  coal_ore: { name: 'Mena de carbón', verb: 'picar', family: 'rock', tool: 'pickaxe', tier: 1, hp: 24, drop: { item: 'coal', amount: 2 } },
  // En las cimas, junto al mithril: para el escudo de cristal.
  crystal_ore: { name: 'Mena de cristal', verb: 'picar', family: 'rock', tool: 'pickaxe', tier: 3, hp: 72, drop: { item: 'crystal', amount: 3 } },
  bush: {
    name: 'Arbusto de bayas',
    verb: 'recoger',
    family: 'bush',
    tool: null,
    tier: 0,
    hp: BERRIES_PER_BUSH,
    drop: { item: 'berry', amount: 1 },
    harvest: { regrow: BERRY_REGROW, empty: 'sin bayas' },
  },
  healing_herb: {
    name: 'Hierba curativa',
    verb: 'recoger',
    family: 'herb',
    tool: null,
    tier: 0,
    hp: 1,
    drop: { item: 'healing_herb', amount: 1 },
    harvest: { regrow: 90, empty: 'ya recogida' },
  },
  // Como la hierba curativa, en la pradera: devuelve la resistencia.
  mint: {
    name: 'Menta silvestre',
    verb: 'recoger',
    family: 'herb',
    tool: null,
    tier: 0,
    hp: 1,
    drop: { item: 'mint', amount: 1 },
    harvest: { regrow: 60, empty: 'ya recogida' },
  },
}

/** Daño de un golpe contra props a mano o con una herramienta de otra familia (1 ×1,5, redondeado: ver HIT_COOLDOWN). */
export const BASE_DAMAGE = 2
/** Daño de un golpe contra enemigos a mano o con algo que no es un arma. */
export const HAND_ATTACK = 15

// Lo que sueltan árboles, rocas y trasgos cae al suelo (una pieza por unidad) y se recoge al pasar por encima.
/** Segundos desde que cae hasta que se puede recoger: se ve saltar antes de que el jugador lo coja. */
export const PICKUP_DELAY = 0.5
/** Distancia horizontal (desde el centro del jugador) a la que se recoge. */
export const PICKUP_RADIUS = 0.9
/** Más cerca que esto, si cabe en la hotbar, se desliza hacia el jugador. */
export const PICKUP_MAGNET = 1.6
export const PICKUP_MAGNET_SPEED = 6
/** Lo que tira un jugador (Q) no lo puede recoger él durante este tiempo: si no, el imán se lo devolvería al momento. */
export const DROP_PICKUP_DELAY = 2

export interface ToolDef {
  family: ToolFamily
  /** 1 madera, 2 piedra, 3 hierro, 4 mithril, 5 meteorito (la mano es el nivel 0). */
  tier: number
  /** Daño contra los props de su familia; contra el resto se golpea como a mano (la regla está en tiers.ts). */
  damage: number
  /** Daño contra enemigos, sea cual sea la familia de la herramienta. */
  attack: number
  /** Segundos entre golpes; sin él, HIT_COOLDOWN. */
  cooldown?: number
}

export const TOOL_DEFS: Partial<Record<ItemId, ToolDef>> = {
  wood_axe: { family: 'axe', tier: 1, damage: 3, attack: 30 },
  stone_axe: { family: 'axe', tier: 2, damage: 6, attack: 42 },
  iron_axe: { family: 'axe', tier: 3, damage: 9, attack: 60 },
  // El mithril no abre nada de nivel 4: da velocidad (abedul y mena de hierro de un golpe) y ataque.
  mithril_axe: { family: 'axe', tier: 4, damage: 18, attack: 90 },
  // Un tercio más de ataque que el mithril (×4/3). Tampoco abren nada: son pura velocidad. El hacha hace 30, no 24: con
  // 24 el árbol muerto seguiría en 2 golpes, los mismos que con la de mithril (tiers.test.ts).
  meteor_axe: { family: 'axe', tier: 5, damage: 30, attack: 120 },
  wood_pickaxe: { family: 'pickaxe', tier: 1, damage: 3, attack: 30 },
  stone_pickaxe: { family: 'pickaxe', tier: 2, damage: 6, attack: 42 },
  iron_pickaxe: { family: 'pickaxe', tier: 3, damage: 9, attack: 60 },
  mithril_pickaxe: { family: 'pickaxe', tier: 4, damage: 18, attack: 90 },
  // El doble que el mithril, no ×4/3: con 24 la roca y la mena de carbón seguirían en 2 golpes, los mismos que con
  // el de mithril, y tiers.test.ts exige que cada nivel rompa más deprisa lo que el anterior no rompía de un golpe.
  meteor_pickaxe: { family: 'pickaxe', tier: 5, damage: 36, attack: 120 },
  // Algo menos de daño que una herramienta de su nivel, pero más cadencia y golpe en arco: las armas para pelear.
  wood_sword: { family: 'sword', tier: 1, damage: 1, attack: 25, cooldown: SWORD_COOLDOWN },
  stone_sword: { family: 'sword', tier: 2, damage: 1, attack: 37.5, cooldown: SWORD_COOLDOWN },
  iron_sword: { family: 'sword', tier: 3, damage: 1, attack: 52.5, cooldown: SWORD_COOLDOWN },
  mithril_sword: { family: 'sword', tier: 4, damage: 1, attack: 75, cooldown: SWORD_COOLDOWN },
  // La mejor arma del juego, y la única con más cadencia que las demás espadas.
  meteor_sword: { family: 'sword', tier: 5, damage: 1, attack: 97.5, cooldown: 0.375 },
}

/** Con qué se golpea a un enemigo: una familia de herramienta o, con cualquier otra cosa, la mano. */
export type WeaponClass = ToolFamily | 'hand'
/** Cuánto le ha hecho un golpe a un enemigo, por su debilidad al arma: la vista y el sonido lo distinguen. */
export type HitEfficacy = 'effective' | 'normal' | 'resisted'
/** Cómo se comporta un enemigo. */
export type EnemyAI = 'chase' | 'charge' | 'ranged' | 'guard'

/**
 * Embestida: es un ataque especial (`charge`, con su distancia, su aviso agachado y lo que queda agotado al acabar);
 * esto es la carrera: en línea recta `time` segundos a `speed`.
 */
export interface ChargeDef {
  speed: number
  time: number
  /** Daño si alcanza al jugador (sin él, el de su golpe normal): un golpe fuerte al final de la carrera. */
  damage?: number
}

/** Por cuánto se multiplica el daño a un jefe aturdido tras embestir. */
export const DAZED_DAMAGE = 2

/** Guarda las distancias: se acerca hasta `max` metros y retrocede si tiene al jugador a menos de `flee`. */
export interface KeepDef {
  flee: number
  max: number
}

/**
 * A distancia: hasta `range` metros se para `windup` segundos (apunta) y lanza `projectile` desde `height` metros a
 * `speed` m/s hacia donde está el jugador al soltarlo; después queda `recover` segundos quieto, acabando el
 * lanzamiento. Lanza cada `attackInterval` segundos y, según el enemigo, hasta `jitter` más: no todos a la vez.
 */
export interface RangedDef {
  range: number
  height: number
  projectile: 'spear'
  speed: number
  recover: number
  jitter: number
}

/** Los ataques especiales de los jefes (los hace la simulación con `onSpecial`, enemies.ts). */
export type SpecialId =
  | 'stomp'
  | 'charge'
  | 'arrowVolley'
  | 'summonGolems'
  | 'smash'
  | 'fastRock'
  | 'lavaSlash'
  | 'fireRing'
  | 'meteorDrop'
  | 'burningGround'
  | 'pulse'
  | 'pillars'
  | 'shardFan'
  | 'lightBeam'

/**
 * Un ataque especial: a `min`–`max` metros del jugador avisa `windup` segundos (con la pose `look`), ataca y queda
 * `recover` segundos agotado, quieto y recibiendo DAZED_DAMAGE veces el daño: el hueco para golpearlo. Cada uno tiene su
 * espera (`cooldown`) y entre dos cualesquiera pasan al menos SPECIAL_GAP segundos. Con `repeat`, ataca `count` veces,
 * cada `every` segundos (las demás, ya agotado; `recover` tiene que alcanzar para todas).
 */
export interface SpecialDef {
  id: SpecialId
  min: number
  max: number
  windup: number
  cooldown: number
  recover: number
  look: 'crouch' | 'aim'
  repeat?: { count: number; every: number }
}

/** Segundos entre el final de un ataque especial y el principio del siguiente, sea cual sea. */
export const SPECIAL_GAP = 2.5
/** Con la coraza rota, las esperas de los ataques especiales se quedan en esto: el Coloso se enfada. */
export const SHELL_BROKEN_PACE = 0.75

/**
 * Lo que hace cada ataque especial, en un solo sitio: lo usa la simulación para crearlo y la arena de desarrollo
 * para enseñarlo en el panel. Los números son los mismos que antes vivían en `Simulation.special`.
 */
export interface SpecialAttackStats {
  name: string
  /** Lo que quita de lleno, sin armadura ni escudo. */
  damage: number
  /** Segundos entre el aviso y el golpe (0: pega al momento). */
  warning: number
  /** Radio de la zona, del anillo o del estallido. */
  radius: number
  /** Ancho del anillo (solo las ondas). */
  width?: number
  /** Velocidad de la onda o del proyectil. */
  speed?: number
  /** Alcance hacia delante (golpes al suelo y tajo de lava). */
  reach?: number
  /** Altura desde la que sale un proyectil. */
  height?: number
  /** Proyectiles, charcos, pilares o meteoritos que salen de una vez. */
  count?: number
  /** Cuántos más salen enfurecido (si cambia). */
  furyCount?: number
  /** Separación entre varios (pilares o meteoritos). */
  spacing?: number
  /** Metros hasta el primer pilar. */
  first?: number
  /** Segundos entre dos del mismo ataque (flechas, pilares, meteoritos). */
  every?: number
  /** Segundos que dura el suelo ardiendo. */
  duration?: number
  /** Abanico total del tiro de esquirlas, en radianes. */
  spread?: number
  /** Gólems que puede tener cerca el Lanzarrocas y a qué distancia salen. */
  max?: number
  area?: number
  ring?: number
  /** Quema al tocar. */
  burn?: boolean
  /** Para el panel de la arena. */
  note: string
}

export const SPECIAL_ATTACK_STATS: Readonly<Record<SpecialId, SpecialAttackStats>> = {
  stomp: {
    name: 'Pisotón',
    damage: 85,
    warning: 0,
    radius: 7,
    width: 1.2,
    speed: 12,
    note: 'Onda de 7 m que se esquiva saltando o alejándose.',
  },
  charge: {
    name: 'Embestida',
    damage: 100,
    warning: 0.8,
    radius: 0,
    speed: 16,
    every: 0.6,
    note: 'Corre en línea recta; apartarse durante el aviso la esquiva. Acaba aturdido.',
  },
  arrowVolley: {
    name: 'Tres flechas',
    damage: 35,
    warning: 0.9,
    radius: 0,
    speed: 30,
    height: 2.6,
    count: 3,
    every: 0.3,
    note: 'Tres flechas seguidas, cada una hacia donde estás al soltarla.',
  },
  summonGolems: {
    name: 'Llamar gólems',
    damage: 0,
    warning: 1.2,
    radius: 0,
    count: 2,
    max: 3,
    area: 20,
    ring: 3.5,
    note: 'Hasta 3 gólems de piedra a su alrededor.',
  },
  smash: {
    name: 'Golpe al suelo',
    damage: 100,
    warning: 0.7,
    radius: 2.6,
    reach: 2,
    note: 'Golpea el suelo delante; alejarse durante el aviso lo esquiva.',
  },
  fastRock: {
    name: 'Roca rápida',
    damage: 85,
    warning: 0.6,
    radius: 0,
    speed: 30,
    height: 3.2,
    note: 'Roca casi el doble de rápida y más fuerte que las de siempre.',
  },
  lavaSlash: {
    name: 'Tajo de lava',
    damage: 95,
    warning: 0.7,
    radius: 2.4,
    reach: 2.2,
    burn: true,
    note: 'El espadón da delante y el suelo arde; apartarse lo esquiva.',
  },
  fireRing: {
    name: 'Anillo de fuego',
    damage: 80,
    warning: 0.9,
    radius: 9,
    width: 1.4,
    speed: 8,
    count: 1,
    furyCount: 2,
    every: 0.75,
    burn: true,
    note: 'Onda lenta de 9 m; enfurecido salen dos seguidas.',
  },
  meteorDrop: {
    name: 'Meteorito',
    damage: 90,
    warning: 1,
    radius: 2.2,
    count: 1,
    furyCount: 3,
    spacing: 3.5,
    every: 0.3,
    burn: true,
    note: 'Cae donde estabas al acabar el aviso; enfurecido caen tres.',
  },
  burningGround: {
    name: 'Charcos de lava',
    damage: 12,
    warning: 0.8,
    radius: 2.2,
    count: 4,
    every: 0.5,
    duration: 5,
    burn: true,
    note: 'Cuatro charcos que queman durante 5 s.',
  },
  pulse: {
    name: 'Pulso',
    damage: 25,
    warning: 0.5,
    radius: 4.5,
    note: 'Estallido de 4,5 m a su alrededor si estás pegado.',
  },
  pillars: {
    name: 'Pilares',
    damage: 20,
    warning: 0.7,
    radius: 1.3,
    count: 6,
    first: 2,
    spacing: 2.2,
    every: 0.12,
    note: 'Fila de cristales hacia ti, uno tras otro; se esquiva de lado.',
  },
  shardFan: {
    name: 'Abanico de esquirlas',
    damage: 12,
    warning: 0.9,
    radius: 0,
    speed: 16,
    height: 2.4,
    count: 5,
    spread: 1,
    note: 'Cinco esquirlas abiertas; se esquiva entre dos o de lado.',
  },
  lightBeam: {
    name: 'Haz de luz',
    damage: 35,
    warning: 0.8,
    radius: 2.2,
    note: 'Te apunta 2 s, marca donde estás y cae al cabo de 0,8 s.',
  },
}

/** Furia: con la vida en `below` (fracción de la máxima) o menos, las esperas de sus ataques se quedan en `pace`. */
export interface FuryDef {
  below: number
  pace: number
}

/** Guarda un sitio: se despierta con un jugador a `aggro` metros y persigue mientras siga a menos de `leash` de ese sitio. */
export interface GuardDef {
  aggro: number
  leash: number
}

export interface EnemyDef {
  name: string
  verb: string
  hp: number
  speed: number
  /** Radio de colisión. */
  radius: number
  /** Escala del modelo y de su hitbox (el cuerpo de aim.ts). */
  scale: number
  damage: number
  /** Hueco (entre bordes) que deja al llegar al jugador, para que no le tape la vista. */
  gap: number
  /** Hueco máximo (entre bordes) desde el que alcanza al jugador. */
  reach: number
  attackInterval: number
  /** Espera desde que llega al jugador (o se recupera de un golpe) hasta su primer ataque. */
  windup: number
  /**
   * Cuerpo a cuerpo: segundos desde que empieza el golpe (`enemySwing`, la animación) hasta que pega. Si en ese tiempo
   * el jugador se ha alejado, falla; un golpe que lo aturde lo interrumpe. Sin él, pega al empezar.
   */
  strike?: number
  /** Velocidad a la que lo empuja un golpe. */
  knockback: number
  /** Segundos que un golpe lo deja aturdido, sin moverse ni atacar; 0: nunca se aturde. */
  stagger: number
  /** Aguante: segundos tras un aturdimiento en los que los golpes no lo aturden, no lo empujan ni le retrasan el ataque. */
  staggerGap: number
  /** Solo sale de noche. */
  nocturnal: boolean
  ai: EnemyAI
  /** Multiplicador del daño por clase de arma; lo que no está vale 1. */
  weakness: Partial<Record<WeaponClass, number>>
  /** Lo que resta a cada golpe: castiga las armas rápidas y débiles. */
  armor?: number
  /** Lo que suelta al morir. */
  loot: { item: ItemId; amount: number }[]
  /** Puntos que gasta al salir, para el futuro director de apariciones (docs/diseno-del-juego.md §4). */
  cost: number
  /** Desde qué noche sustituye a veces a un trasgo y con qué probabilidad en cada bioma (ver `spawnChance`). */
  spawn?: { fromNight: number; biomes: Record<Biome, number> }
  /** Jefe: sale solo en su noche (`bossOfNight`), con vida y botín según los jugadores, y no cuenta para el tope. */
  boss?: boolean
  charge?: ChargeDef
  ranged?: RangedDef
  /** Guarda las distancias en vez de acercarse hasta tocar al jugador. */
  keep?: KeepDef
  /** Sale de un evento, no de la noche: no cuenta para el tope, y su vida y su botín van por jugador. */
  guard?: GuardDef
  /** Jefe de luz: nace de una tumba, con vida por jugador. Guarda una pieza del avión. */
  light?: boolean
  /** Coraza, por jugador: hasta romperla a pico casi no recibe daño. */
  shell?: number
  /** Se enfurece con poca vida: ataca más seguido y algunos ataques se doblan (ver Simulation.special). */
  fury?: FuryDef
  /** Ataques especiales, en orden de preferencia cuando hay varios listos. */
  specials?: SpecialDef[]
}

export const ENEMY_DEFS: Record<'goblin' | 'golem' | 'spirit' | 'giant' | 'thrower' | 'guardian' | 'colossus' | 'dog' | 'spearGoblin', EnemyDef> = {
  // Herramientas: 7 golpes a mano, 4 de madera, 3 de piedra y 2 de hierro o mithril. Espadas: 5, 3, 2 y 2.
  goblin: {
    name: 'Trasgo',
    verb: 'atacar',
    hp: 70,
    // Algo más lento que andar: se le puede dejar atrás, pero no mientras se tala o se pica.
    speed: 5,
    radius: 0.55,
    // El modelo mide unos 1,4 sin escalar: escalado, los ojos quedan algo por debajo de los del jugador.
    scale: 1.25,
    damage: 10,
    gap: 0.35,
    reach: 0.7,
    attackInterval: 1.2,
    windup: 0.3,
    strike: 0.45,
    knockback: 6,
    stagger: 0.3,
    staggerGap: 0.6,
    nocturnal: true,
    ai: 'chase',
    weakness: {},
    loot: [{ item: 'raw_meat', amount: 1 }, { item: 'coin', amount: 1 }],
    cost: 1,
  },
  // Lento, duro y sin aturdirse: se rompe con el pico, y el hacha apenas le hace nada.
  golem: {
    name: 'Gólem de piedra',
    verb: 'atacar',
    hp: 170,
    speed: 3.5,
    radius: 0.8,
    scale: 1.7,
    damage: 15,
    gap: 0.35,
    reach: 0.8,
    attackInterval: 1.6,
    windup: 0.4,
    strike: 0.6,
    knockback: 0,
    stagger: 0,
    staggerGap: 0,
    nocturnal: true,
    ai: 'chase',
    weakness: { pickaxe: 2, axe: 0.5, hand: 0.5 },
    loot: [{ item: 'stone', amount: 3 }, { item: 'iron_ore', amount: 1 }, { item: 'coin', amount: 2 }],
    cost: 3,
    spawn: { fromNight: 2, biomes: { beach: 0.1, meadow: 0.1, forest: 0.1, mountain: 0.6 } },
  },
  // Rápido como quien anda y de golpe flojo: se tala con el hacha.
  spirit: {
    name: 'Espíritu del bosque',
    verb: 'atacar',
    hp: 130,
    speed: 6,
    radius: 0.5,
    scale: 1.15,
    damage: 8,
    gap: 0.35,
    reach: 0.7,
    attackInterval: 1,
    windup: 0.25,
    strike: 0.5,
    knockback: 6,
    stagger: 0.3,
    staggerGap: 0.6,
    nocturnal: true,
    ai: 'chase',
    weakness: { axe: 2, pickaxe: 0.5, hand: 0.5 },
    loot: [{ item: 'wood', amount: 4 }, { item: 'birch_wood', amount: 1 }, { item: 'coin', amount: 2 }],
    cost: 2,
    spawn: { fromNight: 2, biomes: { beach: 0.05, meadow: 0.15, forest: 0.6, mountain: 0.05 } },
  },
  // Mini-boss: más rápido que andar, y embiste. 1,8 veces el trasgo.
  giant: {
    name: 'Trasgo gigante',
    verb: 'atacar',
    hp: 1800,
    armor: 15,
    speed: 6.5,
    radius: 0.95,
    scale: 2.25,
    damage: 25,
    gap: 0.35,
    reach: 0.9,
    attackInterval: 1.4,
    windup: 0.5,
    knockback: 0,
    stagger: 0,
    staggerGap: 0,
    nocturnal: true,
    ai: 'charge',
    weakness: {},
    loot: [{ item: 'raw_meat', amount: 3 }, { item: 'iron_bar', amount: 2 }, { item: 'boss_trophy', amount: 1 }, { item: 'coin', amount: 12 }],
    cost: 8,
    boss: true,
    // Embestida: corre hacia el jugador y, si lo alcanza, le da un golpe con la lanza que mata sin armadura.
    charge: { speed: 16, time: 0.6, damage: 100 },
    specials: [
      // Pisotón: salta y cae clavando la lanza, con una onda de 7 m que se esquiva saltando o alejándose.
      { id: 'stomp', min: 0, max: 6, windup: 0.8, cooldown: 5, recover: 1.4, look: 'crouch' },
      // Embestida: a 5–9 m se agacha, carga en línea recta hacia donde estabas y queda aturdido al acabar.
      { id: 'charge', min: 5, max: 9, windup: 0.8, cooldown: 8, recover: 2.5, look: 'crouch' },
      // Tres flechas fuertes con el arco, seguidas y rápidas, cada una hacia donde está el jugador al soltarla.
      { id: 'arrowVolley', min: 10, max: 26, windup: 0.9, cooldown: 10, recover: 1.2, look: 'aim', repeat: { count: 3, every: 0.3 } },
    ],
  },
  // Mini-boss a distancia, un gólem de roca grande: más lento que andar, para que se le pueda alcanzar, y sus rocas se
  // esquivan. Llama gólems de piedra; pegado, golpea fuerte; de lejos, tira una roca muy rápida.
  thrower: {
    name: 'Lanzarrocas',
    verb: 'atacar',
    hp: 1400,
    armor: 7.5,
    speed: 5,
    radius: 0.8,
    scale: 1.9,
    damage: 15,
    gap: 0.35,
    reach: 0.9,
    attackInterval: 2.5,
    windup: 0.7,
    knockback: 0,
    stagger: 0,
    staggerGap: 0,
    nocturnal: true,
    ai: 'ranged',
    weakness: {},
    loot: [{ item: 'mithril_ore', amount: 2 }, { item: 'stone', amount: 6 }, { item: 'boss_trophy', amount: 1 }, { item: 'coin', amount: 10 }],
    cost: 7,
    boss: true,
    keep: { flee: 8, max: 14 },
    specials: [
      // Golpe fuerte: si lo tienes pegado, golpea el suelo delante con los dos puños.
      { id: 'smash', min: 0, max: 4, windup: 0.7, cooldown: 4.5, recover: 1.2, look: 'crouch' },
      // Llama gólems de piedra: salen del suelo a su alrededor (hasta SUMMON_MAX a la vez).
      { id: 'summonGolems', min: 0, max: 30, windup: 1.2, cooldown: 22, recover: 1.5, look: 'crouch' },
      // Roca rápida: casi el doble de rápida que las de siempre, y más fuerte.
      { id: 'fastRock', min: 4, max: 24, windup: 0.6, cooldown: 5, recover: 0.8, look: 'aim' },
    ],
  },
  // Guarda el meteorito de día y de noche, hasta que lo matan. Más lento que andar, y el pico lo rompe antes. Su fuego
  // quema (BURN) y sus ataques casi matan, como los de los otros jefes; con media vida se enfurece (`fury`).
  guardian: {
    name: 'Guardián del meteorito',
    verb: 'atacar',
    hp: 1500,
    armor: 15,
    speed: 4.5,
    radius: 0.9,
    scale: 2,
    damage: 15,
    gap: 0.35,
    reach: 0.9,
    attackInterval: 1.4,
    windup: 0.6,
    knockback: 0,
    stagger: 0,
    staggerGap: 0,
    nocturnal: false,
    ai: 'guard',
    weakness: { pickaxe: 1.5 },
    loot: [{ item: 'meteor_fragment', amount: 3 }, { item: 'coin', amount: 5 }],
    cost: 6,
    guard: { aggro: 15, leash: 25 },
    fury: { below: 0.5, pace: 0.7 },
    specials: [
      // Tajo de lava: pegado, baja el espadón delante y el suelo arde donde da. Se esquiva apartándose.
      { id: 'lavaSlash', min: 0, max: 3.5, windup: 0.7, cooldown: 5, recover: 1.1, look: 'crouch' },
      // Anillo de fuego: una onda lenta de 9 m que se esquiva saltando (enfurecido, dos seguidas).
      { id: 'fireRing', min: 0, max: 6, windup: 0.9, cooldown: 5, recover: 1.4, look: 'crouch' },
      // Suelo ardiente: cuatro charcos de lava alrededor del jugador que queman 5 s.
      { id: 'burningGround', min: 3, max: 18, windup: 1, cooldown: 10, recover: 1.3, look: 'aim' },
      // Meteorito: alza el espadón, marca donde estás y cae uno pequeño 1 s después (enfurecido, tres).
      { id: 'meteorDrop', min: 2, max: 22, windup: 0.8, cooldown: 6, recover: 1, look: 'aim' },
    ],
  },
  // Jefe de luz: casi no recibe daño hasta que un pico le rompe la coraza. Guarda el motor del avión.
  colossus: {
    name: 'Coloso de Cristal',
    verb: 'atacar',
    hp: 3000,
    armor: 22.5,
    shell: 600,
    speed: 4.5,
    radius: 1.1,
    scale: 2.6,
    damage: 30,
    gap: 0.35,
    reach: 1,
    attackInterval: 1.6,
    windup: 0.7,
    knockback: 0,
    stagger: 0,
    staggerGap: 0,
    nocturnal: false,
    ai: 'chase',
    weakness: {},
    loot: [{ item: 'plane_engine', amount: 1 }, { item: 'coin', amount: 20 }],
    cost: 10,
    light: true,
    specials: [
      // Pulso: si estás pegado a él, un estallido de 4,5 m a su alrededor.
      { id: 'pulse', min: 0, max: 4, windup: 0.7, cooldown: 5, recover: 1.2, look: 'crouch' },
      // Pilares: una fila de cristales que brotan del suelo, uno tras otro, hacia el jugador.
      { id: 'pillars', min: 1, max: 16, windup: 0.9, cooldown: 10, recover: 1.3, look: 'crouch' },
      // Abanico de esquirlas: cinco, abiertas; se esquiva entre dos o de lado.
      { id: 'shardFan', min: 5, max: 20, windup: 0.9, cooldown: 9, recover: 1.1, look: 'aim' },
      // Haz de luz: te apunta 2 s, marca donde estás y cae a los 0,8 s.
      { id: 'lightBeam', min: 0, max: 30, windup: 2, cooldown: 15, recover: 1.6, look: 'aim' },
    ],
  },
  // Al final: el orden es el índice en el cable. Sale en manada (DOG_PACK), más rápido que andar y más lento que correr:
  // obliga a gastar resistencia para escapar. Poca vida y mordiscos flojos pero seguidos.
  dog: {
    name: 'Perro salvaje',
    verb: 'atacar',
    hp: 45,
    speed: 7.5,
    radius: 0.42,
    scale: 0.72,
    damage: 4,
    gap: 0.3,
    reach: 0.6,
    attackInterval: 0.9,
    windup: 0.15,
    strike: 0.35,
    knockback: 8,
    stagger: 0.25,
    staggerGap: 0.5,
    nocturnal: true,
    ai: 'chase',
    weakness: {},
    loot: [{ item: 'raw_meat', amount: 1 }, { item: 'coin', amount: 1 }],
    cost: 1,
    spawn: { fromNight: 2, biomes: { beach: 0.15, meadow: 0.25, forest: 0.12, mountain: 0.05 } },
  },
  // Al final, por el cable. Un trasgo de cada SPEAR_GOBLIN_SHARE: se queda a 8–14 m y lanza su lanza cada 4–5 s con
  // una animación lenta que avisa (apunta 0,62 s, el `soltar` de Lanzar, y tarda 0,73 s más en acabarla).
  spearGoblin: {
    name: 'Trasgo lancero',
    verb: 'atacar',
    hp: 55,
    speed: 5,
    radius: 0.55,
    scale: 1.25,
    damage: 12,
    gap: 0.35,
    reach: 0.7,
    attackInterval: 4,
    windup: 0.62,
    knockback: 6,
    stagger: 0.3,
    staggerGap: 0.6,
    nocturnal: true,
    ai: 'ranged',
    weakness: {},
    loot: [{ item: 'raw_meat', amount: 1 }, { item: 'coin', amount: 1 }],
    cost: 1,
    keep: { flee: 8, max: 14 },
    ranged: { range: 18, height: 1.6, projectile: 'spear', speed: 16, recover: 0.73, jitter: 1 },
  },
}
export type EnemyType = keyof typeof ENEMY_DEFS
/** De los que salen como trasgos, la parte que son lanceros. */
export const SPEAR_GOBLIN_SHARE = 1 / 3
/** Cuántos perros salen juntos cuando sale uno: entre `min` y `max`, sin pasar del tope. */
export const DOG_PACK = { min: 2, max: 3 }
/** Los tipos en orden fijo: un `snap` lleva el índice en vez del nombre. */
export const ENEMY_TYPES = Object.keys(ENEMY_DEFS) as EnemyType[]

/**
 * La apariencia de un mob común, fijada al salir: 0 la de siempre, 1 la de la Noche Eterna y 2 la del tótem activado
 * (más fuerte). Los jefes y los guardianes, siempre 0.
 */
export type MobLook = 0 | 1 | 2
/** Por cuánto crece cada tipo en cada apariencia (lo demás no crece): lo mismo que `extras.escala` en su modelo. */
export const LOOK_GROWTH: Partial<Record<EnemyType, readonly [number, number, number]>> = {
  goblin: [1, 1.3, 1.3],
  spearGoblin: [1, 1.3, 1.3],
  dog: [1, 1, 1.2],
}
/** La escala de un enemigo de tipo `type` con la apariencia `look`: la de su tipo por lo que crece. */
export const enemyScale = (type: EnemyType, look: MobLook = 0) => ENEMY_DEFS[type].scale * (LOOK_GROWTH[type]?.[look] ?? 1)

export const ENEMY_SPAWN_INTERVAL = 5
/** Un jefe cada tantas noches, unos segundos después de anochecer y algo más lejos que el resto. */
export const BOSS_EVERY = 3
export const BOSS_DELAY = 20
export const BOSS_SPAWN_MIN = 38
export const BOSS_SPAWN_MAX = 50
/** Velocidad horizontal de las rocas que se lanzan. */
export const ROCK_SPEED = 14
/** Meteoritos: desde este día, uno al día a una hora al azar entre estas dos fases. */
export const METEOR_FROM_DAY = 2
export const METEOR_PHASE_MIN = 0.15
export const METEOR_PHASE_MAX = 0.4
/** Segundos desde que se anuncia hasta que cae. */
export const METEOR_WARNING = 6
/** A cuántos metros de un jugador vivo cae. */
export const METEOR_SPAWN_MIN = 40
export const METEOR_SPAWN_MAX = 70
/** Radio de la roca: bloquea el paso. */
export const METEOR_RADIUS = 1.6
/** Quien esté a menos de METEOR_BLAST metros al caer recibe este daño; también es el radio libre de props. */
export const METEOR_DAMAGE = 20
export const METEOR_BLAST = 4
/** Vida y botín de un jefe: un 50 % más por cada jugador a partir del segundo. */
export const BOSS_PER_PLAYER = 0.5
export const ENEMY_SPAWN_MIN = 34
export const ENEMY_SPAWN_MAX = 48
/** Segundos entre el aviso de una aparición (humo y sonido, `enemyIncoming`) y la salida del mob. */
export const SPAWN_WARN = 1.5
/** Enemigos a la vez la primera noche; cada noche se suman ENEMY_PER_NIGHT, hasta ENEMY_MAX. */
export const ENEMY_BASE_COUNT = 3
export const ENEMY_PER_NIGHT = 2
export const ENEMY_MAX = 12
/** Con N jugadores caben ENEMY_PER_PLAYER más por cada uno a partir del segundo, hasta ENEMY_HARD_MAX. */
export const ENEMY_PER_PLAYER = 4
export const ENEMY_HARD_MAX = 24
/** Cada cuánto vuelve a elegir a quién persigue, y cuánto más cerca debe estar otro para cambiar. */
export const ENEMY_RETARGET = 0.5
export const ENEMY_RETARGET_MARGIN = 3
/**
 * A cuántos metros ve un mob común a un jugador y se lanza a por él, y a cuántos lo suelta una vez detrás. Dos
 * cifras para que no dude en la frontera: si fueran la misma, perdería y recuperaría el objetivo a cada paso.
 * Los jefes y los guardianes no las usan (los guardianes tienen su propio `aggro` y `leash`).
 */
export const ENEMY_AGGRO = 55
export const ENEMY_AGGRO_DROP = 80
/** A cuánto vagan buscando cuando no persiguen a nadie, y qué deprisa gira su rumbo. */
export const ENEMY_WANDER_SPEED = 1.2
export const ENEMY_WANDER_SPIN = 0.35

// Distancia por delante del jugador a la que se colocan la fogata y las demás estructuras (radios en structures.ts).
export const PLACE_DISTANCE = 2.2
// Alcance de una estación al fabricar: en horizontal, del centro del jugador al borde de la estación.
export const STATION_RANGE = 3.5
/**
 * Segundos de luz de una unidad de aceite, cuánto dura menos con cada campana y cuántas guarda el faro. 39 es el
 * tope que mantiene que un destilador no baste para una noche iluminada (lighthouse.test.ts); con 40 ya empatan.
 */
export const OIL_SECONDS = 39
export const OIL_WEAR = 0.9
export const OIL_MAX = 10
/** Parte del tiempo entre campanas que debe arder el faro para que la noche cuente como iluminada. */
export const LIT_SHARE = 2 / 3
/** Con el faro encendido se reaparece en él a los tantos segundos, también en la Noche Eterna. */
export const RESPAWN_LIGHTHOUSE_DELAY = 60
/** Segundos que hay que mantener la tecla de uso para activar el tótem: no debe hacerse sin querer. */
export const TOTEM_HOLD = 3
/** El avión: vida, segundos que tarda en calentar el motor, a cuántos metros se sube y lo que cuesta repararlo. */
export const PLANE_HP = 600
export const MOTOR_TIME = 90
export const PLANE_BOARD = 8
/** Segundos que espera el avión, con el motor caliente, desde que sube el primero hasta despegar sin los que falten. */
export const PLANE_WAIT = 60
export const PLANE_REPAIR_WOOD = 10
/** Segundos que hay que mantener la tecla de uso para abrir una tumba. */
export const GRAVE_HOLD = 3
/** Lo que entra de cada golpe a quien aún tiene la coraza, si no es de pico. */
export const SHELL_RESIST = 0.1
// Solo las fogatas más cercanas al jugador iluminan: el número de luces no cambia y no recompila shaders.
export const CAMPFIRE_LIGHTS = 4
export const CAMPFIRE_LIGHT_INTENSITY = 30
export const CAMPFIRE_LIGHT_DISTANCE = 22

// Muerte en una sala (§9 del plan): el muerto mira a los demás y reaparece; con un jugador se reinicia como siempre.
/** Quien muere de día reaparece a los tantos segundos; de noche, al amanecer. */
export const RESPAWN_DAY_DELAY = 30
/** Segundos tras reaparecer sin recibir daño ni ser objetivo: los enemigos ya no se van al amanecer. */
export const RESPAWN_SHIELD = 3
/** Con todos muertos, segundos de "Game over" antes de reiniciar la isla. */
export const GAME_OVER_DELAY = 6
/** Los montones del inventario de un muerto salen desde esta altura sobre sus pies. */
export const DEATH_DROP_HEIGHT = 1
