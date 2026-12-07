import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { generatePropPlacements } from '../sim/props'
import { DEFAULT_ISLAND } from '../sim/world/island'
import { heightAt, WATER_LEVEL } from '../sim/world/terrain'
import { denseGrass, purpleCover } from '../world/ground'
import { DECOR_MODELS, DecorView, decorRadius, scatterDecor } from './DecorView'

const placements = generatePropPlacements()

describe('decoración', () => {
  it('sale igual cada vez, fuera del agua y no encima de los props', () => {
    const items = scatterDecor(placements).flat(2)
    expect(items.length).toBeGreaterThan(2000)
    expect(scatterDecor(placements).flat(2).map((i) => [i.x, i.z])).toEqual(items.map((i) => [i.x, i.z]))
    for (const { x, z } of items) {
      expect(heightAt(x, z)).toBeGreaterThan(WATER_LEVEL)
      expect(placements.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius)).toBe(false)
    }
  })

  it('usa las matas nuevas de césped y la cubierta morada', () => {
    expect(DECOR_MODELS).toEqual(expect.arrayContaining(['grass_2d', 'grass_2a', 'grass_2c', 'forest_cover']))
    expect(DECOR_MODELS).not.toEqual(expect.arrayContaining(['grass_0']))
  })

  it('llena solo las manchas densas y reparte la cubierta morada por el bosque', () => {
    const [, dense, cover] = scatterDecor(placements)
    expect(dense.flat().length).toBeGreaterThan(1000)
    expect(cover.flat().length).toBeGreaterThan(500)
    for (const { x, z } of dense.flat()) expect(denseGrass(x, z)).toBeGreaterThan(0)
    for (const { x, z } of cover.flat()) {
      expect(purpleCover(x, z)).toBeGreaterThan(0)
      expect(DEFAULT_ISLAND.biomeAt(x, z)).toBe('forest')
    }
  })

  it('solo se dibuja lo que queda cerca de la cámara', () => {
    const models = new Map(DECOR_MODELS.map((name) => [name, new THREE.BoxGeometry()]))
    const view = new DecorView(models, placements)
    const layers = scatterDecor(placements)
    const near = (x: number, z: number) =>
      layers.reduce(
        (sum, byModel, d) => sum + byModel.flat().filter((i) => Math.hypot(i.x - x, i.z - z) <= decorRadius(d)).length,
        0,
      )
    view.update({ x: 0, z: 0 })
    expect(view.drawn).toBe(near(0, 0))
    expect(view.drawn).toBeLessThan(layers.flat(2).length)
    // Moverse un poco no lo recalcula; algo más, sí.
    view.update({ x: 1, z: 0 })
    expect(view.drawn).toBe(near(0, 0))
    view.update({ x: 40, z: 0 })
    expect(view.drawn).toBe(near(40, 0))
    // Con varias cámaras se dibuja lo que ve cualquiera de ellas, sin duplicar lo que está cerca de dos.
    const union = (points: { x: number; z: number }[]) =>
      layers.reduce(
        (sum, byModel, d) =>
          sum + byModel.flat().filter((i) => points.some((p) => Math.hypot(i.x - p.x, i.z - p.z) <= decorRadius(d))).length,
        0,
      )
    const players = [{ x: 0, z: 0 }, { x: 40, z: 0 }]
    view.update(players)
    expect(view.drawn).toBe(union(players))
    expect(view.drawn).toBeGreaterThan(near(40, 0))
    view.dispose()
  })
})
