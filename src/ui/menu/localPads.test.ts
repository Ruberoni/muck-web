import { describe, expect, it } from 'vitest'
import { assignLocalPads } from './localPads'

describe('reparto de mandos en la sala local', () => {
  it('al conectar el cuarto mando se lo da a P1, sin repetir el de P2', () => {
    // 4 jugadores con 3 mandos: P1 juega con teclado y ratón; P2–P4 llevan 0, 1 y 2.
    expect(assignLocalPads([null, null, null, null], [0, 1, 2], 4, true)).toEqual([null, 0, 1, 2])
    expect(assignLocalPads([null, 0, 1, 2], [0, 1, 2], 4, true)).toEqual([null, 0, 1, 2])

    // El cuarto mando (índice 3) pasa a P1; nadie comparte mando.
    expect(assignLocalPads([null, 0, 1, 2], [0, 1, 2, 3], 4, true)).toEqual([3, 0, 1, 2])
  })

  it('es estable al volver a repartir con los mismos mandos', () => {
    const once = assignLocalPads([null, 0, 1, 2], [0, 1, 2, 3], 4, true)
    expect(assignLocalPads(once, [0, 1, 2, 3], 4, true)).toEqual(once)
  })

  it('con menos mandos que jugadores, P1 vuelve a teclado y ratón', () => {
    expect(assignLocalPads([3, 0, 1, 2], [0, 1, 2], 4, true)).toEqual([null, 0, 1, 2])
  })

  it('libera el mando de un jugador desconectado y no pisa el de los demás', () => {
    // P2 perdió el mando 2 (índice 1) y el 3 pasa a ocupar el hueco libre.
    expect(assignLocalPads([3, 1, 2, 0], [0, 2, 3], 4, true)).toEqual([null, 3, 2, 0])
  })

  it('repara el reparto repetido que dejaba un mando en dos jugadores', () => {
    expect(assignLocalPads([0, 0, 1, null], [0, 1, 2, 3], 4, true)).toEqual([2, 0, 1, 3])
  })

  it('los jugadores inactivos no reservan mando', () => {
    // Con 2 jugadores, los huecos de P3 y P4 se liberan para que P1 pueda usar un mando.
    expect(assignLocalPads([null, 0, 1, 2], [0, 1], 2, true)).toEqual([1, 0, null, null])
  })

  it('respeta el mando elegido a mano por P1 y no lo duplica', () => {
    expect(assignLocalPads([2, 0, null, null], [0, 1, 2, 3], 3, false)).toEqual([2, 0, 1, null])
  })
})
