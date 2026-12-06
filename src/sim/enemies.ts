import { MOB_MAX_SPEED, NO_SCALING, type MobScaling } from './threat'
import type { Biome } from './world/biomes'
import { DEFAULT_ISLAND, type Island } from './world/island'
import { DAY_FRACTION, DAY_LENGTH, isNight } from './world/daycycle'
import { enemyFloor, WATER_LEVEL } from './world/terrain'
import { NO_EMIT, type Emit, type PlayerId } from './events'
import { resolveCircle, type Collider, type SpatialGrid } from './collision'
import type { ProjectileKind } from './projectiles'
import {
  BOSS_DELAY,
  BOSS_EVERY,
  BOSS_PER_PLAYER,
  BOSS_SPAWN_MAX,
  BOSS_SPAWN_MIN,
  DAZED_DAMAGE,
  DOG_PACK,
  ENEMY_BASE_COUNT,
  ENEMY_DEFS,
  ENEMY_HARD_MAX,
  ENEMY_MAX,
  ENEMY_PER_NIGHT,
  ENEMY_PER_PLAYER,
  ENEMY_RETARGET,
  ENEMY_RETARGET_MARGIN,
  ENEMY_AGGRO,
  ENEMY_AGGRO_DROP,
  ENEMY_WANDER_SPEED,
  ENEMY_WANDER_SPIN,
  ENEMY_SPAWN_INTERVAL,
  ENEMY_SPAWN_MAX,
  ENEMY_SPAWN_MIN,
  ENEMY_TYPES,
  enemyScale,
  PLAYER_RADIUS,
  SHELL_RESIST,
  SPEAR_GOBLIN_SHARE,
  SHELL_BROKEN_PACE,
  SPAWN_WARN,
  SPECIAL_GAP,
  STEP,
  WADE_DEPTH,
  WORLD_BOUND_FACTOR,
  type ChargeDef,
  type EnemyDef,
  type EnemyType,
  type GuardDef,
  type HitEfficacy,
  type KeepDef,
  type MobLook,
  type RangedDef,
  type SpecialDef,
  type SpecialId,
  type WeaponClass,
} from './constants'

const SPAWN_ATTEMPTS = 12
/** Noches que tarda un tipo nuevo en llegar a toda su probabilidad, desde la primera en que sale. */
const SPAWN_RAMP = 3
/** Los jefes, por turnos: el de la noche 3, el de la 6, y vuelta a empezar. */
const BOSSES: readonly EnemyType[] = ['giant', 'thrower']
/** Altura del centro del cuerpo de un tipo de enemigo con su apariencia: a donde apunta aimAtEnemy. */
export const enemyAimHeight = (type: EnemyType, look: MobLook = 0) => 0.8 * enemyScale(type, look)
/** Distancia entre centros a la que un enemigo de este tipo toca a un jugador. */
const contactOf = (type: EnemyType) => PLAYER_RADIUS + ENEMY_DEFS[type].radius
/**
 * Metros de más sobre su alcance a los que todavía le da al acabar el golpe. Mientras golpea sigue persiguiendo, así
 * que quien solo anda se lo come: se esquiva corriendo o apartándose de lado.
 */
const STRIKE_SLACK = 0.8
/**
 * Cono frontal de un golpe cuerpo a cuerpo: 120° (60° a cada lado), como el barrido de la espada del jugador. El golpe
 * se lanza hacia donde apuntaba el mob al empezar la animación, así que apartarse de lado durante el aviso lo esquiva.
 */
const MELEE_CONE = Math.cos(Math.PI / 3)
/** Segundos que un mob común se queda quieto tras dar (o fallar) un golpe, antes de volver a moverse o atacar. */
const MELEE_RECOVER = 0.35

/**
 * `crouch` y `rush`: la embestida. `dazed`: aturdido tras ella. `aim`: preparando un lanzamiento. `throw`: acabando el
 * de un mob común, quieto pero sin recibir el doble.
 */
export type ChargeState = 'idle' | 'crouch' | 'rush' | 'dazed' | 'aim' | 'throw'

/** Por dónde va una embestida o un lanzamiento. */
export interface EnemyCharge {
  state: ChargeState
  /** Segundos que le quedan al estado actual. */
  time: number
  /** Segundos hasta poder embestir o lanzar de nuevo. */
  cooldown: number
  /** Dirección de la carga, fijada al salir: se esquiva apartándose. */
  dx: number
  dz: number
}

/** Por dónde van los ataques especiales de un jefe (SpecialDef). */
export interface EnemySpecial {
  /** El que está haciendo (null: ninguno). */
  id: SpecialId | null
  /** Segundos que le quedan al aviso o, con `recover`, a lo agotado. */
  time: number
  recover: boolean
  /** Segundos hasta poder empezar otro, cualquiera. */
  gap: number
  /** Segundos hasta poder repetir cada uno. */
  cooldowns: Partial<Record<SpecialId, number>>
  /** Con `repeat`: cuántas veces más ataca y en cuántos segundos la próxima. */
  shots?: number
  shotTime?: number
}

export const NO_SPECIAL: EnemySpecial = { id: null, time: 0, recover: false, gap: 0, cooldowns: {} }

/** Enfurecido (`EnemyDef.fury`): vivo y con la vida que dice su furia o menos. */
export function furious(e: Pick<EnemyData, 'type' | 'hp' | 'maxHp'>) {
  const fury = ENEMY_DEFS[e.type].fury
  return !!fury && e.hp > 0 && e.hp <= e.maxHp * fury.below
}

/** Hace un ataque especial al acabar su aviso, contra `target` (la simulación tiene los proyectiles y los peligros). */
export type OnSpecial = (e: EnemyData, id: SpecialId, target: EnemyPrey) => void

/** Un enemigo en la simulación. Su modelo y sus animaciones (bote, golpe, embestida, muerte) son de EnemyView. */
export interface EnemyData {
  /** Lo distingue de un prop en `Target`; qué enemigo es lo dice `type`. */
  kind: 'enemy'
  type: EnemyType
  id: number
  pos: { x: number; z: number }
  /** Posición al empezar el paso, para interpolar al dibujar. */
  prev: { x: number; z: number }
  /** Donde salió: el sitio que guarda un guardián. */
  home: { x: number; z: number }
  /** Hacia donde mira (rotación Y del modelo: +Z local hacia el jugador). */
  yaw: number
  hp: number
  maxHp: number
  /** Por cuánto se multiplica su botín: según los jugadores, no según lo que hayan subido los mobs. */
  lootScale: number
  /** Las monedas suben con la vida de los mobs comunes: cuanto más cuesta matarlo, más da. */
  coinScale: number
  /** Lo que queda de su coraza. */
  shell: number
  alive: boolean
  attackCooldown: number
  /** Tras un golpe retrocede con `knock` y no persigue ni ataca durante este tiempo. */
  stagger: number
  knock: { x: number; z: number }
  /** Segundos hasta que otro golpe pueda volver a aturdirlo (`stagger` + `staggerGap` de su tipo). */
  staggerGuard: number
  charge: EnemyCharge
  special: EnemySpecial
  /** A quién persigue (null: a nadie todavía). */
  target: PlayerId | null
  /** Segundos hasta volver a elegir a quién persigue. */
  retarget: number
  /** Rumbo al que vaga mientras no persigue a nadie (radianes); gira despacio, distinto en cada enemigo. */
  wander: number
  /** Segundos hasta que pega el golpe que ha empezado (`EnemyDef.strike`); 0: no está golpeando. */
  strike: number
  /** Segundos que se queda quieto tras dar (o fallar) un golpe cuerpo a cuerpo. */
  pause: number
  /** Su apariencia, la de cuando salió (MobLook). */
  look: MobLook
}

/** Lanza `kind` desde `from` a `speed` m/s hacia donde está el jugador `target`. */
export type Throw = (kind: ProjectileKind, from: { x: number; y: number; z: number }, target: PlayerId, damage: number, speed: number) => void

/** Lo que los enemigos ven de un jugador que está en el mundo. Los muertos y quien acaba de reaparecer no son objetivo, pero cuentan para N. */
export interface EnemyPrey {
  id: PlayerId
  pos: { x: number; z: number }
  alive: boolean
  /** Si no es un jugador, lo que ocupa. */
  radius?: number
}

/** El "jugador" al que le llega el daño cuando pegan al avión. */
export const PLANE_TARGET: PlayerId = -1

/** Daño que recibe un jugador en un paso. */
export interface EnemyDamage {
  playerId: PlayerId
  damage: number
  /** De dónde viene el golpe: el escudo solo para lo que llega de frente. */
  from: { x: number; z: number }
}

/** Los enemigos como datos, para guardar y restaurar la partida. */
export interface EnemiesState {
  list: EnemyData[]
  spawnTimer: number
  nextId: number
  spawnTurn: number
  /** Última noche en que le tocó salir a un jefe: no sale otro aunque se recargue la partida. */
  bossDay: number
  /** Los que ya se han anunciado y aún no han salido. */
  pending?: PendingSpawn[]
}

/** Un mob común anunciado con humo que saldrá en (x, z) cuando `left` llegue a 0. */
export interface PendingSpawn {
  x: number
  z: number
  type: EnemyType
  left: number
}

const copyEnemy = (e: EnemyData): EnemyData => ({
  ...e,
  pos: { ...e.pos },
  prev: { ...e.prev },
  home: { ...e.home },
  knock: { ...e.knock },
  charge: { ...e.charge },
  special: { ...(e.special ?? NO_SPECIAL), cooldowns: { ...(e.special?.cooldowns ?? {}) } },
  // Las partidas guardadas antes de que existieran no los llevan.
  wander: e.wander ?? 0,
  strike: e.strike ?? 0,
  pause: e.pause ?? 0,
  look: e.look ?? 0,
})

export const NO_CHARGE: EnemyCharge = { state: 'idle', time: 0, cooldown: 0, dx: 0, dz: 0 }

/** Número máximo de enemigos a la vez en la noche del día `day`. */
export const enemyCap = (day: number) => Math.min(ENEMY_MAX, ENEMY_BASE_COUNT + (day - 1) * ENEMY_PER_NIGHT)

/** Máximo a la vez con `players` jugadores en el mundo: ENEMY_PER_PLAYER más por cada uno desde el segundo. */
export const enemyCapFor = (day: number, players: number) =>
  Math.min(ENEMY_HARD_MAX, enemyCap(day) + ENEMY_PER_PLAYER * Math.max(0, players - 1))

/** Segundos entre apariciones: con más jugadores salen antes. */
export const spawnIntervalFor = (players: number) => ENEMY_SPAWN_INTERVAL / Math.sqrt(Math.max(1, players))

/** El jefe de la noche `day`, si le toca alguno. */
export function bossOfNight(day: number): EnemyType | null {
  if (day % BOSS_EVERY !== 0) return null
  return BOSSES[(day / BOSS_EVERY - 1) % BOSSES.length]
}

/** Por cuánto se multiplica la vida de un jefe o un guardián: por jugador, para que un grupo no lo mate antes que uno solo. */
export const bossScale = (players: number) => Math.max(1, players)

/** Por cuánto se multiplica la vida de un enemigo con `players` jugadores. */
const hpScale = (def: EnemyDef, players: number) => (def.boss || def.guard || def.light ? bossScale(players) : 1)

/** Y su botín: el guardián suelta por jugador; un jefe, algo menos. */
const lootScaleOf = (def: EnemyDef, players: number) => (def.guard ? bossScale(players) : def.boss ? 1 + BOSS_PER_PLAYER * (bossScale(players) - 1) : 1)

/** Los que suben con la amenaza: ni los jefes ni los guardianes. */
export const isCommon = (type: EnemyType) => !ENEMY_DEFS[type].boss && !ENEMY_DEFS[type].guard && !ENEMY_DEFS[type].light

/** Probabilidad de que una aparición de la noche `day` en `biome` sea de tipo `type` en vez de un trasgo. */
export function spawnChance(type: EnemyType, day: number, biome: Biome): number {
  const { spawn } = ENEMY_DEFS[type]
  if (!spawn || day < spawn.fromNight) return 0
  return spawn.biomes[biome] * Math.min(1, (day - spawn.fromNight + 1) / SPAWN_RAMP)
}

/** El tipo que aparece con la tirada `roll` (de 0 a 1): lo que sobra de las probabilidades son trasgos. */
export function spawnType(roll: number, day: number, biome: Biome): EnemyType {
  let left = 1
  for (const type of ENEMY_TYPES) {
    const chance = spawnChance(type, day, biome)
    roll -= chance
    left -= chance
    if (roll < 0) return type
  }
  // Lo que sobra son trasgos, y de ellos una parte, lanceros: con lo que queda de la misma tirada.
  return roll < left * SPEAR_GOBLIN_SHARE ? 'spearGoblin' : 'goblin'
}

/**
 * En el agua (donde ya no se hace pie: el fondo por debajo de WADE_DEPTH) nadan: al 30 % de su velocidad y, como
 * mucho, a ENEMY_SWIM_MAX, por debajo de lo que nada el jugador (3 m/s), para que siempre pueda escapar. El agua da
 * margen para huir sin ser refugio: siguen persiguiendo y alcanzan a quien se entretenga.
 */
export const ENEMY_SWIM_FACTOR = 0.3
export const ENEMY_SWIM_MAX = 2.5
const swimming = (island: Island, x: number, z: number) => island.heightAt(x, z) < WATER_LEVEL - WADE_DEPTH

/** Enemigos: aparecen de noche y siguen hasta que los matan. Aparición, persecución, ataque y golpes recibidos. */
export class Enemies {
  /** Enemigos vivos: al morir salen de la lista. */
  readonly list: EnemyData[] = []
  private spawnTimer = 0
  private nextId = 0
  /** A qué jugador vivo le toca la siguiente aparición (por turnos). */
  private spawnTurn = 0
  private bossDay = 0
  /** Lo que han subido los mobs comunes (ver Threat). */
  scaling: MobScaling = { ...NO_SCALING }
  /** Lo que atrae a todos los mobs comunes, en vez de los jugadores: el avión con el motor en marcha. */
  decoy: EnemyPrey | null = null
  /** Con el faro encendido no se anuncian mobs comunes nuevos (los ya anunciados salen igual). */
  calm = false
  /**
   * Arena de desarrollo: no aparecen mobs nuevos, los que hay no se mueven ni atacan solos. Los ataques forzados
   * (`forceAttack`, `forceSpecial`) sí se ejecutan y se ven enteros. En la partida normal siempre es false.
   */
  quiet = false
  /** La apariencia con la que salen los mobs comunes: la pone la simulación según la amenaza. */
  look: MobLook = 0
  /** Anunciados que aún no han salido: cuentan para el tope. */
  private pending: PendingSpawn[] = []

  /**
   * `grids`: obstáculos que rodean (props, estructuras…). `throwRock`: lo que vuela va por los proyectiles de la partida.
   * `island`: el suelo, que dice dónde se puede andar y aparecer.
   */
  constructor(
    private grids: SpatialGrid<Collider>[],
    private rng: () => number = Math.random,
    private emit: Emit = NO_EMIT,
    private throwAt: Throw = () => {},
    private island: Island = DEFAULT_ISLAND,
    private onSpecial: OnSpecial = () => {},
  ) {}

  /**
   * Paso fijo: aparece, persigue y ataca. `players` son los jugadores que están en el mundo (ordenados por id);
   * persiguen al vivo más cercano. Devuelve el daño que recibe cada jugador en este paso (solo los que reciben).
   */
  step(dt: number, players: readonly EnemyPrey[], phase: number, day: number, capPlayers = players.length, cap = Infinity): EnemyDamage[] {
    const prey = players.filter((p) => p.alive)
    if (!this.quiet) {
      this.stepPending(dt)
      if (isNight(phase)) {
        this.spawnTimer -= dt
        if (this.spawnTimer <= 1e-9) {
          const count = this.list.filter((e) => isCommon(e.type)).length + this.pending.length
          const limit = Math.min(enemyCapFor(day, capPlayers), cap)
          if (prey.length && !this.calm && count < limit) {
            // Por turnos: cada aparición elige a un jugador vivo distinto.
            const around = prey[this.spawnTurn++ % prey.length]
            this.queueSpawn(around, prey, (x, z) => spawnType(this.rng(), day, this.island.biomeAt(x, z)), limit - count)
          }
          this.spawnTimer = spawnIntervalFor(capPlayers) * this.scaling.spawnInterval
        }
        this.trySpawnBoss(prey, players.length, phase, day)
      } else {
        // De día no sale ninguno; los que quedan siguen, y cuentan para el tope de la noche siguiente.
        this.spawnTimer = 0
      }
    }

    const damage: EnemyDamage[] = []
    for (const e of this.list) {
      e.prev.x = e.pos.x
      e.prev.z = e.pos.z
      const target = this.decoy && isCommon(e.type) ? this.decoy : this.chooseTarget(e, prey, dt)
      if (!this.chase(e, target, dt) || !target) continue
      const def = ENEMY_DEFS[e.type]
      // Si alcanza al final de una embestida, el golpe de la embestida (más fuerte, si tiene).
      const base = e.charge.state === 'dazed' && def.charge?.damage ? def.charge.damage : def.damage
      const dealt = isCommon(e.type) ? Math.round(base * this.scaling.damage) : base
      damage.push({ playerId: target.id, damage: dealt, from: { x: e.pos.x, z: e.pos.z } })
    }
    this.separate(prey)
    return damage
  }

  /**
   * El jugador vivo más cercano, reevaluado cada ENEMY_RETARGET segundos: solo cambia si otro está
   * ENEMY_RETARGET_MARGIN metros más cerca, para que no dude entre dos. Si el suyo ya no está, elige al momento.
   *
   * Los mobs comunes solo persiguen dentro de su rango: ven a quien tienen a ENEMY_AGGRO metros y no lo sueltan
   * hasta ENEMY_AGGRO_DROP. Más lejos se quedan sin objetivo y vagan por la zona (`wander`). Los jefes persiguen
   * hasta la otra punta de la isla, y los guardianes ya tienen su propio `aggro` y `leash`.
   */
  private chooseTarget(e: EnemyData, prey: readonly EnemyPrey[], dt: number): EnemyPrey | null {
    const { guard } = ENEMY_DEFS[e.type]
    if (guard) return this.guardTarget(e, guard, prey)
    const common = isCommon(e.type)
    const distance = (p: EnemyPrey) => Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z)
    let current = e.target === null ? undefined : prey.find((p) => p.id === e.target)
    if (common && current && distance(current) > ENEMY_AGGRO_DROP) current = undefined
    e.retarget -= dt
    if (current && e.retarget > 1e-9) return current
    e.retarget = ENEMY_RETARGET
    const reach = common ? ENEMY_AGGRO : Infinity
    let nearest: EnemyPrey | undefined
    for (const p of prey) if (distance(p) <= reach && (!nearest || distance(p) < distance(nearest))) nearest = p
    if (nearest && (!current || distance(nearest) < distance(current) - ENEMY_RETARGET_MARGIN)) current = nearest
    e.target = current?.id ?? null
    return current ?? null
  }

  /**
   * A quién persigue un guardián: al suyo mientras no se aleje de su sitio; si no, al vivo más cercano de los que tenga
   * a `aggro` metros sin salir de ese sitio. null: a nadie, y vuelve a él.
   */
  private guardTarget(e: EnemyData, { aggro, leash }: GuardDef, prey: readonly EnemyPrey[]): EnemyPrey | null {
    const inside = (p: EnemyPrey) => Math.hypot(p.pos.x - e.home.x, p.pos.z - e.home.z) < leash
    const current = prey.find((p) => p.id === e.target)
    if (current && inside(current)) return current
    let nearest: EnemyPrey | null = null
    let best = aggro
    for (const p of prey) {
      const distance = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z)
      if (distance > best || !inside(p)) continue
      best = distance
      nearest = p
    }
    e.target = nearest?.id ?? null
    return nearest
  }

  /** Mueve un enemigo hacia `prey` (o lo deja quieto si no hay nadie) y devuelve si ataca en este paso. */
  private chase(e: EnemyData, prey: EnemyPrey | null, dt: number): boolean {
    const def = ENEMY_DEFS[e.type]
    e.staggerGuard = Math.max(0, e.staggerGuard - dt)
    if (e.stagger > 0) {
      const k = e.stagger / def.stagger
      this.move(e, e.knock.x * k * dt, e.knock.z * k * dt)
      e.stagger = Math.max(0, e.stagger - dt)
      e.attackCooldown = Math.max(0, e.attackCooldown - dt)
      return false
    }
    // Tras dar (o fallar) un golpe se queda un momento quieto: el hueco para contestar.
    if (e.pause > 0) {
      e.pause = Math.max(0, e.pause - dt)
      e.attackCooldown = Math.max(0, e.attackCooldown - dt)
      return false
    }
    if (!prey) {
      e.strike = 0
      e.attackCooldown = Math.max(e.attackCooldown - dt, def.windup)
      if (this.quiet) return false
      if (def.guard) this.goHome(e, def.speed * dt)
      else if (isCommon(e.type)) this.wander(e, def.speed, dt)
      return false
    }
    const player = prey.pos
    const dx = player.x - e.pos.x
    const dz = player.z - e.pos.z
    const dist = Math.hypot(dx, dz)
    // Mientras golpea (o se recupera) no gira: el golpe va hacia donde apuntaba al empezar la animación.
    if (dist > 1e-6 && e.strike <= 0) e.yaw = Math.atan2(dx, dz)
    // En la arena el enemigo es un blanco quieto: mira al jugador y solo termina lo que se le fuerza a mano.
    if (this.quiet) {
      if (def.specials) {
        const forced = this.specials(e, def, def.specials, prey, dist, dt)
        return forced === true
      }
      if (def.ranged) {
        this.ranged(e, def.ranged, prey, dist, dt)
        return false
      }
      return this.melee(e, def, prey, dx, dz, dist, dt)
    }
    if (def.specials) {
      const special = this.specials(e, def, def.specials, prey, dist, dt)
      if (special !== null) return special
    }
    // Los jefes y los guardianes no tienen ataque normal: solo sus ataques especiales. Mientras no les toca ninguno,
    // se acercan o guardan las distancias.
    if (!isCommon(e.type)) {
      this.approach(e, def, prey, dx, dz, dist, dt)
      return false
    }
    if (def.ranged) {
      this.ranged(e, def.ranged, prey, dist, dt)
      return false
    }
    return this.melee(e, def, prey, dx, dz, dist, dt)
  }

  /** Hacia el jugador hasta dejar su hueco, o guardando las distancias (`keep`). */
  private approach(e: EnemyData, def: EnemyDef, prey: EnemyPrey, dx: number, dz: number, dist: number, dt: number) {
    if (def.keep) return this.keepDistance(e, def.keep, prey, dist, dt)
    const contact = contactOf(e.type) + (prey.radius ?? 0)
    if (dist <= contact + def.gap) return
    const speed = isCommon(e.type) ? Math.min(def.speed * this.scaling.speed, MOB_MAX_SPEED) : def.speed
    const step = Math.min(speed * dt, dist - contact - def.gap)
    this.move(e, (dx / dist) * step, (dz / dist) * step)
  }

  /**
   * Cuerpo a cuerpo: al llegar espera `windup` y, cada `attackInterval`, empieza un golpe (`enemySwing`) que pega
   * `strike` segundos después si el jugador sigue dentro del cono frontal y del alcance. Se queda plantado mientras
   * golpea: el golpe va hacia donde apuntaba, así que apartarse de lado lo esquiva. Devuelve si pega en este paso.
   */
  private melee(e: EnemyData, def: EnemyDef, prey: EnemyPrey, dx: number, dz: number, dist: number, dt: number): boolean {
    const contact = contactOf(e.type) + (prey.radius ?? 0)
    if (e.strike > 0) {
      // El intervalo cuenta desde que empezó el golpe; no persigue mientras lo suelta.
      e.attackCooldown -= dt
      e.strike -= dt
      if (e.strike > 1e-9) return false
      e.strike = 0
      e.pause = MELEE_RECOVER
      if (!this.inMeleeCone(e, prey, contact, def)) return false
      this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
      return true
    }
    if (this.quiet) return false
    this.approach(e, def, prey, dx, dz, dist, dt)
    if (dist > contact + def.reach) {
      // Al llegar de lejos espera `windup`; el empujón de un golpe no cuenta como irse.
      e.attackCooldown = Math.max(e.attackCooldown - dt, e.staggerGuard > 0 ? 0 : def.windup)
      return false
    }
    e.attackCooldown -= dt
    if (e.attackCooldown > 1e-9) return false
    e.attackCooldown = isCommon(e.type) ? def.attackInterval * this.scaling.attackInterval : def.attackInterval
    if (def.strike) {
      e.strike = def.strike
      this.emit({ type: 'enemySwing', id: e.id, target: prey.id })
      return false
    }
    e.pause = MELEE_RECOVER
    if (!this.inMeleeCone(e, prey, contact, def)) return false
    this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
    return true
  }

  /** Si `prey` sigue en el alcance y dentro del cono frontal del mob, usando el yaw que tenía al empezar el golpe. */
  private inMeleeCone(e: EnemyData, prey: EnemyPrey, contact: number, def: EnemyDef): boolean {
    const dx = prey.pos.x - e.pos.x
    const dz = prey.pos.z - e.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist > contact + def.reach + STRIKE_SLACK) return false
    if (dist < 1e-6) return true
    // forward = (sin(yaw), cos(yaw))
    return (dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw)) / dist >= MELEE_CONE
  }

  /**
   * Los ataques especiales. null: no está haciendo ninguno y queda libre para lo demás; si no, si pega en este paso
   * (solo la embestida pega ella misma: los otros lo hacen con `onSpecial`). Empieza uno solo, el primero que esté
   * listo y a su distancia.
   */
  private specials(e: EnemyData, enemy: EnemyDef, list: readonly SpecialDef[], prey: EnemyPrey, dist: number, dt: number): boolean | null {
    const s = (e.special ??= { ...NO_SPECIAL, cooldowns: {} })
    s.gap = Math.max(0, s.gap - dt)
    for (const key of Object.keys(s.cooldowns) as SpecialId[]) s.cooldowns[key] = Math.max(0, (s.cooldowns[key] ?? 0) - dt)
    if (s.id === 'charge' && enemy.charge) {
      const def = list.find((d) => d.id === 'charge')!
      const hit = this.charge(e, enemy.charge, def, prey, dist, dt)
      s.recover = e.charge.state === 'dazed'
      if (e.charge.state !== 'idle') return hit
      s.id = null
      s.recover = false
      s.gap = SPECIAL_GAP
      return hit || null
    }
    if (s.id) {
      const def = list.find((d) => d.id === s.id)!
      s.time -= dt
      // Los demás ataques de una tanda (las flechas del gigante), mientras ya está agotado.
      if (s.recover && (s.shots ?? 0) > 0) {
        s.shotTime = (s.shotTime ?? 0) - dt
        if (s.shotTime <= 1e-9) {
          s.shots = (s.shots ?? 0) - 1
          s.shotTime = def.repeat!.every
          this.onSpecial(e, s.id, prey)
          this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
        }
      }
      if (s.time > 1e-9) return false
      if (!s.recover) {
        this.onSpecial(e, s.id, prey)
        this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
        s.recover = true
        s.time = def.recover
        s.shots = def.repeat ? def.repeat.count - 1 : 0
        s.shotTime = def.repeat?.every ?? 0
        this.emit({ type: 'enemyCharge', id: e.id, state: 'dazed' })
        return false
      }
      s.id = null
      s.recover = false
      s.shots = 0
      s.gap = SPECIAL_GAP
      this.emit({ type: 'enemyCharge', id: e.id, state: 'idle' })
      return null
    }
    if (s.gap > 1e-9 || e.charge.state !== 'idle') return null
    // En la arena no empieza ninguno solo; los de `forceSpecial` ya están en marcha más arriba.
    if (this.quiet) return null
    const ready = list.find((d) => (s.cooldowns[d.id] ?? 0) <= 1e-9 && dist >= d.min && dist <= d.max && (d.id !== 'charge' || enemy.charge))
    if (!ready) return null
    this.startSpecial(e, enemy, ready)
    return false
  }

  /** Empieza el ataque especial `ready`: el aviso, su espera y lo que ve la vista. */
  private startSpecial(e: EnemyData, enemy: EnemyDef, ready: SpecialDef) {
    const s = (e.special ??= { ...NO_SPECIAL, cooldowns: {} })
    s.id = ready.id
    s.time = ready.windup
    s.cooldowns[ready.id] = ready.cooldown * (enemy.shell && e.shell <= 0 ? SHELL_BROKEN_PACE : 1) * (furious(e) ? enemy.fury!.pace : 1)
    if (ready.id === 'charge') {
      e.charge.state = 'crouch'
      e.charge.time = ready.windup
    }
    this.emit({ type: 'enemyCharge', id: e.id, state: ready.look })
    this.emit({ type: 'enemySpecial', id: e.id, attack: ready.id })
  }

  /**
   * Para depurar y para la ventana de muestra: el enemigo `id` empieza ya su ataque especial `attack`, sin mirar la
   * espera ni la distancia (lo acaba en los pasos siguientes, si tiene a quién). Devuelve si ha podido: vivo, con ese
   * ataque y sin estar haciendo otro.
   */
  forceSpecial(id: number, attack: SpecialId): boolean {
    const e = this.list.find((en) => en.id === id && en.alive)
    if (!e) return false
    const enemy = ENEMY_DEFS[e.type]
    const ready = enemy.specials?.find((d) => d.id === attack)
    if (!ready || e.special?.id || e.charge.state !== 'idle') return false
    this.startSpecial(e, enemy, ready)
    return true
  }

  /**
   * Para la arena y las pruebas: un mob común empieza ya su ataque normal (el golpe cuerpo a cuerpo o el
   * lanzamiento de la lanza), sin esperar al intervalo. Los jefes usan `forceSpecial`. Devuelve si ha podido.
   */
  forceAttack(id: number): boolean {
    const e = this.list.find((en) => en.id === id && en.alive)
    if (!e) return false
    const def = ENEMY_DEFS[e.type]
    if (def.specials) return false
    const target = e.target ?? 0
    if (def.ranged) {
      if (e.charge.state !== 'idle') return false
      e.charge.state = 'aim'
      e.charge.time = def.windup
      e.charge.cooldown = def.attackInterval
      this.emit({ type: 'enemyCharge', id: e.id, state: 'aim' })
      return true
    }
    if (e.strike > 0) return false
    e.pause = 0
    if (def.strike) {
      e.strike = def.strike
      this.emit({ type: 'enemySwing', id: e.id, target })
      return true
    }
    this.emit({ type: 'enemyAttack', id: e.id, target })
    return true
  }

  /** Sin nadie a quien perseguir, un guardián vuelve a su sitio. La vida que le hayan quitado no la recupera. */
  private goHome(e: EnemyData, step: number) {
    const dx = e.home.x - e.pos.x
    const dz = e.home.z - e.pos.z
    const dist = Math.hypot(dx, dz)
    if (dist < 1e-6) return
    e.yaw = Math.atan2(dx, dz)
    const k = Math.min(step, dist) / dist
    this.move(e, dx * k, dz * k)
  }

  /**
   * Sin objetivo, un mob común vaga por la zona en vez de quedarse quieto: así sigue buscando a quien se le ha
   * escapado y vuelve a verle en cuanto se acerca. El rumbo gira despacio y el sentido depende del id, para que no
   * vayan todos en paralelo ni describan el mismo círculo.
   */
  private wander(e: EnemyData, speed: number, dt: number) {
    // De -1 a 1 sin pasar por 0: quien no girara se iría en línea recta hasta salir de la isla.
    const spin = ((e.id % 6) + 0.5) / 3 - 1
    e.wander += spin * ENEMY_WANDER_SPIN * dt
    e.yaw = e.wander
    const step = Math.min(ENEMY_WANDER_SPEED, speed * 0.35) * dt
    this.move(e, Math.sin(e.wander) * step, Math.cos(e.wander) * step)
  }

  /**
   * La embestida (el ataque especial `charge`), ya agachado: si alcanza al jugador en este paso. Agachado sigue
   * mirando al jugador, pero la dirección se fija al salir: apartándose se esquiva. Se para al chocar con algo o al
   * alcanzarle, y entonces queda aturdido `special.recover` segundos: es el momento de golpearlo.
   */
  private charge(e: EnemyData, def: ChargeDef, special: SpecialDef, prey: EnemyPrey, dist: number, dt: number): boolean {
    const c = e.charge
    c.time -= dt
    if (c.state === 'dazed') {
      if (c.time > 1e-9) return false
      c.state = 'idle'
      this.emit({ type: 'enemyCharge', id: e.id, state: 'idle' })
      return false
    }
    if (c.state === 'crouch') {
      if (c.time > 1e-9) return false
      c.state = 'rush'
      c.time = def.time
      c.dx = (prey.pos.x - e.pos.x) / (dist || 1)
      c.dz = (prey.pos.z - e.pos.z) / (dist || 1)
      this.emit({ type: 'enemyCharge', id: e.id, state: 'rush' })
      return false
    }
    e.yaw = Math.atan2(c.dx, c.dz)
    const { x, z } = e.pos
    const step = def.speed * dt
    this.move(e, c.dx * step, c.dz * step)
    const blocked = Math.hypot(e.pos.x - x, e.pos.z - z) < step * 0.5
    const hit = Math.hypot(prey.pos.x - e.pos.x, prey.pos.z - e.pos.z) <= contactOf(e.type) + ENEMY_DEFS[e.type].reach
    if (!hit && !blocked && c.time > 1e-9) return false
    c.state = 'dazed'
    c.time = special.recover
    this.emit({ type: 'enemyCharge', id: e.id, state: 'dazed' })
    if (hit) this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
    return hit
  }

  /**
   * A distancia: mantiene las distancias y cada `attackInterval` (más algo, según el enemigo) se para, apunta
   * `windup` segundos y lanza hacia donde está el jugador al soltarlo; luego queda `recover` segundos quieto, acabando
   * el lanzamiento. Su daño lo hace lo lanzado al llegar, no este paso.
   */
  private ranged(e: EnemyData, def: RangedDef, prey: EnemyPrey, dist: number, dt: number) {
    const c = e.charge
    const { attackInterval, damage, windup } = ENEMY_DEFS[e.type]
    c.cooldown = Math.max(0, c.cooldown - dt)
    if (c.state === 'aim') {
      c.time -= dt
      if (c.time > 1e-9) return
      c.state = 'throw'
      c.time = def.recover
      this.emit({ type: 'enemyCharge', id: e.id, state: 'throw' })
      this.emit({ type: 'enemyAttack', id: e.id, target: prey.id })
      const dealt = Math.round(damage * this.scaling.damage)
      this.throwAt(def.projectile, { x: e.pos.x, y: enemyFloor(this.island, e.pos.x, e.pos.z) + def.height, z: e.pos.z }, prey.id, dealt, def.speed)
      return
    }
    if (c.state === 'throw') {
      c.time -= dt
      if (c.time > 1e-9) return
      c.state = 'idle'
      this.emit({ type: 'enemyCharge', id: e.id, state: 'idle' })
      return
    }
    if (this.quiet) return
    if (c.cooldown <= 1e-9 && dist <= def.range) {
      c.state = 'aim'
      c.time = windup
      // Cada uno a su ritmo: de `attackInterval` a `attackInterval + jitter`, fijo por enemigo y sin tirar dados.
      c.cooldown = (attackInterval + def.jitter * ((e.id * 0.618034) % 1)) * this.scaling.attackInterval
      this.emit({ type: 'enemyCharge', id: e.id, state: 'aim' })
      return
    }
    const { keep } = ENEMY_DEFS[e.type]
    if (keep) this.keepDistance(e, keep, prey, dist, dt)
  }

  /**
   * Se acerca hasta `max` metros y ahí se queda, sin dejar de mirar al jugador. Si se acerca, no retrocede: los mobs a
   * distancia solo se mueven para volver a su alcance cuando el jugador se aleja.
   */
  private keepDistance(e: EnemyData, def: KeepDef, prey: EnemyPrey, dist: number, dt: number) {
    if (dist <= def.max || dist <= 1e-6) return
    const { speed } = ENEMY_DEFS[e.type]
    const step = Math.min(speed * dt, dist - def.max)
    this.move(e, ((prey.pos.x - e.pos.x) / dist) * step, ((prey.pos.z - e.pos.z) / dist) * step)
  }

  /** Se mueve (mx, mz) en este paso; en el agua, más despacio (ENEMY_SWIM_FACTOR, hasta ENEMY_SWIM_MAX). */
  private move(e: EnemyData, mx: number, mz: number) {
    const { x, z } = e.pos
    if (swimming(this.island, x, z)) {
      const step = Math.hypot(mx, mz)
      const k = step > 1e-9 ? Math.min(ENEMY_SWIM_FACTOR, (ENEMY_SWIM_MAX * STEP) / step) : 1
      mx *= k
      mz *= k
    }
    e.pos.x += mx
    e.pos.z += mz
    const r = Math.hypot(e.pos.x, e.pos.z)
    const bound = this.island.size * WORLD_BOUND_FACTOR
    if (r > bound) {
      e.pos.x *= bound / r
      e.pos.z *= bound / r
    }
    this.settle(e, x, z)
  }

  /** Lo saca de los props. */
  private settle(e: EnemyData, _x: number, _z: number) {
    for (const grid of this.grids) resolveCircle(e.pos, ENEMY_DEFS[e.type].radius, grid)
  }

  /** Ni se amontonan entre ellos ni se meten dentro de ningún jugador vivo. */
  private separate(prey: readonly EnemyPrey[]) {
    const push = (pos: { x: number; z: number }, ox: number, oz: number, min: number, share: number) => {
      const dx = pos.x - ox
      const dz = pos.z - oz
      const d = Math.hypot(dx, dz)
      if (d >= min) return
      const k = d < 1e-6 ? 0 : ((min - d) * share) / d
      pos.x += d < 1e-6 ? (min - d) * share : dx * k
      pos.z += dz * k
    }
    for (let i = 0; i < this.list.length; i++) {
      for (let j = i + 1; j < this.list.length; j++) {
        const a = this.list[i].pos
        const b = this.list[j].pos
        const ax = a.x
        const az = a.z
        const min = ENEMY_DEFS[this.list[i].type].radius + ENEMY_DEFS[this.list[j].type].radius
        push(a, b.x, b.z, min, 0.5)
        push(b, ax, az, min, 0.5)
      }
    }
    for (const e of this.list) {
      for (const { pos } of prey) push(e.pos, pos.x, pos.z, contactOf(e.type), 1)
      this.settle(e, e.prev.x, e.prev.z)
    }
  }

  /** Una vez en cada noche de jefe, y solo si no queda vivo el anterior. */
  private trySpawnBoss(prey: readonly EnemyPrey[], players: number, phase: number, day: number) {
    const type = bossOfNight(day)
    if (!type || day <= this.bossDay || !prey.length || phase < DAY_FRACTION + BOSS_DELAY / DAY_LENGTH) return
    if (this.list.some((e) => ENEMY_DEFS[e.type].boss)) {
      this.bossDay = day
      return
    }
    const around = prey[this.spawnTurn++ % prey.length]
    if (this.trySpawn(around, prey, BOSS_SPAWN_MIN, BOSS_SPAWN_MAX, () => type, players)) this.bossDay = day
  }

  /**
   * Un mob común: se anuncia (`enemyIncoming`) y sale SPAWN_WARN segundos después donde se anunció. Un perro trae a su
   * manada (DOG_PACK), cada uno con su humo, sin pasar de `room` (lo que queda hasta el tope).
   */
  private queueSpawn(around: EnemyPrey, prey: readonly EnemyPrey[], pick: (x: number, z: number) => EnemyType, room = 1) {
    const spot = this.findSpot(around, prey, ENEMY_SPAWN_MIN, ENEMY_SPAWN_MAX, pick)
    if (!spot) return null
    const spots = [spot]
    if (spot.type === 'dog') {
      const size = Math.min(room, DOG_PACK.min + Math.floor(this.rng() * (DOG_PACK.max - DOG_PACK.min + 1)))
      for (let i = 1; i < size; i++) {
        const angle = this.rng() * Math.PI * 2
        const x = spot.x + Math.cos(angle) * 2
        const z = spot.z + Math.sin(angle) * 2
        if (this.island.heightAt(x, z) < WATER_LEVEL + 0.2 || this.grids.some((grid) => resolveCircle({ x, z }, ENEMY_DEFS.dog.radius, grid))) continue
        spots.push({ x, z, type: 'dog' })
      }
    }
    for (const s of spots) {
      this.pending.push({ ...s, left: SPAWN_WARN })
      this.emit({ type: 'enemyIncoming', enemy: s.type, x: s.x, z: s.z })
    }
    return spots
  }

  /** Saca los anunciados cuyo aviso ha terminado, también de día. */
  private stepPending(dt: number) {
    if (!this.pending.length) return
    for (const p of this.pending) p.left -= dt
    const ready = this.pending.filter((p) => p.left <= 1e-9)
    if (!ready.length) return
    this.pending = this.pending.filter((p) => p.left > 1e-9)
    for (const p of ready) this.spawnAt(p.x, p.z, p.type)
  }

  /** Alrededor de `around`, entre `min` y `max` metros de él y a `min` como poco de todos los jugadores vivos. */
  private trySpawn(around: EnemyPrey, prey: readonly EnemyPrey[], min: number, max: number, pick: (x: number, z: number) => EnemyType, players = 1) {
    const spot = this.findSpot(around, prey, min, max, pick)
    return spot ? this.spawnAt(spot.x, spot.z, spot.type, players) : null
  }

  /** Un sitio libre en tierra alrededor de `around` (ver `trySpawn`) y el tipo que sale en él, o null. */
  private findSpot(around: EnemyPrey, prey: readonly EnemyPrey[], min: number, max: number, pick: (x: number, z: number) => EnemyType) {
    for (let i = 0; i < SPAWN_ATTEMPTS; i++) {
      const angle = this.rng() * Math.PI * 2
      const r = min + this.rng() * (max - min)
      const x = around.pos.x + Math.cos(angle) * r
      const z = around.pos.z + Math.sin(angle) * r
      if (Math.hypot(x, z) > this.island.size * WORLD_BOUND_FACTOR || this.island.heightAt(x, z) < WATER_LEVEL + 0.2) continue
      if (prey.some((p) => p !== around && Math.hypot(p.pos.x - x, p.pos.z - z) < min)) continue
      const type = pick(x, z)
      const pos = { x, z }
      if (this.grids.some((grid) => resolveCircle(pos, ENEMY_DEFS[type].radius, grid))) continue
      return { x, z, type }
    }
    return null
  }

  /**
   * Crea un enemigo de tipo `type` en (x, z) mirando hacia +Z. Un jefe o un guardián sale con más vida cuantos más
   * `players` haya. `called`: lo llama un jefe (sale sin aviso, y la vista le pone su humo).
   */
  spawnAt(x: number, z: number, type: EnemyType = 'goblin', players = 1, called = false): EnemyData {
    const def = ENEMY_DEFS[type]
    const lootScale = lootScaleOf(def, players)
    const hp = Math.round(def.hp * hpScale(def, players) * (isCommon(type) ? this.scaling.hp : 1))
    const e: EnemyData = {
      kind: 'enemy',
      type,
      id: this.nextId++,
      pos: { x, z },
      prev: { x, z },
      home: { x, z },
      yaw: 0,
      hp,
      maxHp: hp,
      lootScale,
      coinScale: isCommon(type) ? this.scaling.hp : 1,
      shell: (def.shell ?? 0) * bossScale(players),
      alive: true,
      attackCooldown: def.windup,
      stagger: 0,
      knock: { x: 0, z: 0 },
      staggerGuard: 0,
      charge: { ...NO_CHARGE },
      special: { ...NO_SPECIAL, cooldowns: {} },
      target: null,
      retarget: 0,
      wander: 0,
      strike: 0,
      pause: 0,
      look: isCommon(type) ? this.look : 0,
    }
    this.list.push(e)
    this.emit({ type: 'enemySpawn', id: e.id, enemy: type, x, z, ...(called ? { called: true as const } : {}) })
    return e
  }

  /** Golpe de `by` desde `from` (la posición del atacante). `knock`: por cuánto se multiplica su empuje. Devuelve true si lo mata. */
  hit(e: EnemyData, damage: number, from: { x: number; z: number }, by: PlayerId, efficacy: HitEfficacy = 'normal', weapon: WeaponClass = 'hand', knock = 1): boolean {
    if (!e.alive) return false
    if (e.shell > 0) {
      // El pico rompe la coraza; lo demás apenas le hace nada.
      const breaking = weapon === 'pickaxe'
      if (breaking) e.shell = Math.max(0, e.shell - damage)
      damage = breaking ? 0 : damage * SHELL_RESIST
      efficacy = breaking ? 'effective' : 'resisted'
      if (breaking && e.shell <= 0) this.emit({ type: 'shellBroken', id: e.id })
    }
    // Aturdido tras embestir o agotado tras un ataque especial: es el momento de golpearlo.
    const dazed = e.charge.state === 'dazed' || e.special?.recover === true
    if (dazed) efficacy = 'effective'
    const calm = !furious(e)
    e.hp = Math.max(0, e.hp - (dazed ? damage * DAZED_DAMAGE : damage))
    if (e.hp <= 0) {
      this.kill(e)
      this.emit({ type: 'enemyDied', id: e.id, by })
      return true
    }
    if (calm && furious(e)) this.emit({ type: 'enemyFury', id: e.id })
    const def = ENEMY_DEFS[e.type]
    // Lo aguanta: si cada golpe lo aturdiera, golpeando sin parar nunca llegaría a atacar.
    if (def.stagger <= 0 || e.staggerGuard > 1e-9) {
      this.emit({ type: 'enemyHit', id: e.id, hp: e.hp, kx: 0, kz: 0, by, efficacy })
      return false
    }
    const dx = e.pos.x - from.x
    const dz = e.pos.z - from.z
    const d = Math.hypot(dx, dz) || 1
    e.knock.x = (dx / d) * def.knockback * knock
    e.knock.z = (dz / d) * def.knockback * knock
    e.stagger = def.stagger
    e.staggerGuard = def.stagger + def.staggerGap
    // Aturdido mientras apunta, no lanza: lo vuelve a intentar tras su espera.
    if (e.charge.state === 'aim' && def.ranged) {
      e.charge.state = 'idle'
      e.charge.cooldown = def.windup
      this.emit({ type: 'enemyCharge', id: e.id, state: 'idle' })
    }
    // Un golpe que lo aturde le interrumpe el suyo, que vuelve a intentar tras su espera.
    e.attackCooldown = e.strike > 0 ? def.windup : Math.max(e.attackCooldown, def.windup)
    e.strike = 0
    e.pause = 0
    this.emit({ type: 'enemyHit', id: e.id, hp: e.hp, kx: e.knock.x, kz: e.knock.z, by, efficacy })
    return false
  }

  private kill(e: EnemyData) {
    e.alive = false
    this.list.splice(this.list.indexOf(e), 1)
  }

  /** El incienso de calma: los comunes vivos y los anunciados desaparecen, sin botín. Devuelve dónde estaban. */
  calmAll(): { x: number; z: number }[] {
    const spots = this.pending.map(({ x, z }) => ({ x, z }))
    this.pending = []
    for (const e of [...this.list]) {
      if (!isCommon(e.type)) continue
      spots.push({ x: e.pos.x, z: e.pos.z })
      this.kill(e)
    }
    return spots
  }

  /** Reinicio de partida: sin enemigos y con la próxima aparición inmediata al anochecer. */
  reset() {
    for (const e of [...this.list]) this.kill(e)
    this.pending = []
    this.spawnTimer = 0
    this.spawnTurn = 0
    this.bossDay = 0
  }

  save(): EnemiesState {
    return {
      list: this.list.map(copyEnemy),
      spawnTimer: this.spawnTimer,
      nextId: this.nextId,
      spawnTurn: this.spawnTurn,
      bossDay: this.bossDay,
      pending: this.pending.map((p) => ({ ...p })),
    }
  }

  load(state: EnemiesState) {
    this.list.length = 0
    this.list.push(...state.list.map(copyEnemy))
    this.spawnTimer = state.spawnTimer
    this.nextId = state.nextId
    this.spawnTurn = state.spawnTurn
    this.bossDay = state.bossDay
    this.pending = (state.pending ?? []).map((p) => ({ ...p }))
  }
}
