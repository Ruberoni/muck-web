import { describe, expect, it } from 'vitest'
import { ITEMS, type ItemId } from '../sim/content/items'
import { ICONS } from './icons'

describe('iconos de items', () => {
  it('todo item del catálogo tiene icono', () => {
    for (const id of Object.keys(ITEMS) as ItemId[]) expect(ICONS[id], id).toBeTruthy()
  })
})
