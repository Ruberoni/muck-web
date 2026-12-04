import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_ISLAND } from '../sim/world/island'
import { terrainColorAt } from './ground'
import { createTerrain } from './terrain'

describe('malla del terreno', () => {
  it('comparte vértices y usa normales suaves: sin facetas ni colores por triángulo', () => {
    const mesh = createTerrain(DEFAULT_ISLAND)
    const geometry = mesh.geometry
    const position = geometry.getAttribute('position')
    expect(geometry.index).not.toBeNull()
    expect(geometry.getAttribute('color').count).toBe(position.count)
    expect((mesh.material as THREE.MeshStandardMaterial).flatShading).toBe(false)
    expect((mesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(true)
  })

  it('varía el color del mismo bioma de un sitio a otro', () => {
    const meadow = { forestness: () => -1, mountainness: () => -1, biomeAt: () => 'meadow' as const }
    const a = terrainColorAt(meadow, 5, 5, 4, false)
    const b = terrainColorAt(meadow, 14, 5, 4, false)
    expect(a).not.toEqual(b)
    for (const c of [a, b]) {
      for (const v of c) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(255)
      }
    }
  })
})
