import { describe, expect, it } from 'vitest'
import { BIOME_FLORA } from '../world/biomes'
import { PROP_COUNTS, PROP_DEFS, PROP_ORDER, PROPS, SPAWN_PROPS } from './props'

describe('catálogo de recursos', () => {
  it('el orden incluye todos los recursos y los de aparición son los primeros', () => {
    expect(new Set(PROP_ORDER)).toEqual(new Set(Object.keys(PROPS)))
    expect(SPAWN_PROPS).toEqual(PROP_ORDER.slice(0, 3))
  })

  it('los mapas derivados coinciden con el catálogo', () => {
    for (const kind of PROP_ORDER) {
      expect(PROP_DEFS[kind].name).toBe(PROPS[kind].name)
      expect(PROP_DEFS[kind].drop).toEqual(PROPS[kind].drop)
      expect(PROP_COUNTS[kind]).toBe(PROPS[kind].count)
      expect(BIOME_FLORA[kind]).toEqual(PROPS[kind].biomes)
    }
  })

  it('cada recurso tiene forma y sitio de generación', () => {
    for (const kind of PROP_ORDER) {
      expect(PROPS[kind].shape.kind).toMatch(/tree|rock/)
      expect(PROPS[kind].count).toBeGreaterThan(0)
      expect(PROPS[kind].salt).not.toBe(0)
    }
  })
})
