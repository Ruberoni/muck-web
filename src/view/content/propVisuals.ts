import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BERRIES_PER_BUSH } from '../../sim/tuning'
import {
  BUSH_LIFT,
  BUSH_RADIUS,
  BUSH_SQUASH,
  FOLIAGE_BASE,
  FOLIAGE_HEIGHT,
  FOLIAGE_RADIUS,
  FOLIAGE_SIDES,
  HERB_LIFT,
  HERB_RADIUS,
  HERB_SQUASH,
  ROCK_RADIUS,
  TRUNK_BOTTOM_RADIUS,
  TRUNK_HEIGHT,
  TRUNK_SIDES,
  TRUNK_TOP_RADIUS,
  type PropKind,
} from '../../sim/props'

// Las geometrías son por familia (abedul y pino oscuro tienen la forma del árbol y las menas la de la roca) y los
// materiales por tipo. sim/aim.ts construye las hitboxes de cada familia con las mismas caras (salvo las bayas, la flor
// de la hierba y los cristales de las menas, que son adorno): una geometría nueva tiene que llevarse también allí.
const trunkGeometry = new THREE.CylinderGeometry(TRUNK_TOP_RADIUS, TRUNK_BOTTOM_RADIUS, TRUNK_HEIGHT, TRUNK_SIDES).translate(0, TRUNK_HEIGHT / 2, 0)
const foliageGeometry = new THREE.ConeGeometry(FOLIAGE_RADIUS, FOLIAGE_HEIGHT, FOLIAGE_SIDES).translate(0, FOLIAGE_BASE + FOLIAGE_HEIGHT / 2, 0)
const rockGeometry = new THREE.IcosahedronGeometry(ROCK_RADIUS, 0)
const bushGeometry = new THREE.IcosahedronGeometry(BUSH_RADIUS, 0).scale(1, BUSH_SQUASH, 1).translate(0, BUSH_LIFT, 0)
// Bayas repartidas por la mitad superior del arbusto. Una geometría (y un InstancedMesh) por posición:
// así cada baya se oculta por separado y comparte la matriz del arbusto (el wobble las mueve juntas).
const berryGeometries = [
  [0.55, 0.75, 0.15],
  [-0.4, 0.8, 0.4],
  [0.1, 0.95, -0.5],
  [-0.5, 0.6, -0.25],
  [0.3, 0.55, 0.6],
  [0.05, 1.0, 0.1],
].map(([x, y, z]) => new THREE.IcosahedronGeometry(0.09, 0).translate(x, y, z))
if (berryGeometries.length !== BERRIES_PER_BUSH) throw new Error('Una posición por baya')

const herbGeometry = new THREE.IcosahedronGeometry(HERB_RADIUS, 0).scale(1, HERB_SQUASH, 1).translate(0, HERB_LIFT, 0)
const flowerGeometry = mergeGeometries(
  [
    [0, 0.37, 0],
    [0.11, 0.3, 0.05],
    [-0.09, 0.31, -0.07],
  ].map(([x, y, z]) => new THREE.IcosahedronGeometry(0.075, 0).translate(x, y, z)),
)

const BIRCH_ROWS = 12
/**
 * El tronco del árbol partido en franjas de altura (la misma superficie: cada cara es un trapecio plano) y con las
 * marcas oscuras del abedul en los colores de los vértices.
 */
function birchTrunkGeometry() {
  const geometry = new THREE.CylinderGeometry(TRUNK_TOP_RADIUS, TRUNK_BOTTOM_RADIUS, TRUNK_HEIGHT, TRUNK_SIDES, BIRCH_ROWS)
    .translate(0, TRUNK_HEIGHT / 2, 0)
    .toNonIndexed()
  const position = geometry.getAttribute('position')
  const colors = new Float32Array(position.count * 3)
  const bark = new THREE.Color('#ece8dc')
  const mark = new THREE.Color('#2f2c28')
  for (let v = 0; v < position.count; v += 3) {
    let cx = 0
    let cy = 0
    let cz = 0
    for (let k = 0; k < 3; k++) {
      cx += position.getX(v + k) / 3
      cy += position.getY(v + k) / 3
      cz += position.getZ(v + k) / 3
    }
    const row = Math.floor((cy / TRUNK_HEIGHT) * BIRCH_ROWS)
    // CylinderGeometry pone el ángulo θ en x = sin θ, z = cos θ: así las dos mitades de cada cara caen en el mismo lado.
    const theta = (Math.atan2(cx, cz) + Math.PI * 2) % (Math.PI * 2)
    const side = Math.floor((theta / (Math.PI * 2)) * TRUNK_SIDES)
    // Las tapas (sus tres vértices a la misma altura) quedan claras; en el resto, unas pocas caras oscuras sin patrón a la vista.
    const y0 = position.getY(v)
    const isCap = Math.abs(position.getY(v + 1) - y0) < 1e-6 && Math.abs(position.getY(v + 2) - y0) < 1e-6
    const color = !isCap && (row * 5 + side * 2) % 7 === 0 ? mark : bark
    for (let k = 0; k < 3; k++) color.toArray(colors, (v + k) * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

/** Cristales que asoman de la mena (sobre el icosaedro de radio 1, en la mitad de arriba). Adorno: sin hitbox. */
function crystalGeometry() {
  const spots = [
    [0.55, 0.62, 0.2],
    [-0.5, 0.55, 0.45],
    [0.05, 0.85, -0.45],
    [-0.35, 0.4, -0.75],
    [0.7, 0.3, -0.45],
  ]
  return mergeGeometries(
    spots.map(([x, y, z]) => {
      const d = new THREE.Vector3(x, y, z).normalize()
      return new THREE.OctahedronGeometry(0.16, 0).scale(0.8, 1.4, 0.8).translate(d.x * 0.92, d.y * 0.92, d.z * 0.92)
    }),
  )
}

const crystals = crystalGeometry()

const material = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra })

const berryMaterial = material('#c2304a')

export interface PropPart {
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

/** Piezas de cada tipo: un InstancedMesh por pieza y tipo. */
export const PROP_PARTS: Record<PropKind, PropPart[]> = {
  tree: [
    { geometry: trunkGeometry, material: material('#7a5230') },
    { geometry: foliageGeometry, material: material('#2f6f2e') },
  ],
  birch: [
    { geometry: birchTrunkGeometry(), material: material('#ffffff', { vertexColors: true }) },
    { geometry: foliageGeometry, material: material('#7fae45') },
  ],
  darkpine: [
    { geometry: trunkGeometry, material: material('#4a3626') },
    { geometry: foliageGeometry, material: material('#1b3a24') },
  ],
  // Sin hojas: la copa de siempre, del color de las ramas secas, hasta que llega su modelo.
  deadtree: [
    { geometry: trunkGeometry, material: material('#8a7a68') },
    { geometry: foliageGeometry, material: material('#6b5c4b') },
  ],
  rock: [{ geometry: rockGeometry, material: material('#9a978a') }],
  iron_ore: [
    { geometry: rockGeometry, material: material('#7b7268') },
    { geometry: crystals, material: material('#c8743a', { metalness: 0.4, roughness: 0.5 }) },
  ],
  mithril_ore: [
    { geometry: rockGeometry, material: material('#6c7080') },
    { geometry: crystals, material: material('#4fb3f0', { metalness: 0.4, roughness: 0.4, emissive: '#123c5c' }) },
  ],
  coal_ore: [
    { geometry: rockGeometry, material: material('#6f6c68') },
    { geometry: crystals, material: material('#1c1b1a', { roughness: 0.35 }) },
  ],
  crystal_ore: [
    { geometry: rockGeometry, material: material('#6c7080') },
    { geometry: crystals, material: material('#7ff0ff', { roughness: 0.15, emissive: '#2a9fb0' }) },
  ],
  bush: [{ geometry: bushGeometry, material: material('#3d7d35') }, ...berryGeometries.map((geometry) => ({ geometry, material: berryMaterial }))],
  healing_herb: [{ geometry: herbGeometry, material: material('#57a85a') }, { geometry: flowerGeometry, material: material('#f2a6d8', { emissive: '#5c2450' }) }],
  // Verde claro con hojas azuladas: se distingue de la hierba curativa de lejos.
  mint: [{ geometry: herbGeometry, material: material('#7fd18a') }, { geometry: flowerGeometry, material: material('#bff2ff', { emissive: '#1f5560' }) }],
}

/**
 * Las piezas de los modelos (`nature.ts`) que sustituyen a las de cada tipo, por variante: `{v}` es su número. Van en el
 * orden de PARTS y con sus materiales; lo que se recoge (las bayas) sigue siendo lo de siempre. Lo que no está aquí (la
 * hierba curativa) no cambia.
 */
export const PROP_MODELS: Partial<Record<PropKind, { pieces: string[]; variants: number }>> = {
  tree: { pieces: ['tree_trunk_{v}', 'tree_leaves_{v}'], variants: 2 },
  birch: { pieces: ['birch_trunk_{v}', 'tree_leaves_{v}'], variants: 2 },
  darkpine: { pieces: ['pine_trunk_{v}', 'pine_leaves_{v}'], variants: 2 },
  rock: { pieces: ['rock_{v}'], variants: 3 },
  iron_ore: { pieces: ['rock_{v}', 'crystals_{v}'], variants: 3 },
  mithril_ore: { pieces: ['rock_{v}', 'crystals_{v}'], variants: 3 },
  coal_ore: { pieces: ['rock_{v}', 'crystals_{v}'], variants: 3 },
  crystal_ore: { pieces: ['rock_{v}', 'crystals_{v}'], variants: 3 },
  bush: { pieces: ['bush_{v}'], variants: 3 },
  deadtree: { pieces: ['dead_tree_{v}'], variants: 3 },
}
/** Las piezas de los modelos que usan los props, de todas sus variantes (scripts/nature.test.ts mira que estén). */
export const MODEL_PIECES: readonly string[] = Object.values(PROP_MODELS).flatMap(({ pieces, variants }) =>
  pieces.flatMap((piece) => [...Array(variants).keys()].map((v) => piece.replace('{v}', String(v)))),
)
