import { equipSlotOf, noEquipment, type EquipSlot, type Equipped } from './equipment'
import { GROUND_TIME, ITEM_NAMES, KEY_ITEMS, type ItemId } from './content/items'
export { GROUND_TIME, ITEM_NAMES, KEY_ITEMS, type ItemId }

// Los tipos y los mapas de items viven en `content/items.ts`; aquí solo se reexportan.
// Casillas de la hotbar: una tecla numérica por casilla (1–9).
export const SLOT_COUNT = 9
/** Casillas del inventario: 0–8 son la hotbar y 9–26 la mochila. */
export const INVENTORY_SIZE = 27

/** Casilla a `steps` de `selected`, dando la vuelta al pasar de un extremo. */
export const cycleSlot = (selected: number, steps: number) => (((selected + steps) % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT

/** Todo el inventario como datos: casillas, recuentos y selección. */
export interface InventoryState {
  slots: (ItemId | null)[]
  counts: Partial<Record<ItemId, number>>
  selected: number
  /** Lo que lleva puesto (las partidas de antes no lo traen). */
  equipped?: Equipped
}

export class Inventory {
  private counts = new Map<ItemId, number>()
  /**
   * Casillas: un objeto nuevo ocupa la primera libre (la hotbar antes que la mochila) y la deja libre al llegar a 0.
   * Cada tipo es una sola pila sin límite.
   */
  readonly slots: (ItemId | null)[]
  /** Casilla de la hotbar elegida. */
  selected = 0
  /** Lo que lleva puesto: no ocupa casillas ni cuenta en `count`. */
  equipped: Equipped = noEquipment()
  private listeners: (() => void)[] = []

  /** `size` solo cambia en las pruebas, para llenarlo con pocos objetos. */
  constructor(size = INVENTORY_SIZE) {
    this.slots = Array(size).fill(null)
  }

  /** Cabe si ya ocupa una casilla o queda alguna libre. */
  canAdd(item: ItemId): boolean {
    return this.counts.has(item) || this.slots.includes(null)
  }

  /** Devuelve false (sin añadir nada) si la cantidad no es positiva o no queda casilla libre. */
  add(item: ItemId, amount: number): boolean {
    if (amount <= 0 || !this.canAdd(item)) return false
    if (!this.counts.has(item)) this.slots[this.slots.indexOf(null)] = item
    this.counts.set(item, this.count(item) + amount)
    this.emit()
    return true
  }

  /** Quita la cantidad entera o nada: devuelve false si no hay suficiente. */
  remove(item: ItemId, amount: number): boolean {
    if (amount <= 0 || !this.has(item, amount)) return false
    const left = this.count(item) - amount
    if (left > 0) {
      this.counts.set(item, left)
    } else {
      this.counts.delete(item)
      this.slots[this.slots.indexOf(item)] = null
    }
    this.emit()
    return true
  }

  clear() {
    this.counts.clear()
    this.slots.fill(null)
    this.selected = 0
    this.equipped = noEquipment()
    this.emit()
  }

  has(item: ItemId, amount = 1): boolean {
    return this.count(item) >= amount
  }

  count(item: ItemId): number {
    return this.counts.get(item) ?? 0
  }

  /** Intercambia dos casillas. Devuelve false (sin avisar) si alguna no existe o no cambia nada (la misma, o dos vacías). */
  move(from: number, to: number): boolean {
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < this.slots.length
    if (!valid(from) || !valid(to) || this.slots[from] === this.slots[to]) return false
    const item = this.slots[from]
    this.slots[from] = this.slots[to]
    this.slots[to] = item
    this.emit()
    return true
  }

  /**
   * Se pone lo de la casilla `index` en su hueco del equipo; lo que llevaba ahí vuelve al inventario (a esa misma
   * casilla, si se ha quedado vacía). Devuelve false, sin tocar nada, si no se pone o no hay sitio para lo que se quita.
   */
  equip(index: number): boolean {
    const item = this.slots[index]
    const slot = equipSlotOf(item)
    if (!item || !slot || this.equipped[slot] === item) return false
    const worn = this.equipped[slot]
    const last = this.count(item) === 1
    if (worn && !last && !this.canAdd(worn)) return false
    this.equipped[slot] = item
    if (last) {
      this.counts.delete(item)
      this.slots[index] = null
    } else this.counts.set(item, this.count(item) - 1)
    if (worn) {
      if (!this.counts.has(worn)) this.slots[last ? index : this.slots.indexOf(null)] = worn
      this.counts.set(worn, this.count(worn) + 1)
    }
    this.emit()
    return true
  }

  /** Se quita lo del hueco `slot` al inventario; false si no lleva nada o no cabe. */
  unequip(slot: EquipSlot): boolean {
    const worn = this.equipped[slot]
    if (!worn || !this.canAdd(worn)) return false
    this.equipped[slot] = null
    this.add(worn, 1)
    return true
  }

  select(index: number) {
    if (index < 0 || index >= Math.min(SLOT_COUNT, this.slots.length) || index === this.selected) return
    this.selected = index
    this.emit()
  }

  /** Mueve la selección `steps` casillas, dando la vuelta al pasar de un extremo. */
  cycle(steps: number) {
    this.select(cycleSlot(this.selected, steps))
  }

  /** Objeto de la casilla seleccionada; null si está vacía. */
  get selectedItem(): ItemId | null {
    return this.slots[this.selected]
  }

  onChange(listener: () => void) {
    this.listeners.push(listener)
  }

  toJSON(): Partial<Record<ItemId, number>> {
    return Object.fromEntries(this.counts)
  }

  save(): InventoryState {
    return { slots: [...this.slots], counts: this.toJSON(), selected: this.selected, equipped: { ...this.equipped } }
  }

  /** Solo avisa si el contenido cambia: el cliente en red copia el suyo del servidor 20 veces por segundo. */
  load(state: InventoryState) {
    const before = this.key()
    this.counts = new Map(Object.entries(state.counts) as [ItemId, number][])
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = state.slots[i] ?? null
    this.selected = state.selected
    this.equipped = { ...noEquipment(), ...state.equipped }
    if (this.key() !== before) this.emit()
  }

  /** Casillas, recuentos y selección como texto, para comparar (sin depender del orden del Map). */
  private key(): string {
    return JSON.stringify([this.slots, this.slots.map((item) => (item ? this.count(item) : 0)), this.selected, this.equipped])
  }

  private emit() {
    for (const listener of this.listeners) listener()
  }
}
