// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Inventory } from '../sim/inventory'
import { InventoryScreen } from './inventoryScreen'

let screen: InventoryScreen | null = null

afterEach(() => {
  screen?.setOpen(false)
  document.body.replaceChildren()
  screen = null
})

describe('foco del inventario con mando', () => {
  it('al abrir enfoca el primer elemento, avanza con el D-pad y vuelve al principio', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    screen = new InventoryScreen(container)
    screen.setInventory(new Inventory())
    screen.setOpen(true)

    const first = document.activeElement as HTMLElement
    expect(first?.dataset.focus).toBe('')
    screen.focusStep(1)
    expect(document.activeElement).not.toBe(first)
    screen.focusStep(-1)
    expect(document.activeElement).toBe(first)
  })

  it('activar el foco dispara el clic del elemento', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    screen = new InventoryScreen(container)
    screen.setInventory(new Inventory())
    screen.setOpen(true)
    let clicked = 0
    const active = document.activeElement as HTMLElement
    active.addEventListener('click', () => clicked++)
    screen.activateFocused()
    expect(clicked).toBe(1)
  })
})
