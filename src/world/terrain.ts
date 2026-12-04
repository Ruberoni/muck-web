import * as THREE from 'three'
import { ISLAND_SIZE, type Island } from '../sim/world/island'
import { WATER_LEVEL } from '../sim/world/terrain'
import { terrainColorAt } from './ground'

/** Metros por cuadro de la malla: más grande la isla, más cuadros. */
const SEGMENT_SIZE = 2.5

export function createTerrain(island: Island): THREE.Mesh {
  const segments = Math.round(island.size / SEGMENT_SIZE)
  // Indexada: los vértices se comparten entre triángulos, así las normales y los colores salen suaves (sin facetas).
  const geometry = new THREE.PlaneGeometry(island.size, island.size, segments, segments)
  // Rotar la geometría (no el mesh) para que cada vértice quede en (x, z) del mundo.
  geometry.rotateX(-Math.PI / 2)

  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    position.setY(i, island.heightAt(position.getX(i), position.getZ(i)))
  }
  geometry.computeVertexNormals()

  const normal = geometry.attributes.normal
  const colors = new Float32Array(position.count * 3)
  const color = new THREE.Color()

  for (let i = 0; i < position.count; i++) {
    const steep = normal.getY(i) < 0.8
    const [r, g, b] = terrainColorAt(island, position.getX(i), position.getZ(i), position.getY(i), steep)
    color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
    color.toArray(colors, i * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}

export function createWater(): THREE.Mesh {
  // Hasta el horizonte de la isla más grande.
  const geometry = new THREE.PlaneGeometry(ISLAND_SIZE * 4, ISLAND_SIZE * 4)
  geometry.rotateX(-Math.PI / 2)
  const material = new THREE.MeshStandardMaterial({
    color: '#3a8fc4',
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    roughness: 0.3,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.y = WATER_LEVEL
  return mesh
}
