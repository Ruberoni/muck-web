import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DEFAULT_ISLAND, type Island } from '../sim/world/island'
import { enemyFloor } from '../sim/world/terrain'
import { ENEMY_BODY_LIFT, ENEMY_BODY_RADIUS, ENEMY_BODY_SCALE } from '../sim/aim'
import { ENEMY_DEFS, enemyScale, type EnemyType, type HitEfficacy, type MobLook, type WeaponClass } from '../sim/constants'
import type { ChargeState, EnemyData } from '../sim/enemies'
import type { SimEventData } from '../sim/events'
import type { Impact } from './AttackFxView'
import { ENEMY_MODELS, type EnemyModelSource } from './enemyModels'
import { EnemyRig } from './EnemyRig'

const LUNGE_TIME = 0.2
const DEATH_TIME = 0.35
const CROUCH_SQUASH = new THREE.Vector3(1.15, 0.7, 1.15)
const RUSH_LEAN = 0.4
const AIM_STRETCH = new THREE.Vector3(0.95, 1.08, 0.95)
const AIM_LEAN = -0.2
const DAZED_TILT = 0.3
// Por debajo de esta fracción de su velocidad no se considera que ande (los empujones entre ellos no lo hacen botar).
const WALK_MIN_SPEED = 0.1
/** Con modelo, tras el clip de muerte se hunde en el suelo durante este tiempo. */
const SINK_TIME = 0.6
const SINK_DEPTH = 1.2
/** Rapidez con que la velocidad que ve el modelo sigue a la de verdad: sin saltos de un frame a otro. */
const SPEED_SMOOTHING = 10
/** El cuerpo reacciona a un golpe durante muy poco: se lee, pero no parece que baile. */
const FLINCH_TIME = 0.2
const HEAVY_FLINCH_TIME = 0.14
/** Empujón visual (m), inclinación (rad) y squash: lo pesado se mueve mucho menos y no se deforma. */
const FLINCH_PUSH = 0.1
const HEAVY_FLINCH_PUSH = 0.03
const FLINCH_TILT = (7 * Math.PI) / 180
const HEAVY_FLINCH_TILT = (1.5 * Math.PI) / 180
const FLINCH_SQUASH = 0.05
/** Lo que empuja cada herramienta y lo que suma la eficacia del golpe. */
const FLINCH_FORCE: Record<WeaponClass, number> = { hand: 0.7, sword: 1, axe: 1.15, pickaxe: 1.15 }
const FLINCH_EFFICACY: Record<HitEfficacy, number> = { effective: 1.2, normal: 1, resisted: 0.6 }
/** La escala del trasgo: un perro reacciona menos y un Coloso ya entra por pesado. */
const FLINCH_REFERENCE_SCALE = 1.25
/**
 * Los enemigos lejanos no necesitan animarse a 60 Hz ni proyectar sombra. A partir de aquí se actualiza su
 * mezclador a 30 Hz y luego a 10 Hz; la sombra solo se dibuja para los que están cerca del jugador. En una noche
 * con 12 mobs esto quita trabajo de esqueleto y, sobre todo, del pase de sombras.
 */
const ANIMATION_NEAR = 18
const ANIMATION_FAR = 45
const ANIMATION_FAR_HZ = 30
const ANIMATION_VERY_FAR_HZ = 10
const SHADOW_RANGE = 22

// El cuerpo es también la hitbox (sim/aim.ts).
const bodyGeometry = new THREE.IcosahedronGeometry(ENEMY_BODY_RADIUS, 0)
  .scale(ENEMY_BODY_SCALE.x, ENEMY_BODY_SCALE.y, ENEMY_BODY_SCALE.z)
  .translate(0, ENEMY_BODY_LIFT, 0)
// Cuernos y pies, del mismo color oscuro, en una sola geometría.
const detailGeometry = mergeGeometries([
  new THREE.ConeGeometry(0.08, 0.32, 5).rotateZ(-0.4).translate(0.24, 1.38, 0),
  new THREE.ConeGeometry(0.08, 0.32, 5).rotateZ(0.4).translate(-0.24, 1.38, 0),
  new THREE.BoxGeometry(0.18, 0.15, 0.28).translate(0.2, 0.075, 0.04),
  new THREE.BoxGeometry(0.18, 0.15, 0.28).translate(-0.2, 0.075, 0.04),
])
// Mirando hacia +Z local.
const eyeGeometry = mergeGeometries([
  new THREE.OctahedronGeometry(0.08, 0).translate(0.16, 1.02, 0.4),
  new THREE.OctahedronGeometry(0.08, 0).translate(-0.16, 1.02, 0.4),
])
// Hombros y puños de roca, y pies, del gólem.
const golemDetailGeometry = mergeGeometries([
  new THREE.IcosahedronGeometry(0.27, 0).translate(0.5, 1.02, 0),
  new THREE.IcosahedronGeometry(0.27, 0).translate(-0.5, 1.02, 0),
  new THREE.IcosahedronGeometry(0.2, 0).translate(0.58, 0.5, 0.12),
  new THREE.IcosahedronGeometry(0.2, 0).translate(-0.58, 0.5, 0.12),
  new THREE.BoxGeometry(0.24, 0.16, 0.32).translate(0.22, 0.08, 0.04).toNonIndexed(),
  new THREE.BoxGeometry(0.24, 0.16, 0.32).translate(-0.22, 0.08, 0.04).toNonIndexed(),
])
// Ramas y raíces del espíritu.
const spiritBranchGeometry = mergeGeometries([
  new THREE.ConeGeometry(0.06, 0.55, 4).rotateZ(-0.7).translate(0.38, 1.42, 0),
  new THREE.ConeGeometry(0.06, 0.5, 4).rotateZ(0.8).translate(-0.38, 1.38, 0),
  new THREE.ConeGeometry(0.05, 0.42, 4).translate(0.02, 1.62, -0.04),
  new THREE.ConeGeometry(0.07, 0.3, 4).rotateZ(2.6).translate(0.24, 0.12, 0.04),
  new THREE.ConeGeometry(0.07, 0.3, 4).rotateZ(-2.6).translate(-0.24, 0.12, 0.04),
])
const spiritLeafGeometry = mergeGeometries([
  new THREE.IcosahedronGeometry(0.15, 0).translate(0.58, 1.62, 0),
  new THREE.IcosahedronGeometry(0.13, 0).translate(-0.56, 1.56, 0),
  new THREE.IcosahedronGeometry(0.12, 0).translate(0.02, 1.84, -0.04),
])
// Hocico, orejas, patas y cola del perro (a escala 1: el perro sale más pequeño).
const dogDetailGeometry = mergeGeometries([
  new THREE.BoxGeometry(0.26, 0.22, 0.34).translate(0, 0.9, 0.52),
  new THREE.ConeGeometry(0.09, 0.26, 4).translate(0.2, 1.42, 0.12),
  new THREE.ConeGeometry(0.09, 0.26, 4).translate(-0.2, 1.42, 0.12),
  new THREE.BoxGeometry(0.14, 0.3, 0.14).translate(0.24, 0.15, 0.22),
  new THREE.BoxGeometry(0.14, 0.3, 0.14).translate(-0.24, 0.15, 0.22),
  new THREE.BoxGeometry(0.14, 0.3, 0.14).translate(0.24, 0.15, -0.22),
  new THREE.BoxGeometry(0.14, 0.3, 0.14).translate(-0.24, 0.15, -0.22),
  new THREE.ConeGeometry(0.07, 0.42, 4).rotateX(-1.1).translate(0, 1.0, -0.5),
])
// Las rocas que carga a la espalda el lanzarrocas, y sus puños.
const throwerRockGeometry = mergeGeometries([
  new THREE.IcosahedronGeometry(0.22, 0).translate(0.17, 1.02, -0.44),
  new THREE.IcosahedronGeometry(0.19, 0).translate(-0.18, 0.96, -0.46),
  new THREE.IcosahedronGeometry(0.16, 0).translate(0, 1.26, -0.4),
  new THREE.IcosahedronGeometry(0.17, 0).translate(0.5, 0.66, 0.12),
  new THREE.IcosahedronGeometry(0.17, 0).translate(-0.5, 0.66, 0.12),
])
// La que levanta antes de lanzarla, justo donde sale la de verdad.
const { thrower } = ENEMY_DEFS
const heldRockGeometry = new THREE.IcosahedronGeometry(0.2, 0).translate(0, 3 / thrower.scale, 0)
// El destello de un golpe, según lo que le haya hecho: rojo normal, amarillo si es débil a esa arma y gris si la resiste.
const FLASH_COLORS: Record<HitEfficacy, string> = { normal: '#ff3b2f', effective: '#ffc21f', resisted: '#8e8e8e' }

/** Compartidos por todos (hasta 24 a la vez): el destello cambia de material en vez de clonar uno por enemigo. */
function flashesOf(material: THREE.MeshStandardMaterial) {
  const flash = (color: string) => {
    const clone = material.clone()
    clone.emissive.set(color)
    return clone
  }
  return { normal: flash(FLASH_COLORS.normal), effective: flash(FLASH_COLORS.effective), resisted: flash(FLASH_COLORS.resisted) }
}
const standard = (color: string) => new THREE.MeshStandardMaterial({ color, flatShading: true })
const rockMaterial = standard('#8a877c')
// Los puños y los hombros del guardián, al rojo como su meteorito.
const emberMaterial = new THREE.MeshStandardMaterial({ color: '#4a403a', emissive: '#ff5a1f', emissiveIntensity: 0.8, flatShading: true })
// Sin iluminación: los ojos se ven de noche.
const eyes = (color: string) => ({ geometry: eyeGeometry, material: new THREE.MeshBasicMaterial({ color }), castShadow: false })
// Proyecta la sombra de un enemigo con modelo sin pasar su esqueleto por el pase de sombras: no escribe color ni
// profundidad en la vista normal, solo existe para el mapa de sombras.
const shadowProxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })

/** El aspecto de un tipo de enemigo: el cuerpo (también la hitbox) con su destello, y los detalles sin hitbox. */
interface EnemyLook {
  body: THREE.BufferGeometry
  material: THREE.Material
  flashes: Record<HitEfficacy, THREE.Material>
  details: { geometry: THREE.BufferGeometry; material: THREE.Material; castShadow: boolean }[]
  /** Lo que solo enseña al preparar un lanzamiento. */
  held?: { geometry: THREE.BufferGeometry; material: THREE.Material }
}

/** `glow`: un poco de emisivo para que la silueta se lea de noche. */
function look(color: string, glow: string, details: EnemyLook['details'], held?: EnemyLook['held']): EnemyLook {
  const material = new THREE.MeshStandardMaterial({ color, emissive: glow, flatShading: true })
  return { body: bodyGeometry, material, flashes: flashesOf(material), details, held }
}

const LOOKS: Record<EnemyType, EnemyLook> = {
  goblin: look('#9558bd', '#2b1240', [{ geometry: detailGeometry, material: standard('#3a2348'), castShadow: true }, eyes('#ffe066')]),
  spearGoblin: look('#6a5ccf', '#1e1846', [{ geometry: detailGeometry, material: standard('#2e2860'), castShadow: true }, eyes('#ffe066')]),
  golem: look('#8a877c', '#1c1b18', [{ geometry: golemDetailGeometry, material: standard('#66635a'), castShadow: true }, eyes('#ffb13b')]),
  giant: look('#b0423a', '#2e0f0c', [{ geometry: detailGeometry, material: standard('#4a1f1c'), castShadow: true }, eyes('#ffe066')]),
  spirit: look('#6e4c2f', '#1e140b', [
    { geometry: spiritBranchGeometry, material: standard('#4a3220'), castShadow: true },
    { geometry: spiritLeafGeometry, material: standard('#4f9a3f'), castShadow: true },
    eyes('#b6ff6a'),
  ]),
  thrower: look(
    '#3f7f6f',
    '#0e2420',
    [
      { geometry: detailGeometry, material: standard('#1f3f38'), castShadow: true },
      { geometry: throwerRockGeometry, material: rockMaterial, castShadow: true },
      eyes('#ff9a3b'),
    ],
    { geometry: heldRockGeometry, material: rockMaterial },
  ),
  guardian: look('#3b322d', '#1c0c06', [{ geometry: golemDetailGeometry, material: emberMaterial, castShadow: true }, eyes('#ffd23f')]),
  colossus: look('#9fd8ff', '#1e4a66', [{ geometry: golemDetailGeometry, material: standard('#d6efff'), castShadow: true }, eyes('#ffffff')]),
  dog: look('#a8763e', '#2a1a0a', [{ geometry: dogDetailGeometry, material: standard('#5a3a1c'), castShadow: true }, eyes('#ff5a3b')]),
}

/** Modelo de un enemigo y sus animaciones, que solo existen en la vista. */
interface EnemyModel {
  type: EnemyType
  look: MobLook
  object: THREE.Group
  /** El modelo animado, en cuanto ha cargado; mientras, se ve el de cajas. */
  rig: EnemyRig | null
  /** A qué velocidad se mueve (m/s, suavizada): para andar o correr. */
  speed: number
  body: THREE.Mesh
  held: THREE.Mesh | null
  /** Caja invisible que proyecta la sombra cuando el modelo animado está puesto. */
  shadowProxy: THREE.Mesh | null
  /** Los detalles con hitbox aparte (cuernos, ojos, rocas…): se guardan para apagar su sombra a lo lejos. */
  details: { mesh: THREE.Mesh; shadow: boolean }[]
  /** Distancia al jugador en el último frame y si está proyectando sombra. */
  distance: number
  shadows: boolean
  /** Tiempo acumulado para actualizar el mezclador a menos Hz cuando está lejos. */
  animAcc: number
  /** Dónde se dibujó en el último frame (al morir se queda ahí). */
  x: number
  z: number
  yaw: number
  /** Segundos andando: fase del bote. */
  walk: number
  lunge: number
  /** Por dónde va su embestida (agachado avisa, y cargando va inclinado) o su lanzamiento (con la roca en alto, también avisa). */
  charge: ChargeState
  /** Retroceso tras un golpe: no bota mientras dura. */
  stagger: number
  /** Flinch visual: segundos que le quedan y lo que se desplaza, inclina y aplasta el cuerpo. */
  flinch: number
  flinchTotal: number
  flinchDX: number
  flinchDZ: number
  flinchRX: number
  flinchRZ: number
  flinchSquash: number
  /** La fuerza del flinch en curso: el golpe más fuerte manda y los demás no se suman. */
  flinchAmp: number
  /** Mientras se desvanece al morir; null si sigue vivo. */
  dying: number | null
}

/**
 * Los enemigos dibujados. Sigue la lista de la simulación en cada frame: crea el modelo de los que
 * aparecen y desvanece los que salen de ella al morir. Las animaciones de golpe y embestida salen de
 * los eventos; el bote, de si se mueve.
 */
export class EnemyView {
  /** El suelo sobre el que andan: el de la partida. */
  island: Island = DEFAULT_ISLAND
  readonly group = new THREE.Group()
  private models = new Map<number, EnemyModel>()
  private seen = new Set<number>()
  /** Solo para medir: no actualiza los mezcladores (la pose se queda congelada). */
  animationPaused = false
  /** Si el mapa de sombras está activo. Apagado, los proxies de sombra no se dibujan siquiera. */
  shadowsEnabled = true

  /** `source`: de dónde salen los modelos animados (sin ella, solo los de cajas). */
  constructor(private source: EnemyModelSource | null = null) {}

  /** Aplica lo que ha pasado en un paso. */
  present(events: readonly SimEventData[]) {
    for (const e of events) {
      switch (e.type) {
        case 'enemyHit': {
          const model = this.models.get(e.id)
          if (model) {
            // Si lo ha aguantado (sin empujón), sigue andando.
            if (e.kx !== 0 || e.kz !== 0) {
              model.stagger = ENEMY_DEFS[model.type].stagger
              const hit = ENEMY_MODELS[model.type].clips.hit
              if (model.rig && hit && !model.rig.busy) model.rig.play(hit, model.rig.duration(hit) / Math.max(0.2, model.stagger * 2))
            }
          }
          break
        }
        case 'enemySwing': {
          // El golpe empieza: el clip va a la velocidad que hace que pegue justo cuando pega de verdad.
          const model = this.models.get(e.id)
          const { attack, impact = 0.5 } = model ? ENEMY_MODELS[model.type].clips : {}
          const strike = model ? ENEMY_DEFS[model.type].strike : undefined
          if (model?.rig && attack && strike) model.rig.play(attack, model.rig.mark(attack, 'golpe', impact) / strike)
          break
        }
        case 'enemySpecial': {
          // Cada ataque especial tiene su clip, que dura lo que el aviso y lo agotado: se suelta al acabar.
          const model = this.models.get(e.id)
          if (model?.rig?.has(e.attack)) model.rig.play(e.attack, 1, true)
          break
        }
        case 'enemyCharge': {
          const model = this.models.get(e.id)
          if (!model) break
          model.charge = e.state
          const rig = model.rig
          if (!rig) break
          const { throw: toss } = ENEMY_MODELS[model.type].clips
          // El lancero apunta: el clip suelta la lanza en su `soltar`, justo cuando la suelta de verdad.
          if (e.state === 'aim' && toss) rig.play(toss, rig.mark(toss, 'soltar', ENEMY_DEFS[model.type].windup) / ENEMY_DEFS[model.type].windup)
          if (e.state === 'idle' && !toss) rig.release()
          break
        }
        case 'enemyAttack': {
          const model = this.models.get(e.id)
          if (model) model.lunge = LUNGE_TIME
          break
        }
      }
    }
  }

  /**
   * Un golpe le ha dado: el cuerpo reacciona aunque no se aturda (los jefes y el gólem no se empujan de verdad).
   * `nx`/`nz` miran hacia quien golpea; el empujón va al contrario. Lo pesado se mueve menos y no se aplasta.
   */
  struck(id: number, hit: Pick<Impact, 'nx' | 'nz' | 'tool' | 'efficacy'>) {
    const model = this.models.get(id)
    if (!model || model.dying !== null) return
    const heavy = ENEMY_DEFS[model.type].stagger <= 0
    const force = FLINCH_FORCE[hit.tool] * FLINCH_EFFICACY[hit.efficacy ?? 'normal']
    const size = heavy ? 1 : Math.min(1.8, Math.max(0.6, enemyScale(model.type, model.look) / FLINCH_REFERENCE_SCALE))
    const amp = (heavy ? HEAVY_FLINCH_PUSH : FLINCH_PUSH) * force * size
    // Dos golpes en el mismo paso no se suman ni se pisan: se queda el más fuerte.
    if (model.flinch > 0 && amp <= model.flinchAmp) return
    const cos = Math.cos(model.yaw)
    const sin = Math.sin(model.yaw)
    const dx = -hit.nx
    const dz = -hit.nz
    // La misma dirección, en el espacio del modelo: inclinarse hacia donde lo empujan.
    const localX = dx * cos - dz * sin
    const localZ = dx * sin + dz * cos
    const len = Math.hypot(localX, localZ) || 1
    const tilt = (heavy ? HEAVY_FLINCH_TILT : FLINCH_TILT) * force
    model.flinch = heavy ? HEAVY_FLINCH_TIME : FLINCH_TIME
    model.flinchTotal = model.flinch
    model.flinchDX = dx * amp
    model.flinchDZ = dz * amp
    model.flinchRX = (localZ / len) * tilt
    model.flinchRZ = -(localX / len) * tilt
    model.flinchSquash = heavy ? 0 : FLINCH_SQUASH
    model.flinchAmp = amp
  }

  /** Por frame: coloca los modelos entre el paso anterior y el actual (alpha = 1: posición simulada). */
  update(dt: number, enemies: readonly EnemyData[], alpha: number, viewer: { x: number; z: number } | readonly { x: number; z: number }[] = { x: 0, z: 0 }) {
    const points: readonly { x: number; z: number }[] = Array.isArray(viewer) ? viewer : [viewer]
    this.seen.clear()
    for (const e of enemies) {
      this.seen.add(e.id)
      let model = this.models.get(e.id)
      const x = e.prev.x + (e.pos.x - e.prev.x) * alpha
      const z = e.prev.z + (e.pos.z - e.prev.z) * alpha
      if (!model) {
        model = this.create(e.id, e.type, e.look ?? 0, x, z)
      } else if (dt > 0) {
        const moved = Math.hypot(x - model.x, z - model.z)
        if (model.stagger <= 0 && moved > WALK_MIN_SPEED * ENEMY_DEFS[e.type].speed * dt) model.walk += dt
        model.speed += (moved / dt - model.speed) * Math.min(1, dt * SPEED_SMOOTHING)
      }
      if (!model.rig && this.source) this.dress(model)
      model.x = x
      model.z = z
      model.yaw = e.yaw
    }
    for (const [id, model] of this.models) {
      if (model.dying === null && !this.seen.has(id)) {
        model.dying = model.rig ? model.rig.deathTime + SINK_TIME : DEATH_TIME
        model.rig?.die()
      }
      // Los lejanos animan menos y no proyectan sombra; los cercanos, como siempre.
      let distance = Infinity
      for (const point of points) distance = Math.min(distance, Math.hypot(model.x - point.x, model.z - point.z))
      model.distance = distance
      this.setShadow(model, model.distance <= SHADOW_RANGE)
      if (dt > 0 && model.rig && !this.animationPaused) {
        const hz = model.distance < ANIMATION_NEAR ? 0 : model.distance < ANIMATION_FAR ? ANIMATION_FAR_HZ : ANIMATION_VERY_FAR_HZ
        model.animAcc += dt
        if (hz === 0 || model.animAcc >= 1 / hz) {
          model.rig.update(model.animAcc, model.speed)
          model.animAcc = 0
        }
      }
      model.lunge = Math.max(0, model.lunge - dt)
      model.stagger = Math.max(0, model.stagger - dt)
      model.flinch = Math.max(0, model.flinch - dt)
      if (model.flinch === 0) model.flinchAmp = 0
      if (model.dying !== null) {
        model.dying -= dt
        if (model.dying <= 0) {
          this.remove(id, model)
          continue
        }
      }
      this.place(model)
    }
    this.group.updateMatrixWorld()
  }

  /** Enciende o apaga las sombras de un enemigo, sin recorrer sus mallas si no ha cambiado. */
  private setShadow(model: EnemyModel, on: boolean) {
    if (model.shadows === on) return
    model.shadows = on
    model.body.castShadow = on
    for (const { mesh, shadow } of model.details) mesh.castShadow = on && shadow
    if (model.held) model.held.castShadow = on
    if (model.shadowProxy) {
      model.shadowProxy.visible = this.shadowsEnabled
      model.shadowProxy.castShadow = on && this.shadowsEnabled
    }
  }

  /** Apaga o enciende el mapa de sombras: los proxies dejan de dibujarse cuando no hace falta. */
  setShadowsEnabled(on: boolean) {
    this.shadowsEnabled = on
    for (const model of this.models.values()) {
      if (!model.shadowProxy) continue
      model.shadowProxy.visible = on
      model.shadowProxy.castShadow = model.shadows && on
    }
  }

  /** Reinicio de partida: quita todos los modelos sin desvanecerlos. */
  reset() {
    for (const [id, model] of this.models) this.remove(id, model)
  }

  /** En cuanto está su modelo, lo pone en lugar del de cajas (que se queda, oculto, para el raycast de los tests). */
  private dress(model: EnemyModel) {
    if (model.dying !== null) return
    const template = this.source!.get(model.type, model.look)
    if (!template) return
    const rig = new EnemyRig(template, ENEMY_MODELS[model.type].clips, enemyScale(model.type, model.look))
    for (const child of model.object.children) child.visible = false
    // El de cajas va escalado por su tipo; el modelo, por su ajuste a la hitbox (el objeto ya lleva la escala).
    model.object.add(rig.root)
    rig.root.userData.enemyRig = true
    // La sombra la proyecta una caja barata, no el esqueleto del modelo: el pase de sombras es el más caro de noche.
    const proxy = new THREE.Mesh(bodyGeometry, shadowProxyMaterial)
    proxy.castShadow = model.shadows && this.shadowsEnabled
    proxy.visible = this.shadowsEnabled
    proxy.raycast = () => {}
    proxy.userData.shadowProxy = true
    model.object.add(proxy)
    model.shadowProxy = proxy
    rig.setCastShadow(false)
    model.rig = rig
  }

  private create(id: number, type: EnemyType, mobLook: MobLook, x: number, z: number): EnemyModel {
    const look = LOOKS[type]
    const object = new THREE.Group()
    const body = new THREE.Mesh(look.body, look.material)
    body.castShadow = true
    object.add(body)
    const details: { mesh: THREE.Mesh; shadow: boolean }[] = []
    for (const { geometry, material, castShadow } of look.details) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = castShadow
      details.push({ mesh, shadow: castShadow })
      object.add(mesh)
    }
    // Para reconocerlo en un raycast contra la vista (test de paridad con sim/aim.ts).
    for (const mesh of object.children) mesh.userData.enemy = id
    // Después: no es parte de la hitbox.
    const held = look.held ? new THREE.Mesh(look.held.geometry, look.held.material) : null
    if (held) {
      held.castShadow = true
      held.visible = false
      object.add(held)
    }
    this.group.add(object)
    const model: EnemyModel = { type, look: mobLook, object, rig: null, speed: 0, body, held, shadowProxy: null, details, distance: Infinity, shadows: true, animAcc: 0, x, z, yaw: 0, walk: 0, lunge: 0, charge: 'idle', stagger: 0, flinch: 0, flinchTotal: 1, flinchDX: 0, flinchDZ: 0, flinchRX: 0, flinchRZ: 0, flinchSquash: 0, flinchAmp: 0, dying: null }
    this.models.set(id, model)
    return model
  }

  private remove(id: number, model: EnemyModel) {
    this.models.delete(id)
    this.group.remove(model.object)
  }

  private place(model: EnemyModel) {
    if (model.rig) return this.placeRig(model, model.rig)
    const { x, z, yaw } = model
    const bob = Math.abs(Math.sin(model.walk * 9)) * 0.12
    // Al atacar se lanza un poco hacia delante.
    const lunge = Math.sin((Math.PI * model.lunge) / LUNGE_TIME) * 0.35
    const o = model.object
    o.position.set(x + Math.sin(yaw) * lunge, enemyFloor(this.island, x, z) + bob, z + Math.cos(yaw) * lunge)
    o.rotation.y = yaw
    // Muere encogiéndose y hundiéndose.
    const s = model.dying === null ? 1 : Math.max(0, model.dying / DEATH_TIME)
    o.scale.set(1 + (1 - s) * 0.3, s, 1 + (1 - s) * 0.3).multiplyScalar(ENEMY_DEFS[model.type].scale)
    // Antes de embestir se agacha y brilla; embistiendo va inclinado hacia delante. Antes de lanzar se echa atrás con la roca en alto, y también brilla.
    const { charge } = model
    if (charge === 'crouch') o.scale.multiply(CROUCH_SQUASH)
    if (charge === 'aim') o.scale.multiply(AIM_STRETCH)
    o.rotation.x = charge === 'rush' ? RUSH_LEAN : charge === 'aim' ? AIM_LEAN : 0
    // Aturdido se tambalea: es el momento de golpearlo.
    o.rotation.z = charge === 'dazed' ? Math.sin(model.walk + performance.now() / 180) * DAZED_TILT : 0
    if (model.held) model.held.visible = charge === 'aim'
    const look = LOOKS[model.type]
    const warning = charge === 'crouch' || charge === 'aim'
    model.body.material = warning ? look.flashes.normal : charge === 'dazed' ? look.flashes.effective : look.material
    this.placeFlinch(model, o)
  }

  /** Con modelo: las animaciones hacen el resto; aquí solo dónde está, su tamaño, cómo se hunde al morir y su destello. */
  private placeRig(model: EnemyModel, rig: EnemyRig) {
    const { x, z, yaw } = model
    const o = model.object
    const sink = model.dying !== null && model.dying < SINK_TIME ? (1 - model.dying / SINK_TIME) * SINK_DEPTH : 0
    o.position.set(x, enemyFloor(this.island, x, z) - sink, z)
    o.rotation.set(0, yaw, 0)
    o.scale.setScalar(enemyScale(model.type, model.look))
    const { charge } = model
    rig.setFlash(charge === 'crouch' || charge === 'aim' ? 'warn' : charge === 'dazed' ? 'effective' : null)
    this.placeFlinch(model, o)
  }

  /** El golpe recibido, sumado a lo que ya esté haciendo el cuerpo: sale y vuelve en una curva suave. */
  private placeFlinch(model: EnemyModel, o: THREE.Group) {
    if (model.flinch <= 0 || model.dying !== null) return
    const f = Math.sin((Math.PI * (model.flinchTotal - model.flinch)) / model.flinchTotal)
    o.position.x += model.flinchDX * f
    o.position.z += model.flinchDZ * f
    o.rotation.x += model.flinchRX * f
    o.rotation.z += model.flinchRZ * f
    if (model.flinchSquash > 0) {
      const s = model.flinchSquash * f
      o.scale.x *= 1 + s
      o.scale.z *= 1 + s
      o.scale.y *= 1 - s
    }
  }
}
