import { aimRay, createPropHitboxes, pickTarget, type AimRay, type PropHitboxes } from './aim'
import { boostFactor, boostedDamage } from './boosts'
import { resetProp, startRegrow, type PropData, type PropWorld } from './props'
import { DEFAULT_ISLAND, type Island } from './world/island'
import { enemyFloor } from './world/terrain'
import { NO_EMIT, type Emit, type PlayerId, type TargetRef } from './events'
import { ENEMY_DEFS, EYE_HEIGHT, PROP_DEFS, REACH, SWEEP_TARGETS, TOOL_SWEEP_TARGETS, type PropFamily, type WeaponClass } from './constants'
import { enemyAimHeight, type Enemies, type EnemyData } from './enemies'
import type { Inventory, ItemId } from './inventory'
import type { Player } from './player'
import type { Pickups } from './pickups'
import { attackDamage, hitEfficacy, propDamage, swingCooldown, swingImpact, weaponClass } from './tiers'

/** Lo que se puede golpear: un prop o un enemigo (se distinguen por `kind`). */
export type Target = PropData | EnemyData

/** Espera entre golpes de un jugador. */
export interface Combat {
  /** Segundos hasta poder volver a golpear. */
  cooldown: number
  /** Un golpe pedido (acción `swing`) durante el cooldown: se da en cuanto acabe. */
  pendingSwing: boolean
  /** Segundos hasta que pega el golpe que ha empezado (`swingImpact`); 0: no hay ninguno en el aire. */
  strikeLeft: number
  /** Con qué empezó: si cambia lo que lleva en la mano antes de pegar, el golpe se pierde. */
  strikeItem: ItemId | null
}

/** Lo que Interaction necesita de un jugador para que golpee (un PlayerSlot lo cumple). */
export interface Fighter {
  id: PlayerId
  player: Pick<Player, 'pos' | 'yaw' | 'pitch' | 'boosts'>
  inventory: Inventory
  combat: Combat
  /** Lo que tiene delante, a su alcance (lo calcula `updateTarget`). */
  target: Target | null
}

export const createCombat = (): Combat => ({ cooldown: 0, pendingSwing: false, strikeLeft: 0, strikeItem: null })

// Altura sobre la base (rocas: sobre el centro) desde la que cae lo que sueltan. Lo que se recoge no suelta nada al suelo.
const DROP_HEIGHT: Record<PropFamily, number> = { tree: 1, rock: 0.3, bush: 0, herb: 0 }
const ENEMY_DROP_HEIGHT = 0.8

// Validación permisiva del objetivo que dice tener delante un jugador en red (es cooperativo: no es antitrampas).
// El cliente ve a los enemigos unos 100 ms en el pasado, de ahí el margen mayor.
const AIM_SLACK_PROP = 0.5
const AIM_SLACK_ENEMY = 1.5
/** Ángulo máximo entre la mirada y el centro del objetivo (60°). */
const AIM_MIN_COS = Math.cos(Math.PI / 3)
/**
 * Lo que alcanza cada golpe además del apuntado, por clase: enemigos y props de su familia (los cupos son por tipo, y
 * el apuntado ocupa una plaza del suyo) y el coseno del semiángulo del cono frontal, medido sobre el yaw. La espada
 * barre más enemigos y más abierto; las herramientas, menos y más cerradas, pero también alcanzan props de su familia.
 */
const SWEEP: Partial<Record<WeaponClass, { enemies: number; props: number; cos: number }>> = {
  sword: { enemies: SWEEP_TARGETS, props: 0, cos: Math.cos(Math.PI / 3) },
  axe: { enemies: TOOL_SWEEP_TARGETS, props: TOOL_SWEEP_TARGETS, cos: Math.cos(Math.PI / 4) },
  pickaxe: { enemies: TOOL_SWEEP_TARGETS, props: TOOL_SWEEP_TARGETS, cos: Math.cos(Math.PI / 4) },
}

/**
 * Objetivo, golpes, destrucción de props y recogida de plantas al interactuar (el rebrote es `growBerries`); golpes a enemigos.
 * Lo que sueltan árboles, rocas y enemigos cae al suelo (`pickups`); las bayas van directas al inventario de
 * quien golpea. Es una para todos los jugadores: lo de cada uno (objetivo, cooldown, inventario) va en su Fighter.
 * Solo cambia el estado: lo que se ve (wobble, props ocultos, bayas) lo dibuja PropView desde los eventos.
 */
export class Interaction {
  private hitboxes: PropHitboxes
  /** Rayo de puntería, reutilizado entre llamadas. */
  private ray: AimRay = aimRay({ pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 })

  constructor(
    private world: PropWorld,
    private pickups: Pickups,
    private enemies?: Enemies,
    private emit: Emit = NO_EMIT,
    private island: Island = DEFAULT_ISLAND,
  ) {
    this.hitboxes = createPropHitboxes(world.placements)
  }

  /** Lo que tiene delante el jugador (el centro de su pantalla), a su alcance, desde su posición y su mirada. */
  updateTarget(fighter: Fighter) {
    aimRay(fighter.player, this.ray)
    fighter.target = pickTarget(this.ray, this.world.grid, this.hitboxes, this.enemies?.list ?? [], undefined, this.island)
  }

  /**
   * Objetivo que el cliente dice tener delante (`Move.aim`), validado de forma permisiva: existe, está vivo,
   * a como mucho REACH + su radio + un margen de los ojos y a menos de 60° de la mirada. Si no, golpe al aire.
   */
  validateAim(fighter: Fighter, aim: TargetRef | null) {
    fighter.target = aim && this.checkAim(fighter, aim)
  }

  private checkAim(fighter: Fighter, aim: TargetRef): Target | null {
    const target = aim.kind === 'prop' ? this.world.props[aim.id] : this.enemies?.list.find((e) => e.id === aim.id)
    if (!target?.alive) return null
    if (target.kind === 'enemy') return this.enemyInReach(fighter, target, AIM_SLACK_ENEMY) ? target : null
    return this.inReach(fighter, target.x, aimHeight(target), target.z, target.radius + AIM_SLACK_PROP) ? target : null
  }

  private enemyInReach(fighter: Fighter, enemy: EnemyData, slack: number) {
    const { x, z } = enemy.pos
    return this.inReach(fighter, x, enemyFloor(this.island, x, z) + enemyAimHeight(enemy.type, enemy.look), z, ENEMY_DEFS[enemy.type].radius + slack)
  }

  /** Si (x, y, z) está a como mucho REACH + `radius` de los ojos y a menos de 60° de la mirada. */
  private inReach(fighter: Fighter, x: number, y: number, z: number, radius: number): boolean {
    const ray = aimRay(fighter.player, this.ray)
    const dx = x - ray.ox
    const dy = y - ray.oy
    const dz = z - ray.oz
    const distance = Math.hypot(dx, dy, dz)
    if (distance > REACH + radius) return false
    // Pegado al objetivo cualquier dirección vale.
    return distance < 1e-6 || (dx * ray.dx + dy * ray.dy + dz * ray.dz) / distance >= AIM_MIN_COS
  }

  /**
   * Paso fijo: mientras se mantiene el ataque, da un golpe cada vez que termina el cooldown,
   * también al aire (como la animación). `swing` pide un golpe (un clic): si el cooldown no ha acabado,
   * queda pendiente y se da en cuanto acabe, sin sumarse a los del ataque mantenido.
   * Devuelve el golpe que empieza en este paso, si lo hay: `target` es null al aire y `dropped` dice
   * si soltó algo (lo rompió, lo mató o cogió una baya).
   */
  step(fighter: Fighter, dt: number, attackHeld: boolean, swing = false): { target: Target | null; dropped: boolean } | null {
    const item = fighter.inventory.selectedItem
    const lands = stepStrike(fighter.combat, dt, item, false)
    if (startSwing(fighter.combat, dt, attackHeld, swing, item)) this.swing(fighter)
    return lands ? this.strike(fighter) : null
  }

  /** Empieza un golpe (ya decidido por `startSwing`): pega `swingImpact` segundos después. */
  swing(fighter: Fighter) {
    const target = fighter.target
    this.emit({ type: 'playerSwing', id: fighter.id, item: fighter.inventory.selectedItem, target: refOf(target) })
  }

  /** El golpe que pega (ya decidido por `stepStrike`) contra lo que el jugador tiene delante ahora, o al aire. */
  strike(fighter: Fighter): { target: Target | null; dropped: boolean } {
    const target = fighter.target
    this.emit({ type: 'playerStrike', id: fighter.id, item: fighter.inventory.selectedItem, target: refOf(target) })
    const hit = target ? this.hit(fighter, target) : false
    const swept = this.sweep(fighter, target)
    return { target, dropped: hit || swept }
  }

  /**
   * El resto del golpe en arco: además del apuntado, alcanza a los enemigos más cercanos de delante y, con hacha o
   * pico, a los props de su familia, hasta los cupos de su arma (SWEEP). Los cupos son por tipo y el apuntado ocupa
   * una plaza del suyo; la mano no barre. El cono va sobre el yaw, no sobre el rayo de la pantalla. Solo enemigos y
   * props de la familia de la herramienta (nunca arbustos ni hierbas): así un hacha no recoge varias bayas de golpe.
   * Lo decide el servidor: la predicción no sabe qué acierta.
   */
  private sweep(fighter: Fighter, target: Target | null): boolean {
    const item = fighter.inventory.selectedItem
    const cls = weaponClass(item)
    const sweep = SWEEP[cls]
    if (!sweep) return false
    const { pos } = fighter.player
    const distance = (x: number, z: number) => Math.hypot(x - pos.x, z - pos.z)
    let dropped = false

    if (this.enemies) {
      let slots = sweep.enemies - (target?.kind === 'enemy' ? 1 : 0)
      const near = this.enemies.list
        .filter((e) => e !== target && e.alive)
        .filter((e) => this.inSweep(fighter, e.pos.x, enemyFloor(this.island, e.pos.x, e.pos.z) + enemyAimHeight(e.type, e.look), e.pos.z, ENEMY_DEFS[e.type].radius, sweep.cos))
        .sort((a, b) => distance(a.pos.x, a.pos.z) - distance(b.pos.x, b.pos.z) || a.id - b.id)
      for (const enemy of near) {
        if (slots-- <= 0) break
        dropped = this.hitEnemy(fighter, enemy) || dropped
      }
    }

    if (sweep.props > 0) {
      const aimed = target !== null && target.kind !== 'enemy' && PROP_DEFS[target.kind].tool === cls && propDamage(item, target.kind) > 0
      let slots = sweep.props - (aimed ? 1 : 0)
      const near = [...this.world.grid.query(pos.x, pos.z, REACH + this.hitboxes.reach)]
        .filter((p) => p !== target && p.alive && PROP_DEFS[p.kind].tool === cls && propDamage(item, p.kind) > 0)
        .filter((p) => this.inSweep(fighter, p.x, aimHeight(p), p.z, p.radius, sweep.cos))
        .sort((a, b) => distance(a.x, a.z) - distance(b.x, b.z) || a.id - b.id)
      for (const prop of near) {
        if (slots-- <= 0) break
        dropped = this.hit(fighter, prop) || dropped
      }
    }
    return dropped
  }

  /** Si (x, y, z) cae en el cono frontal de `cos` alrededor del yaw y a REACH + `radius` de los ojos. */
  private inSweep(fighter: Fighter, x: number, y: number, z: number, radius: number, cos: number): boolean {
    const { pos, yaw } = fighter.player
    const dx = x - pos.x
    const dy = y - (pos.y + EYE_HEIGHT)
    const dz = z - pos.z
    if (Math.hypot(dx, dy, dz) > REACH + radius) return false
    const flat = Math.hypot(dx, dz)
    // Pegado al objetivo cualquier dirección vale (como en `inReach`).
    if (flat < 1e-6) return true
    // forward = (-sin(yaw), -cos(yaw))
    return (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / flat >= cos
  }

  /** Devuelve si el golpe suelta algo. */
  private hit(fighter: Fighter, target: Target): boolean {
    if (target.kind === 'enemy') return this.hitEnemy(fighter, target)
    const prop = target
    // Otro jugador lo rompió antes en este mismo paso.
    if (!prop.alive) return false
    // Las plantas no se golpean: se recogen con la tecla de interactuar (`harvestTarget`).
    if (PROP_DEFS[prop.kind].harvest) return false
    // Sin la herramienta que pide (§2.4 del plan) el golpe se da, pero no le hace nada: ni vida ni `propHit`.
    const damage = propDamage(fighter.inventory.selectedItem, prop.kind)
    if (damage <= 0) return false
    // La fuerza del mercader también recolecta más deprisa.
    prop.hp = Math.max(0, prop.hp - boostedDamage(damage, fighter.player.boosts))
    if (prop.hp <= 0) this.destroy(fighter, prop)
    else this.emit({ type: 'propHit', id: prop.id, hp: prop.hp, by: fighter.id })
    return !prop.alive
  }

  private hitEnemy(fighter: Fighter, enemy: EnemyData): boolean {
    // El retroceso es en sentido contrario al atacante.
    const { pos, boosts } = fighter.player
    const item = fighter.inventory.selectedItem
    const damage = boostedDamage(attackDamage(item, enemy.type), boosts)
    if (!this.enemies?.hit(enemy, damage, pos, fighter.id, hitEfficacy(item, enemy.type), weaponClass(item), boostFactor(boosts, 'knockback'))) return false
    if (fighter.target === enemy) fighter.target = null
    const { x, z } = enemy.pos
    const def = ENEMY_DEFS[enemy.type]
    for (const { item, amount } of def.loot) {
      const scale = item === 'coin' ? enemy.lootScale * enemy.coinScale : enemy.lootScale
      this.pickups.drop(item, Math.round(amount * scale), x, enemyFloor(this.island, x, z) + ENEMY_DROP_HEIGHT, z)
    }
    return true
  }

  private destroy(fighter: Fighter, prop: PropData) {
    prop.alive = false
    if (fighter.target === prop) fighter.target = null
    this.emit({ type: 'propDestroyed', id: prop.id, by: fighter.id })
    const { drop, family } = PROP_DEFS[prop.kind]
    this.pickups.drop(drop.item, drop.amount, prop.x, prop.y + DROP_HEIGHT[family], prop.z)
  }

  /** Recoge una unidad de la planta que el jugador tiene delante, si es una. Devuelve si lo era. */
  harvestTarget(fighter: Fighter): boolean {
    const target = fighter.target
    if (!target || target.kind === 'enemy' || !PROP_DEFS[target.kind].harvest) return false
    return this.harvest(fighter, target)
  }

  /** Cada pulsación quita una baya; el arbusto se queda aunque esté vacío. Sin sitio en la hotbar, la baya se queda. */
  private harvest(fighter: Fighter, bush: PropData): boolean {
    const { drop } = PROP_DEFS[bush.kind]
    const { inventory } = fighter
    if (bush.hp <= 0 || !inventory.canAdd(drop.item)) return false
    bush.hp--
    // El rebrote sigue su ritmo: recoger no reinicia el temporizador de la siguiente baya.
    startRegrow(bush)
    inventory.add(drop.item, drop.amount)
    this.emit({ type: 'berryTaken', id: bush.id, hp: bush.hp, by: fighter.id })
    return true
  }

  /** Reinicio de partida: todos los props como al generar la isla, sin rebrotes pendientes. */
  reset() {
    for (const prop of this.world.props) resetProp(prop)
  }
}

/** Lo que tiene delante, como lo dicen los eventos. */
const refOf = (target: Target | null) => target && { kind: target.kind === 'enemy' ? ('enemy' as const) : ('prop' as const), id: target.id }

/**
 * La espera entre golpes de un paso: baja el cooldown y dice si empieza un golpe (ataque mantenido o `swing`
 * pendiente con el cooldown acabado), con la cadencia de `item`. El golpe pega `swingImpact` segundos después
 * (`stepStrike`). Sin mundo: la predicción del cliente la usa tal cual.
 */
export function startSwing(combat: Combat, dt: number, attackHeld: boolean, swing: boolean, item: ItemId | null): boolean {
  combat.cooldown = Math.max(0, combat.cooldown - dt)
  if (swing) combat.pendingSwing = true
  if (!(attackHeld || combat.pendingSwing) || combat.cooldown > 1e-9) return false
  combat.pendingSwing = false
  combat.cooldown = swingCooldown(item)
  combat.strikeLeft = swingImpact(item)
  combat.strikeItem = item
  return true
}

/**
 * El golpe en el aire de un paso: dice si pega ahora. Se pierde si cambia lo que se lleva en la mano o si `cancel`
 * (el escudo arriba). Va antes de `startSwing` en el mismo paso: un golpe no pega en el paso en que empieza.
 */
export function stepStrike(combat: Combat, dt: number, item: ItemId | null, cancel: boolean): boolean {
  if (combat.strikeLeft <= 0) return false
  if (cancel || item !== combat.strikeItem) {
    combat.strikeLeft = 0
    combat.strikeItem = null
    return false
  }
  combat.strikeLeft -= dt
  if (combat.strikeLeft > 1e-9) return false
  combat.strikeLeft = 0
  combat.strikeItem = null
  return true
}

// Altura sobre la base (rocas: sobre el centro) a la que se apunta: el tronco, la roca o el centro del arbusto.
const AIM_HEIGHT: Record<PropFamily, number> = { tree: 1.2, rock: 0.2, bush: 0.5, herb: 0.2 }

const aimHeight = (prop: PropData) => prop.y + AIM_HEIGHT[PROP_DEFS[prop.kind].family]

/** Posición y orientación para apuntar a un prop desde fuera de su radio (debug y tests). */
export function aimPose(prop: PropData, isFree: (x: number, z: number) => boolean, ground?: (x: number, z: number) => number) {
  const dist = prop.radius + 1.2
  let x = prop.x + dist
  let z = prop.z
  // Con `ground`, de los sitios libres el más a la altura del prop: en una ladera empinada, por arriba queda enterrado.
  const base = ground?.(prop.x, prop.z) ?? 0
  let best = Infinity
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2
    const cx = prop.x + Math.cos(angle) * dist
    const cz = prop.z + Math.sin(angle) * dist
    if (!isFree(cx, cz)) continue
    const off = ground ? Math.abs(ground(cx, cz) - base) : 0
    if (off >= best) continue
    best = off
    x = cx
    z = cz
    if (!ground) break
  }
  const dx = prop.x - x
  const dz = prop.z - z
  // forward = (-sin(yaw), -cos(yaw))
  const yaw = Math.atan2(-dx, -dz)
  const aimY = aimHeight(prop)
  return { x, z, yaw, aimY, horizontal: Math.hypot(dx, dz) }
}
