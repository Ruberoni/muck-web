import * as THREE from 'three'
import { SpatialGrid, type Collider } from '../sim/collision'
import type { PropPlacement } from '../sim/props'
import { mulberry32 } from '../sim/random'
import type { Biome } from '../sim/world/biomes'
import { DEFAULT_ISLAND, type Island } from '../sim/world/island'
import { MAX_SLOPE, ROCK_LEVEL, WATER_LEVEL, WORLD_SIZE } from '../sim/world/terrain'
import { denseGrass, purpleCover } from '../world/ground'
import type { NatureModels } from './nature'

/** Hasta dónde se dibuja la decoración alrededor de la cámara: más allá no se distingue y solo costaría. */
export const DECOR_RADIUS = 40
/** Cuánto tiene que moverse la cámara para volver a elegir qué se dibuja. */
const DECOR_STEP = 4
/** Siempre la misma: la decoración no es de la partida y sale igual en todos los clientes. */
const DECOR_SEED = 0x5eed
/** Lo que deja libre alrededor de cada prop. */
const PROP_GAP = 0.3

interface DecorDef {
  models: string[]
  /** Peso relativo de cada modelo; por defecto, el mismo para todos. */
  weights?: number[]
  /** Matas en una isla de WORLD_SIZE (dispersión uniforme). */
  count?: number
  /** Lado de la celda, en metros, para repartir por rejilla (una mata como mucho por celda). */
  step?: number
  /** En la rejilla, cuánto se acepta en (x, z): 0 fuera de la zona y 1 en el núcleo. */
  zone?: (x: number, z: number) => number
  /** Cuánto sale en cada bioma, de 0 a 1. */
  biomes: Partial<Record<Biome, number>>
  scale: [number, number]
  /** Altura del modelo: la usa el viento para mecer solo la punta. */
  wind?: number
  /** Radio propio de dibujo; si no, DECOR_RADIUS. */
  radius?: number
  /** Deja sitio a la cubierta morada en sus manchas del bosque (el césped verde no la tapa). */
  avoidPurple?: boolean
}

const DECOR: DecorDef[] = [
  // El césped normal, más ralo en el bosque que antes para que la cubierta morada no lo tape (D al 80 %, A y C para variar).
  { models: ['grass_2d', 'grass_2a', 'grass_2c'], weights: [0.8, 0.1, 0.1], count: 3200, biomes: { meadow: 1, forest: 0.3, mountain: 0.15 }, scale: [0.8, 1.3], wind: 0.5, avoidPurple: true },
  // Praderas llenas: una rejilla de matas verdes sobre las manchas de denseGrass, con claros densos también en el bosque.
  { models: ['grass_2d', 'grass_2a', 'grass_2c'], weights: [0.8, 0.1, 0.1], step: 1, zone: denseGrass, biomes: { meadow: 1, forest: 0.7, mountain: 0.1 }, scale: [0.9, 1.4], wind: 0.5, radius: 36, avoidPurple: true },
  // Cubierta morada y baja del bosque: solo en sus manchas, nunca en todo el bosque, y bien tupida dentro de ellas.
  { models: ['forest_cover'], step: 0.85, zone: purpleCover, biomes: { forest: 1 }, scale: [0.85, 1.25], wind: 0.3, radius: 36 },
  { models: ['flower_0', 'flower_1', 'flower_2'], count: 420, biomes: { meadow: 1, forest: 0.15 }, scale: [0.8, 1.3] },
  { models: ['mushroom_0', 'mushroom_1'], count: 260, biomes: { forest: 1, meadow: 0.07 }, scale: [0.7, 1.3] },
  { models: ['pebble_0', 'pebble_1', 'pebble_2', 'pebble_3'], count: 360, biomes: { beach: 1, mountain: 0.9, meadow: 0.12, forest: 0.1 }, scale: [0.6, 1.2] },
]

/** Las piezas de los modelos que usa la decoración. */
export const DECOR_MODELS: readonly string[] = [...new Set(DECOR.flatMap((d) => d.models))]

/** Radio de dibujo de cada capa de decoración (para `update` y las pruebas). */
export const decorRadius = (d: number) => DECOR[d].radius ?? DECOR_RADIUS

/**
 * Material de la hierba: el mismo que el resto, con un vaivén barato en el vertex shader (sin física ni CPU por frame).
 * La amplitud va con la altura de la mata: la cubierta baja se mueve menos.
 */
function makeWindMaterial(height: number, wind: { value: number }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: 0.9 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        // La raíz no se mueve y la punta se mece: cada mata con su fase, según dónde esté.
        float sway = clamp(position.y / ${height.toFixed(2)}, 0.0, 1.0);
        sway *= sway;
        float phase = uTime * 1.7 + (instanceMatrix[3][0] + instanceMatrix[3][2]) * 0.35;
        transformed.x += sin(phase) * sway * ${(height * 0.15).toFixed(3)};
        transformed.z += cos(phase * 0.83) * sway * ${(height * 0.1).toFixed(3)};
      #endif`,
    )
  }
  // Cada altura (0.5 y 0.3) comparte programa entre todos sus instanced meshes.
  material.customProgramCacheKey = () => `decor-wind-${height}`
  return material
}

/** Una pieza de decoración: dónde está y su matriz. */
export interface DecorItem {
  x: number
  z: number
  matrix: THREE.Matrix4
}

/**
 * Dónde va la decoración de la isla, con una semilla fija: en su bioma, por encima del agua (la de colores, también de
 * la arena), sin pendientes fuertes ni encima de los props. Sin colisión ni nada en la simulación.
 *
 * Las capas con `step` se reparten por rejilla (praderas llenas y cubierta morada): así se concentran en sus manchas
 * sin generar miles de intentos por toda la isla.
 */
export function scatterDecor(placements: readonly PropPlacement[], island: Island = DEFAULT_ISLAND, seed = DECOR_SEED): DecorItem[][][] {
  const rng = mulberry32(seed)
  const props = new SpatialGrid<Collider>()
  for (const { x, z, radius } of placements) props.insert({ x, z, radius, alive: true })
  const dummy = new THREE.Object3D()
  // Lo mismo por metro cuadrado en cualquier isla.
  const area = (island.size / WORLD_SIZE) ** 2

  const pickModel = (def: DecorDef) => {
    if (def.weights?.length !== def.models.length) return Math.floor(rng() * def.models.length)
    let r = rng()
    for (let i = 0; i < def.weights.length; i++) {
      r -= def.weights[i]
      if (r < 0) return i
    }
    return def.models.length - 1
  }

  const place = (def: DecorDef, byModel: DecorItem[][], x: number, z: number) => {
    const y = island.heightAt(x, z)
    if (y < WATER_LEVEL + 0.1 || y > ROCK_LEVEL || island.slopeAt(x, z) > MAX_SLOPE) return false
    const biome = island.biomeAt(x, z, y)
    if (rng() >= (def.biomes[biome] ?? 0)) return false
    // En el corazón de una mancha morada queda poco césped verde: la cubierta se lee como tal, no entremezclada.
    if (def.avoidPurple && biome === 'forest') {
      const cover = purpleCover(x, z)
      if (cover > 0 && rng() < cover * 0.85) return false
    }
    if ([...props.query(x, z, PROP_GAP + props.maxRadius)].some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + PROP_GAP)) return false

    const model = pickModel(def)
    const s = def.scale[0] + rng() * (def.scale[1] - def.scale[0])
    dummy.position.set(x, y - 0.03, z)
    dummy.rotation.set(0, rng() * Math.PI * 2, 0)
    dummy.scale.setScalar(s)
    dummy.updateMatrix()
    byModel[model].push({ x, z, matrix: dummy.matrix.clone() })
    return true
  }

  return DECOR.map((def) => {
    const byModel: DecorItem[][] = def.models.map(() => [])
    if (def.step) {
      // Una celda por mata como mucho; la zona decide qué celdas se llenan y cuánto.
      const n = Math.ceil(island.size / def.step)
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const x = -island.size / 2 + (i + rng()) * def.step
          const z = -island.size / 2 + (j + rng()) * def.step
          const zone = def.zone?.(x, z) ?? 1
          if (zone <= 0 || rng() >= zone) continue
          place(def, byModel, x, z)
        }
      }
    } else {
      const count = Math.round((def.count ?? 0) * area)
      for (let tries = 0, placed = 0; placed < count && tries < count * 20; tries++) {
        const x = (rng() - 0.5) * island.size
        const z = (rng() - 0.5) * island.size
        if (place(def, byModel, x, z)) placed++
      }
    }
    return byModel
  })
}

/**
 * La decoración de la isla: césped, flores, setas y guijarros de los modelos de naturaleza. Solo se dibuja lo que queda
 * dentro del radio de su capa, sin sombras; un InstancedMesh por modelo.
 */
export class DecorView {
  readonly group = new THREE.Group()
  private meshes: { mesh: THREE.InstancedMesh; items: DecorItem[]; radius: number }[] = []
  private wind = { value: 0 }
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true })
  private windMaterials = new Map<number, THREE.MeshStandardMaterial>()
  private from: { x: number; z: number }[] | null = null

  constructor(models: NatureModels, placements: readonly PropPlacement[], island: Island = DEFAULT_ISLAND) {
    scatterDecor(placements, island).forEach((byModel, d) => {
      const def = DECOR[d]
      def.models.forEach((name, m) => {
        const geometry = models.get(name)
        const items = byModel[m]
        if (!geometry || !items.length) return
        const material = def.wind ? this.windMaterial(def.wind) : this.material
        const mesh = new THREE.InstancedMesh(geometry, material, items.length)
        mesh.count = 0
        mesh.receiveShadow = true
        // Cambia de sitio con la cámara: su esfera no sirve para descartarla.
        mesh.frustumCulled = false
        this.meshes.push({ mesh, items, radius: decorRadius(d) })
        this.group.add(mesh)
      })
    })
  }

  private windMaterial(height: number) {
    let material = this.windMaterials.get(height)
    if (!material) {
      material = makeWindMaterial(height, this.wind)
      this.windMaterials.set(height, material)
    }
    return material
  }

  /**
   * Por frame: lo que queda cerca de `camera` (o de cualquiera de las cámaras, en pantalla dividida), si alguna se
   * ha movido desde la última vez. `time` va en segundos.
   */
  update(camera: { x: number; z: number } | readonly { x: number; z: number }[], time = 0) {
    this.wind.value = time
    const points = Array.isArray(camera) ? camera : [camera]
    if (
      this.from &&
      this.from.length === points.length &&
      points.every((p, i) => Math.hypot(p.x - this.from![i]!.x, p.z - this.from![i]!.z) < DECOR_STEP)
    )
      return
    this.from = points.map((p) => ({ x: p.x, z: p.z }))
    for (const { mesh, items, radius } of this.meshes) {
      let n = 0
      for (const item of items) {
        let near = false
        for (const point of points) {
          if (Math.hypot(item.x - point.x, item.z - point.z) <= radius) {
            near = true
            break
          }
        }
        if (!near) continue
        mesh.setMatrixAt(n, item.matrix)
        n++
      }
      mesh.count = n
      // Sube solo las matrices que se dibujan: el búfer de una isla grande tiene miles de matas.
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, n * 16)
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  /** Cuántas piezas se dibujan ahora (para las pruebas). */
  get drawn() {
    return this.meshes.reduce((sum, { mesh }) => sum + mesh.count, 0)
  }

  dispose() {
    for (const { mesh } of this.meshes) mesh.dispose()
    this.material.dispose()
    for (const material of this.windMaterials.values()) material.dispose()
  }
}
