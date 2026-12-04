import { describe, expect, it } from 'vitest'
import { pickIsland } from './islands'
import { generatePropPlacements } from './props'
import { DEFAULT_ISLAND } from './world/island'

const fnv = (text: string) => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16)
}

const hashOf = (seedIsland: Parameters<typeof generatePropPlacements>[0]) =>
  fnv(
    JSON.stringify(
      generatePropPlacements(seedIsland).map((p) => [p.kind, p.x, p.y, p.z, p.radius, p.rotX, p.rotY, p.scaleX, p.scaleY, p.scaleZ]),
    ),
  )

describe('huella de la generación de props', () => {
  it('los seeds actuales siguen dando exactamente la misma isla', () => {
    // Si cambia la generación, estos hashes cambian: es la red que protege las partidas y las salas existentes.
    expect(hashOf(DEFAULT_ISLAND)).toBe('15bbb533')
    expect(hashOf(pickIsland(1234))).toBe('87df0d23')
    expect(hashOf(pickIsland(999))).toBe('8a2f02b6')
  })
})
