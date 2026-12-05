import { describe, expect, it } from 'vitest'
import { PROP_ORDER } from '../../sim/content/props'
import { MODEL_PIECES, PROP_MODELS, PROP_PARTS } from './propVisuals'

describe('registro visual de recursos', () => {
  it('todo recurso tiene al menos una pieza visual', () => {
    for (const kind of PROP_ORDER) expect(PROP_PARTS[kind], kind).toBeDefined()
    for (const kind of PROP_ORDER) expect(PROP_PARTS[kind]!.length, kind).toBeGreaterThan(0)
  })

  it('las piezas de los modelos existen para todas sus variantes', () => {
    for (const [kind, def] of Object.entries(PROP_MODELS)) {
      for (const piece of def!.pieces) {
        for (let v = 0; v < def!.variants; v++) expect(MODEL_PIECES, `${kind}:${piece}`).toContain(piece.replace('{v}', String(v)))
      }
    }
  })
})
