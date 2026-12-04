import { describe, expect, it } from 'vitest'
import { splitBands, splitRects, type ViewRect } from './splitLayout'

const SIZES: [number, number][] = [
  [1920, 1080],
  [1366, 768],
  [1280, 720],
  [1919, 1079],
  [801, 601],
]

const area = (r: ViewRect) => r.w * r.h
const overlaps = (a: ViewRect, b: ViewRect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const inside = (r: ViewRect, W: number, H: number) => r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H

describe('splitRects', () => {
  it('con un jugador ocupa toda la pantalla', () => {
    for (const [W, H] of SIZES) {
      expect(splitRects(1, W, H)).toEqual([{ x: 0, y: 0, w: W, h: H }])
      expect(splitRects(0, W, H)).toEqual([{ x: 0, y: 0, w: W, h: H }])
    }
  })

  it('con dos jugadores parte en dos mitades verticales sin huecos ni solapes', () => {
    for (const [W, H] of SIZES) {
      const rects = splitRects(2, W, H)
      expect(rects).toHaveLength(2)
      expect(rects[0]).toMatchObject({ x: 0, y: 0, h: H })
      expect(rects[1]).toMatchObject({ x: rects[0]!.w, y: 0, h: H })
      expect(rects[0]!.w + rects[1]!.w).toBe(W)
      expect(area(rects[0]!) + area(rects[1]!)).toBe(W * H)
      for (const r of rects) expect(inside(r, W, H)).toBe(true)
    }
  })

  it('con tres jugadores: dos arriba y uno abajo centrado, del mismo tamaño', () => {
    for (const [W, H] of SIZES) {
      const [left, right, bottom] = splitRects(3, W, H)
      expect(left).toBeDefined()
      expect(right).toBeDefined()
      expect(bottom).toBeDefined()
      // Dos arriba, uno al lado del otro.
      expect(left!.x).toBe(0)
      expect(right!.x).toBe(left!.x + left!.w)
      expect(left!.y).toBe(0)
      expect(right!.y).toBe(0)
      expect(left!.h).toBe(right!.h)
      expect(left!.w + right!.w).toBe(W)
      // La de abajo, centrada y del tamaño de una de arriba (con el píxel que pueda sobrar).
      expect(Math.abs(bottom!.x - (W - bottom!.x - bottom!.w))).toBeLessThanOrEqual(1)
      expect(Math.abs(bottom!.w - left!.w)).toBeLessThanOrEqual(1)
      expect(Math.abs(bottom!.h - left!.h)).toBeLessThanOrEqual(1)
      // Todo dentro de la pantalla, sin solapes.
      const rects = [left!, right!, bottom!]
      for (const r of rects) expect(inside(r, W, H)).toBe(true)
      expect(overlaps(left!, bottom!)).toBe(false)
      expect(overlaps(right!, bottom!)).toBe(false)
      expect(overlaps(left!, right!)).toBe(false)
      // Las bandas laterales existen y encajan con la vista inferior.
      const bands = splitBands(3, W, H)!
      expect(bands.left.x).toBe(0)
      expect(bands.left.y).toBe(bottom!.y)
      expect(bands.left.w).toBe(bottom!.x)
      expect(bands.right.x).toBe(bottom!.x + bottom!.w)
      expect(bands.right.w).toBe(W - bottom!.x - bottom!.w)
      expect(bands.left.h).toBe(bottom!.h)
      expect(bands.right.h).toBe(bottom!.h)
      expect(area(bands.left) + area(bands.right) + area(bottom!) + area(left!) + area(right!)).toBe(W * H)
    }
  })

  it('con cuatro jugadores reparte cuadrantes exactos', () => {
    for (const [W, H] of SIZES) {
      const rects = splitRects(4, W, H)
      expect(rects).toHaveLength(4)
      for (const r of rects) expect(inside(r, W, H)).toBe(true)
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) expect(overlaps(rects[i]!, rects[j]!)).toBe(false)
      }
      expect(rects.reduce((sum, r) => sum + area(r), 0)).toBe(W * H)
      expect(rects[0]).toMatchObject({ x: 0, y: 0 })
      expect(rects[1]!.x).toBe(rects[0]!.w)
      expect(rects[2]!.y).toBe(rects[0]!.h)
      expect(rects[3]).toMatchObject({ x: rects[1]!.x, y: rects[2]!.y })
    }
  })

  it('con 3 y 4 jugadores cada vista conserva el aspecto de la pantalla', () => {
    for (const [W, H] of SIZES) {
      const aspect = W / H
      for (const r of splitRects(3, W, H)) expect(r.w / r.h).toBeCloseTo(aspect, 1)
      for (const r of splitRects(4, W, H)) expect(r.w / r.h).toBeCloseTo(aspect, 1)
    }
  })

  it('con 2 jugadores cada vista es más estrecha que la pantalla', () => {
    const [left] = splitRects(2, 1920, 1080)
    expect(left!.w / left!.h).toBeCloseTo(1920 / 2 / 1080, 5)
  })

  it('no devuelve bandas si no son tres jugadores', () => {
    expect(splitBands(2, 1920, 1080)).toBeNull()
    expect(splitBands(4, 1920, 1080)).toBeNull()
  })
})
