import type { Biomes } from '../sim/world/biomes'
import { ROCK_LEVEL, SAND_LEVEL, WATER_LEVEL } from '../sim/world/terrain'

export type Rgb = [number, number, number]

export const DEEP: Rgb = [38, 98, 150]
const SHALLOW: Rgb = [92, 170, 205]
const SAND: Rgb = [232, 208, 146]
// Pradera: verde vivo, con manchas de musgo y de setas.
const MEADOW_LOW: Rgb = [134, 196, 82]
const MEADOW_HIGH: Rgb = [104, 178, 66]
const MOSS: Rgb = [82, 122, 56]
const MUSHROOM: Rgb = [88, 58, 138]
// El verde y el violeta del césped de KayKit: tiñen el suelo de las manchas densas para que no asomen huecos.
const LUSH: Rgb = [96, 172, 50]
const FOREST_LUSH: Rgb = [126, 90, 164]
// Bosque de hongos: violeta apagado, para que no se confunda con la pradera.
const FOREST_LOW: Rgb = [100, 80, 128]
const FOREST_HIGH: Rgb = [70, 56, 100]
const MOUNTAIN: Rgb = [128, 128, 112]
const ROCK: Rgb = [144, 138, 122]
const SHALLOW_DEPTH = 3
/** Anchura de la mezcla de colores a cada lado de la frontera: en unidades de `forestness` y en metros de altura. */
const FOREST_BLEND = 0.08
const MOUNTAIN_BLEND = 0.6
/** Metros por encima de la arena en los que el suelo pasa de arena a hierba, para que la orilla no corte en seco. */
const SAND_FADE = 1.1

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = Math.min(1, Math.max(0, t))
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

const clamp255 = (c: number) => Math.min(255, Math.max(0, c))

/** Ruido de valor barato y determinista: sirve igual en la malla, el minimapa y las pruebas. */
function lattice(x: number, z: number) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function valueNoise(x: number, z: number) {
  const xi = Math.floor(x)
  const zi = Math.floor(z)
  const fx = x - xi
  const fz = z - zi
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = lattice(xi, zi)
  const b = lattice(xi + 1, zi)
  const c = lattice(xi, zi + 1)
  const d = lattice(xi + 1, zi + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}

/** Cuánto hay de bosque y de montaña en (x, z), de 0 a 1: pasan de un bioma a otro poco a poco, sin un corte. */
export function biomeBlend(island: Biomes, x: number, z: number, h: number) {
  return {
    forest: smoothstep(-FOREST_BLEND, FOREST_BLEND, island.forestness(x, z)),
    mountain: smoothstep(-MOUNTAIN_BLEND, MOUNTAIN_BLEND, island.mountainness(x, z, h)),
  }
}

/** Manchas de pradera densa: 0 fuera y 1 en el núcleo. La misma máscara para el suelo y para repartir el césped. */
export function denseGrass(x: number, z: number) {
  return smoothstep(0.55, 0.74, valueNoise(x * 0.019 + 41.7, z * 0.019 - 17.3))
}

/** Manchas de cubierta morada dentro del bosque: 0 fuera y 1 en el centro de cada mancha. */
export function purpleCover(x: number, z: number) {
  return smoothstep(0.52, 0.7, valueNoise(x * 0.028 - 9.1, z * 0.028 + 33.7))
}

/** Color del suelo a la altura `h`: el mismo en la malla de la isla y en el minimapa. */
export function terrainColor(h: number, steep: boolean, { forest, mountain } = { forest: 0, mountain: 0 }): Rgb {
  if (h < WATER_LEVEL) return mix(SHALLOW, DEEP, (WATER_LEVEL - h) / SHALLOW_DEPTH)
  if (h < SAND_LEVEL) return SAND
  if (steep || h > ROCK_LEVEL) return ROCK
  const t = (h - SAND_LEVEL) / (ROCK_LEVEL - SAND_LEVEL)
  return mix(mix(mix(MEADOW_LOW, MEADOW_HIGH, t), mix(FOREST_LOW, FOREST_HIGH, t), forest), MOUNTAIN, mountain)
}

/**
 * El color del suelo en un punto concreto de la isla: el de `terrainColor` más las variaciones que rompen el color
 * plano (manchas de musgo y de setas en la pradera, grano fino en todo) y una orilla que se funde con la hierba.
 * Es la misma función para la malla del mundo y para el minimapa.
 */
export function terrainColorAt(island: Biomes, x: number, z: number, h: number, steep: boolean): Rgb {
  if (h < WATER_LEVEL) return terrainColor(h, steep)

  const blend = biomeBlend(island, x, z, h)
  let base: Rgb
  if (h < SAND_LEVEL + SAND_FADE) {
    const t = smoothstep(SAND_LEVEL, SAND_LEVEL + SAND_FADE, h)
    base = mix(SAND, terrainColor(SAND_LEVEL + SAND_FADE, steep, blend), t)
  } else {
    base = terrainColor(h, steep, blend)
  }

  // Dos escalas: manchas grandes de 20 m y un grano fino que quita el aspecto de color único.
  const broad = valueNoise(x * 0.055 + 7.3, z * 0.055 - 2.1) - 0.5
  const grain = valueNoise(x * 0.21 - 4.7, z * 0.21 + 9.4) - 0.5
  const k = 1 + broad * 0.14 + grain * 0.06
  let c: Rgb = [base[0] * k, base[1] * k, base[2] * k]

  // Pradera densa: el suelo toma el verde del césped que la cubre, para que no se vean huecos entre matas.
  if (h > SAND_LEVEL + 0.3 && !steep && blend.mountain < 0.5) {
    c = mix(c, LUSH, denseGrass(x, z) * 0.45 * (1 - blend.forest))
  }

  // En la pradera, alguna mancha violeta que anuncia el bosque de hongos.
  if (h > SAND_LEVEL + 0.3 && !steep && blend.forest < 0.4 && blend.mountain < 0.4) {
    const patch = smoothstep(0.56, 0.82, valueNoise(x * 0.085 - 13.1, z * 0.085 + 5.6))
    c = mix(c, MUSHROOM, patch * (1 - blend.forest / 0.4) * 0.72)
  }
  // Musgo: manchas más verdes y oscuras, sobre todo cerca del bosque.
  if (h > SAND_LEVEL + 0.3 && !steep && blend.mountain < 0.5) {
    const moss = smoothstep(0.6, 0.85, valueNoise(x * 0.13 + 21.7, z * 0.13 - 8.2))
    c = mix(c, MOSS, moss * (0.18 + blend.forest * 0.22))
  }
  // Manchas de cubierta morada: el suelo se aclara un poco donde crece.
  if (h > SAND_LEVEL + 0.3 && !steep && blend.forest > 0.2 && blend.mountain < 0.6) {
    c = mix(c, FOREST_LUSH, purpleCover(x, z) * blend.forest * 0.34)
  }

  return [clamp255(c[0]), clamp255(c[1]), clamp255(c[2])]
}
