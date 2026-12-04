import { describe, expect, it, vi } from 'vitest'
import { ENEMY_TYPES } from '../sim/constants'
import { ARENAS, arenaById, parseArenaMode, parseArenaQuery } from './catalog'

const query = (params: Record<string, string>) => new URLSearchParams(params)

describe('catálogo de la arena', () => {
  it('tiene una entrada por cada enemigo, sin repetir', () => {
    expect(new Set(ARENAS.map((arena) => arena.type))).toEqual(new Set(ENEMY_TYPES))
    expect(new Set(ARENAS.map((arena) => arena.id)).size).toBe(ARENAS.length)
  })

  it('cada enemigo tiene al menos un ataque manual y teclas distintas', () => {
    for (const arena of ARENAS) {
      expect(arena.attacks.length, arena.id).toBeGreaterThan(0)
      expect(new Set(arena.attacks.map((attack) => attack.code)).size, arena.id).toBe(arena.attacks.length)
    }
  })

  it('lee ?arena=<id> y ?modo=', () => {
    const selection = parseArenaQuery(query({ arena: 'giant', modo: 'vanilla' }))
    expect(selection?.arena.type).toBe('giant')
    expect(selection?.mode).toBe('vanilla')
    expect(selection?.source).toBe('arena')
  })

  it('sin modo, o con uno raro, es inmortal', () => {
    expect(parseArenaQuery(query({ arena: 'colossus' }))?.mode).toBe('inmortal')
    expect(parseArenaQuery(query({ arena: 'colossus', modo: 'otro' }))?.mode).toBe('inmortal')
    expect(parseArenaMode('VANILLA')).toBe('vanilla')
  })

  it('busca los ids sin distinguir mayúsculas ni separadores', () => {
    expect(arenaById('spearGoblin')?.type).toBe('spearGoblin')
    expect(arenaById('speargoblin')?.type).toBe('spearGoblin')
    expect(arenaById('spear-goblin')?.type).toBe('spearGoblin')
  })

  it('mantiene los ?muestra= antiguos como modo inmortal', () => {
    expect(parseArenaQuery(query({ muestra: 'lanzarrocas' }))).toMatchObject({ mode: 'inmortal', source: 'muestra' })
    expect(parseArenaQuery(query({ muestra: 'gigante' }))?.arena.type).toBe('giant')
    expect(parseArenaQuery(query({ muestra: 'guardian' }))?.arena.type).toBe('guardian')
  })

  it('sin arena ni muestra no monta nada y avisa de lo desconocido', () => {
    expect(parseArenaQuery(query({}))).toBeNull()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(parseArenaQuery(query({ arena: 'dragón' }))).toBeNull()
    expect(parseArenaQuery(query({ muestra: 'dragón' }))).toBeNull()
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})
