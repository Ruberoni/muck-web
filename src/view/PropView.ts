import * as THREE from 'three'
import { BERRIES_PER_BUSH, PROP_DEFS, WOBBLE_DURATION } from '../sim/constants'
import type { SimEventData } from '../sim/events'
import type { PropData, PropKind, PropPlacement } from '../sim/props'
import type { NatureModels } from './nature'
import { PROP_MODELS, PROP_PARTS } from './content/propVisuals'
export { MODEL_PIECES } from './content/propVisuals'

/** A partir de aquí (en metros, en horizontal) se dibuja la versión simplificada, sin sombra; con margen para no parpadear. */
export const LOD_DISTANCE = 55
/** Y desde aquí no se dibuja: la niebla más lejana (daycycle.ts) ya lo tapa entero. */
export const CULL_DISTANCE = 330
const LOD_MARGIN = 4
/** Cuánto tiene que moverse la cámara para volver a mirar qué se ve de cerca. */
const LOD_STEP = 3

/** 0 de cerca, 1 de lejos y 2 tapado por la niebla, a `distance`; con margen respecto a `band`, la que tenía. */
function bandAt(distance: number, band: number, lodDistance = LOD_DISTANCE, cullDistance = CULL_DISTANCE): 0 | 1 | 2 {
  const near = lodDistance + (band === 0 ? LOD_MARGIN : -LOD_MARGIN)
  const fog = cullDistance + (band === 2 ? -LOD_MARGIN : LOD_MARGIN)
  return distance < near ? 0 : distance < fog ? 1 : 2
}

/** La variante de un prop: la misma en todos los clientes, repartida sin seguir el orden de los ids. */
const variantOf = (id: number, variants: number) => ((Math.imul(id, 2654435761) >>> 0) % variants)

/** Desde qué pieza es lo que se recoge (se oculta al recogerlo): las bayas del arbusto y la flor de la hierba. */
const FIRST_FRUIT: Partial<Record<PropKind, number>> = { bush: 1, healing_herb: 1, mint: 1 }

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
const WOBBLE_AMOUNT = 0.12

export interface PropInstance {
  mesh: THREE.InstancedMesh
  index: number
  base: THREE.Matrix4
  /** Solo en lo que se recoge: número de baya. Se ve mientras sea menor que las bayas que le quedan. */
  berry?: number
  /**
   * Solo en los modelos: 0 de cerca y 1 de lejos. Se ve el que toca por la distancia (`updateLod`); el otro tiene `index`
   * -1, porque cada mesh solo lleva lo que se ve, junto al principio.
   */
  lod?: 0 | 1
}

/** Un modelo de un tipo, de cerca y de lejos, y los props que dibuja. */
interface ModelGroup {
  near: THREE.InstancedMesh
  far: THREE.InstancedMesh
  props: { id: number; near: PropInstance; far: PropInstance }[]
}

function createInstanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number) {
  const mesh = new THREE.InstancedMesh(geometry, material, count)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

/**
 * Los props dibujados: un InstancedMesh por tipo y pieza (tronco y copa, roca, mena y sus cristales, arbusto y cada
 * baya), construido desde las colocaciones. Sigue a la simulación por sus eventos: wobble al golpear, ocultar al
 * romper y bayas que se quitan y vuelven.
 */
export class PropView {
  readonly group = new THREE.Group()
  /** Los meshes de los tipos de la isla original, con nombre (islandMeshes, tests). */
  readonly meshes
  /** Los meshes de cada tipo, en el orden de sus piezas (PARTS). */
  readonly byKind: Readonly<Record<PropKind, readonly THREE.InstancedMesh[]>>
  /** Todos los meshes. */
  readonly allMeshes: THREE.InstancedMesh[]
  /** Instancias de cada prop, por id. */
  private instances: PropInstance[][] = []
  private instanceToProp: Map<THREE.InstancedMesh, Int32Array>
  /** Segundos de wobble de cada prop que se está animando, por id. */
  private wobbles = new Map<number, number>()
  /** Bayas visibles de cada arbusto, por id (los demás props no las usan). */
  private berries: Int8Array
  private destroyed: Uint8Array
  private scratch = new THREE.Matrix4()
  /** Las colocaciones de las que sale (Game la rehace si la isla cambia). */
  readonly placements: readonly PropPlacement[]
  /** Distancia a la que se cambia al modelo simplificado. Se puede bajar en modos de rendimiento. */
  lodDistance = LOD_DISTANCE
  /** Distancia a la que deja de dibujarse un prop (en modo rendimiento se acerca). */
  cullDistance = CULL_DISTANCE
  /** Con los modelos: los meshes que se han añadido, qué versión se ve de cada prop y desde dónde se miró. */
  private modelMeshes: THREE.InstancedMesh[] = []
  private modelGroups: ModelGroup[] = []
  private modelMaterials: THREE.Material[] = []
  private band: Uint8Array
  private modelled: number[] = []
  private lodFrom: { x: number; z: number }[] | null = null
  /** Distancia de LOD con la que se calcularon las bandas: si cambia (modo rendimiento), hay que rehacerlas. */
  private lodFromDistance = LOD_DISTANCE
  /** Distancia de culling con la que se calcularon las bandas. */
  private lodFromCull = CULL_DISTANCE

  constructor(placements: readonly PropPlacement[]) {
    this.placements = placements
    this.band = new Uint8Array(placements.length)
    const count = (kind: PropKind) => placements.filter((p) => p.kind === kind).length
    const kinds = Object.keys(PROP_PARTS) as PropKind[]
    const meshesOf = Object.fromEntries(
      kinds.map((kind) => {
        const n = count(kind)
        return [kind, PROP_PARTS[kind].map(({ geometry, material }) => createInstanced(geometry, material, n))]
      }),
    ) as Record<PropKind, THREE.InstancedMesh[]>
    const [bushes, ...berries] = meshesOf.bush
    // Las bayas y las flores son diminutas y multiplican el pase de sombras: no proyectan.
    for (const mesh of berries) mesh.castShadow = false
    for (const mesh of meshesOf.healing_herb) mesh.castShadow = false
    for (const mesh of meshesOf.mint) mesh.castShadow = false
    this.byKind = meshesOf
    this.meshes = { trunks: meshesOf.tree[0], foliage: meshesOf.tree[1], rocks: meshesOf.rock[0], bushes, berries }
    this.allMeshes = kinds.flatMap((kind) => meshesOf[kind])

    const dummy = new THREE.Object3D()
    const next = Object.fromEntries(kinds.map((kind) => [kind, 0])) as Record<PropKind, number>
    for (const p of placements) {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(p.rotX, p.rotY, 0)
      dummy.scale.set(p.scaleX, p.scaleY, p.scaleZ)
      dummy.updateMatrix()
      const index = next[p.kind]++
      const firstFruit = FIRST_FRUIT[p.kind]
      this.instances[p.id] = meshesOf[p.kind].map((mesh, part): PropInstance => {
        mesh.setMatrixAt(index, dummy.matrix)
        // La base se lee de vuelta (Float32) para que restaurarla tras un wobble sea exacto.
        const base = new THREE.Matrix4()
        mesh.getMatrixAt(index, base)
        return firstFruit === undefined || part < firstFruit ? { mesh, index, base } : { mesh, index, base, berry: part - firstFruit }
      })
    }

    this.instanceToProp = new Map(this.allMeshes.map((mesh) => [mesh, new Int32Array(mesh.count).fill(-1)]))
    for (const p of placements) {
      for (const { mesh, index } of this.instances[p.id]) this.instanceToProp.get(mesh)![index] = p.id
    }
    this.berries = new Int8Array(placements.length).fill(BERRIES_PER_BUSH)
    this.destroyed = new Uint8Array(placements.length)
    this.group.add(...this.allMeshes)
  }

  /**
   * Dibuja los modelos en vez de las formas de siempre, que quedan ocultas (pero siguen ahí: la puntería y las pruebas
   * miran esas, que son las hitboxes). Cada prop lleva dos versiones, cerca y lejos, y se ve la que toca por la distancia
   * (`updateLod`); empieza viéndose la de lejos. Se llama una vez, cuando llegan los modelos.
   */
  useModels(models: NatureModels) {
    if (this.modelMeshes.length) return
    const dummy = new THREE.Object3D()
    for (const [kind, def] of Object.entries(PROP_MODELS) as [PropKind, NonNullable<(typeof PROP_MODELS)[PropKind]>][]) {
      const props = this.placements.filter((p) => p.kind === kind)
      const geometries = (v: number) => def.pieces.map((piece) => piece.replace('{v}', String(v)))
      // Sin alguna pieza (un modelo que no ha llegado), el tipo se queda como estaba.
      if (![...Array(def.variants).keys()].every((v) => geometries(v).every((name) => models.has(name)))) continue
      // Los materiales de siempre, que tiñen los colores de los vértices.
      const materials = def.pieces.map((_, part) => {
        const material = (PROP_PARTS[kind][part].material as THREE.MeshStandardMaterial).clone()
        material.vertexColors = true
        this.modelMaterials.push(material)
        return material
      })
      for (let v = 0; v < def.variants; v++) {
        const ofVariant = props.filter((p) => variantOf(p.id, def.variants) === v)
        if (!ofVariant.length) continue
        geometries(v).forEach((name, part) => {
          const near = createInstanced(models.get(name)!, materials[part], ofVariant.length)
          const far = createInstanced(models.get(`${name}_far`) ?? models.get(name)!, materials[part], ofVariant.length)
          far.castShadow = false
          const group: ModelGroup = { near, far, props: [] }
          for (const p of ofVariant) {
            dummy.position.set(p.x, p.y, p.z)
            dummy.rotation.set(p.rotX, p.rotY, 0)
            dummy.scale.set(p.scaleX, p.scaleY, p.scaleZ)
            dummy.updateMatrix()
            // En Float32, como queda en el mesh: restaurarla es exacto.
            const base = new THREE.Matrix4().fromArray(Float32Array.from(dummy.matrix.elements))
            const entry = { id: p.id, near: { mesh: near, index: -1, base, lod: 0 as const }, far: { mesh: far, index: -1, base, lod: 1 as const } }
            group.props.push(entry)
            this.instances[p.id].push(entry.near, entry.far)
          }
          this.modelGroups.push(group)
          this.modelMeshes.push(near, far)
        })
      }
      for (const p of props) this.band[p.id] = 1
      this.modelled.push(...props.map((p) => p.id))
      // Lo de siempre se oculta, salvo lo que se recoge.
      PROP_PARTS[kind].forEach((_, part) => {
        const firstFruit = FIRST_FRUIT[kind]
        if (firstFruit === undefined || part < firstFruit) this.byKind[kind][part].visible = false
      })
    }
    this.packModels()
    this.group.add(...this.modelMeshes)
  }

  /**
   * Con los modelos, por frame: de cerca de `camera` se ve la versión entera, con sombra, y de lejos la simplificada.
   * Solo mira de nuevo si la cámara se ha movido algo. Con varias cámaras (pantalla dividida) usa la distancia a la
   * más cercana: si un prop está cerca de cualquiera, se ve entero. Se miran pocas veces por segundo porque el
   * barrido de todos los props es lo caro.
   */
  updateLod(camera: { x: number; z: number } | readonly { x: number; z: number }[]) {
    const points = Array.isArray(camera) ? camera : [camera]
    if (!this.modelled.length) return
    if (
      this.lodDistance === this.lodFromDistance &&
      this.cullDistance === this.lodFromCull &&
      this.lodFrom &&
      this.lodFrom.length === points.length &&
      points.every((p, i) => Math.hypot(p.x - this.lodFrom![i]!.x, p.z - this.lodFrom![i]!.z) < LOD_STEP)
    )
      return
    this.lodFromDistance = this.lodDistance
    this.lodFromCull = this.cullDistance
    this.lodFrom = points.map((p) => ({ x: p.x, z: p.z }))
    let changed = false
    for (const id of this.modelled) {
      const p = this.placements[id]
      let distance = Infinity
      for (const point of points) distance = Math.min(distance, Math.hypot(p.x - point.x, p.z - point.z))
      const band = bandAt(distance, this.band[id], this.lodDistance, this.cullDistance)
      if (band === this.band[id]) continue
      this.band[id] = band
      changed = true
    }
    if (changed) this.packModels()
  }

  /**
   * Reparte cada prop con modelo en su mesh de cerca o de lejos, juntos al principio, y deja fuera lo roto y lo que tapa
   * la niebla: una instancia
   * oculta también pasa por la GPU, así que cada mesh dibuja solo las que se ven (`count`).
   */
  private packModels() {
    for (const { near, far, props } of this.modelGroups) {
      let n = 0
      let m = 0
      for (const entry of props) {
        const shown = !this.destroyed[entry.id]
        entry.near.index = shown && this.band[entry.id] === 0 ? n++ : -1
        entry.far.index = shown && this.band[entry.id] === 1 ? m++ : -1
        for (const instance of [entry.near, entry.far]) if (instance.index >= 0) instance.mesh.setMatrixAt(instance.index, instance.base)
      }
      near.count = n
      far.count = m
      for (const mesh of [near, far]) {
        mesh.instanceMatrix.needsUpdate = true
        // Lo que se ve ha cambiado: su esfera (para descartar lo que queda fuera de la cámara) se vuelve a calcular.
        mesh.boundingSphere = null
      }
    }
  }

  /** Instancias del prop `id` (tronco y copa; roca; mena y cristales; arbusto y sus bayas). */
  instancesOf(id: number): readonly PropInstance[] {
    return this.instances[id] ?? []
  }

  /** Id del prop al que pertenece una instancia (para un raycast contra la vista), o -1. */
  propAt(mesh: THREE.Object3D, instanceId: number | undefined): number {
    if (instanceId === undefined) return -1
    return this.instanceToProp.get(mesh as THREE.InstancedMesh)?.[instanceId] ?? -1
  }

  /** Aplica lo que ha pasado en un paso. */
  present(events: readonly SimEventData[]) {
    for (const e of events) {
      switch (e.type) {
        case 'propHit':
          this.wobble(e.id)
          break
        case 'propDestroyed':
          this.destroy(e.id)
          break
        case 'berryTaken':
          this.setBerries(e.id, e.hp)
          this.wobble(e.id)
          break
        case 'berryGrew':
          this.setBerries(e.id, e.hp)
          break
      }
    }
  }

  /** Por frame: animación de golpe (tronco y copa a la vez). */
  update(dt: number) {
    for (const [id, elapsed] of this.wobbles) {
      const t = elapsed + dt
      const done = t >= WOBBLE_DURATION
      const a = done ? 0 : WOBBLE_AMOUNT * Math.sin((Math.PI * t) / WOBBLE_DURATION)
      for (const instance of this.instances[id]) {
        // Las bayas ya recogidas siguen ocultas durante el wobble, y la versión del modelo que no toca también.
        if (instance.berry !== undefined && instance.berry >= this.berries[id]) continue
        if (instance.index < 0) continue
        const { mesh, index, base } = instance
        this.scratch.makeScale(1 + a, 1 - a * 0.5, 1 + a).premultiply(base)
        mesh.setMatrixAt(index, this.scratch)
        mesh.instanceMatrix.needsUpdate = true
      }
      if (done) this.wobbles.delete(id)
      else this.wobbles.set(id, t)
    }
  }

  /** Reinicio de partida: todos los props como al generar la isla. */
  reset() {
    this.wobbles.clear()
    this.berries.fill(BERRIES_PER_BUSH)
    this.destroyed.fill(0)
    for (const instances of this.instances) {
      for (const { mesh, index, base, lod } of instances) if (lod === undefined) mesh.setMatrixAt(index, base)
    }
    for (const mesh of this.allMeshes) mesh.instanceMatrix.needsUpdate = true
    this.packModels()
  }

  /** Los props como dice un estado completo (al entrar en una sala o volver de la pausa en red), sin animar. */
  sync(props: readonly Pick<PropData, 'id' | 'kind' | 'hp' | 'alive'>[]) {
    this.reset()
    for (const { id, kind, hp, alive } of props) {
      if (!alive) this.destroy(id)
      else if (PROP_DEFS[kind].harvest && hp !== this.berries[id]) this.setBerries(id, hp)
    }
  }

  /** Libera las instancias (las geometrías y los materiales son compartidos y se quedan). */
  dispose() {
    for (const mesh of [...this.allMeshes, ...this.modelMeshes]) mesh.dispose()
    for (const material of this.modelMaterials) material.dispose()
  }

  /**
   * Hace temblar el prop `id`. Los golpes que le quitan vida llegan por `propHit`; Game lo llama además con los
   * que no le hacen nada (sin la herramienta que pide), que no tienen evento propio.
   */
  wobble(id: number) {
    if (!this.destroyed[id]) this.wobbles.set(id, 0)
  }

  private destroy(id: number) {
    // Cancelar la animación antes de ocultar: si no, restauraría la escala y el prop "reviviría".
    this.wobbles.delete(id)
    this.destroyed[id] = 1
    for (const { mesh, index, lod } of this.instances[id]) {
      if (lod !== undefined) continue
      mesh.setMatrixAt(index, HIDDEN)
      mesh.instanceMatrix.needsUpdate = true
    }
    // El de los modelos deja de dibujarse.
    if (this.modelGroups.length) this.packModels()
  }

  /** Deja `count` bayas visibles; solo toca las que cambian. */
  private setBerries(id: number, count: number) {
    const before = this.berries[id]
    this.berries[id] = count
    for (const instance of this.instances[id]) {
      const { berry, mesh, index, base } = instance
      if (berry === undefined || berry < Math.min(before, count) || berry >= Math.max(before, count)) continue
      mesh.setMatrixAt(index, berry < count ? base : HIDDEN)
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

/** Meshes que definen la isla original para computeWorldHash (los arbustos van aparte). */
export const islandMeshes = ({ meshes }: PropView) => [meshes.trunks, meshes.foliage, meshes.rocks]
