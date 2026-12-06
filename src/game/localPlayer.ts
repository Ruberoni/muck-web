import * as THREE from 'three'
import { maxHealthOf } from '../sim/boosts'
import { CONSUMABLE_DEFS, EYE_HEIGHT, HUNGER_MAX, STAMINA_MAX } from '../sim/constants'
import type { ActionData } from '../sim/commands'
import type { PlayerSlot, Simulation } from '../sim/Simulation'
import { interpolate, rotatePlayer } from '../sim/player'
import { warmAt } from '../sim/structures'
import { warmHeals } from '../sim/survival'
import type { Sky } from '../scene'
import { clockTexts } from '../ui/clockText'
import { playerCss } from '../ui/playerColor'
import { aimedStation, CLIENT_STATION_RANGE } from '../ui/recipes'
import { stationPrompt, usePrompt } from '../ui/usePrompt'
import { Hud } from '../ui/hud'
import { usableNear } from '../sim/builds'
import { Handheld } from './handheld'
import { GamepadInput } from './gamepad'
import type { Bindings } from './bindings'
import type { ViewRect } from './splitLayout'

/**
 * Un jugador local de la pantalla dividida que no es el principal: cámara, HUD, inventario, mano e input de mando.
 *
 * El jugador principal (teclado y ratón) sigue viviendo en `Game`; esta clase solo envuelve a los demás para no
 * duplicar el HUD ni la cámara. La simulación es la misma para todos; aquí solo se lee.
 */
export class LocalPlayerView {
  readonly camera: THREE.PerspectiveCamera
  readonly hud: Hud
  readonly handheld: Handheld
  readonly input: GamepadInput
  readonly look: { yaw: number; pitch: number }
  readonly renderPos = { x: 0, y: 0, z: 0 }
  /** Acciones de la pantalla de inventario de este jugador, para el siguiente tick. */
  readonly queued: ActionData[] = []
  state: 'playing' | 'inventory' | 'dead' = 'playing'
  openStationId: number | null = null
  /** Tras empezar o reaparecer no se interpola desde la posición anterior. */
  snap = true
  private minimapTick = 0
  private alive = true

  constructor(
    readonly slot: PlayerSlot,
    container: HTMLElement,
    gamepadIndex: number,
    fov: number,
    name = '',
    bindings?: Bindings,
  ) {
    this.camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 600)
    this.camera.rotation.order = 'YXZ'
    this.look = { yaw: slot.player.yaw, pitch: slot.player.pitch }
    this.renderPos.x = slot.player.pos.x
    this.renderPos.y = slot.player.pos.y
    this.renderPos.z = slot.player.pos.z
    this.hud = new Hud(container)
    this.hud.setInMenu(false)
    this.hud.setCrosshair(true)
    this.hud.setName(name || `Jugador ${slot.id + 1}`)
    // Esta pantalla la maneja el mando: no debe escuchar el teclado del jugador 1.
    this.hud.inventory.keyboard = false
    this.handheld = new Handheld(1)
    this.input = new GamepadInput(gamepadIndex, bindings)
    slot.inventory.onChange(() => {
      if (this.alive) this.hud.setInventory(slot.inventory)
    })
    this.hud.setInventory(slot.inventory)
    // El inventario de este jugador manda acciones a su propia cola, no a la del jugador principal.
    const inventory = this.hud.inventory
    inventory.onmove = (from, to) => this.queued.push({ kind: 'move', from, to })
    inventory.ondrop = (slot, all) => this.queued.push({ kind: 'drop', slot, all })
    inventory.oncraft = (recipe, times) => {
      for (let i = 0; i < times; i++) this.queued.push({ kind: 'craft', recipe })
    }
    inventory.onstation = (action) => this.queued.push(action)
    inventory.onshop = (action) => this.queued.push(action)
    inventory.onequip = (action) => this.queued.push(action)
    inventory.onclose = () => this.closeInventory()
    inventory.onescape = () => this.closeInventory()
  }

  openInventory() {
    this.state = 'inventory'
    this.hud.inventory.setOpen(true)
  }

  closeInventory() {
    this.state = 'playing'
    this.hud.inventory.setOpen(false)
  }

  /** Cambia los botones de este jugador sin rehacer su vista (al editar sus controles con la partida en pausa). */
  setBindings(bindings: Bindings) {
    this.input.bindings = bindings
  }

  /** Coloca su HUD y su cámara en el rectángulo que le toca. */
  setViewport(rect: ViewRect) {
    this.hud.setViewport(rect)
    const aspect = rect.w / rect.h
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
    this.handheld.setAspect(aspect)
  }

  /** Lee el mando y aplica la mirada de este frame. */
  pollInput(dt: number) {
    this.input.poll(dt)
    const look = this.input.takeLook()
    if (look.dx || look.dy) rotatePlayer(this.look, look.dx, look.dy)
  }

  /** Interpola la posición de la simulación, como la cámara principal. */
  interpolate(alpha: number) {
    interpolate(this.slot.player, this.snap ? 1 : alpha, this.renderPos)
    this.snap = false
  }

  /** La cámara en los ojos del jugador, mirando hacia donde mira. */
  placeCamera() {
    this.camera.position.set(this.renderPos.x, this.renderPos.y + EYE_HEIGHT, this.renderPos.z)
    this.camera.rotation.set(this.look.pitch, this.look.yaw, 0)
  }

  /** Actualiza las barras, el inventario, el aviso y el minimapa de este jugador. */
  updateHud(sim: Simulation, useKey = 'B') {
    const { player: p, inventory, target } = this.slot
    const warm = this.slot.alive && warmAt(sim.structures.list, p.pos)
    this.hud.setHealth(p.health, maxHealthOf(p.boosts), p.regenLeft, warmHeals(p, warm))
    this.hud.setHunger(p.hunger, HUNGER_MAX)
    this.hud.setStamina(p.stamina, STAMINA_MAX, p.exhausted)
    this.hud.setEffects({ breath: p.breathLeft, speed: p.speedLeft, guard: p.guardLeft, warm, burn: this.slot.alive ? p.burnLeft : 0 })
    const eating = p.eatItem && CONSUMABLE_DEFS[p.eatItem]
    this.hud.setEating(eating && p.eatLeft > 0 ? 1 - p.eatLeft / eating.time : null)
    if (target) {
      this.hud.setTarget(target, inventory.selectedItem, useKey)
    } else {
      const aimed = aimedStation(sim.structures.list, p.pos, this.look.yaw, CLIENT_STATION_RANGE)
      const usable = usableNear(sim.structures.list, p.pos)
      this.hud.setPrompt(
        aimed
          ? aimed.shop
            ? `Mercader — ${useKey} para comprar y vender`
            : stationPrompt(aimed, useKey)
          : usable
            ? usePrompt(usable, sim.rules, sim.threat.state.totem, useKey)
            : '',
      )
    }
    this.hud.setClock(clockTexts(sim.clock))
    this.alive = this.slot.alive
    if (!this.alive) this.hud.setPrompt('Has muerto')
    // El minimapa no hace falta a 60 Hz: con 10 va sobrado y ahorra CPU con cuatro vistas.
    if (this.minimapTick++ % 10 === 0) {
      this.hud.minimap.draw({
        x: this.renderPos.x,
        z: this.renderPos.z,
        yaw: this.look.yaw,
        structures: sim.threat.state.totem ? sim.structures.list : sim.structures.list.filter((s) => s.kind !== 'grave'),
        enemies: sim.clock.eternal ? [] : sim.enemies.list,
        meteor: sim.worldEvents.meteor,
        players: sim.inWorld().map(({ id, player, alive }) => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, color: playerCss(id), alive })),
      })
    }
  }

  /** La mano y lo que lleva, con su propia cámara y aspecto. */
  updateHandheld(dt: number, sky: Sky) {
    const { player: p, inventory } = this.slot
    this.handheld.setItem(inventory.selectedItem)
    this.handheld.setShield(inventory.equipped.shield, p.blocking)
    this.handheld.update(dt, Math.hypot(p.vel.x, p.vel.z), p.grounded, sky, this.look)
  }

  dispose() {
    this.alive = false
    this.input.destroy()
    this.hud.destroy()
  }
}
