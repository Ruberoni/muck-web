import type { HitEfficacy, WeaponClass } from '../sim/constants'

const SHAKE_TIME = 0.7
/** Metros que se mueve la cámara como mucho. */
const SHAKE_AMOUNT = 0.3
/** Desde esta distancia a lo que pasa ya no se nota. */
const SHAKE_RANGE = 110
/** El golpe de la cámara es corto: se nota y se va, sin marear. */
const PUNCH_TIME = 0.1
/** Lo que mueve un golpe normal y lo que mueve uno en un jefe o en el gólem (la mitad o menos). */
const PUNCH_COMMON = 0.03
const PUNCH_HEAVY = 0.015

/**
 * Cuánto mueve la cámara un golpe: poco y corto, con menos fuerza en lo pesado (jefes y gólem), en la mano y cuando
 * el golpe es resistido.
 */
export function strikePunch(heavy: boolean, tool: WeaponClass, efficacy: HitEfficacy = 'normal'): number {
  const base = heavy ? PUNCH_HEAVY : PUNCH_COMMON
  const byTool = tool === 'hand' ? 0.6 : 1
  const byEfficacy = efficacy === 'effective' ? 1.2 : efficacy === 'resisted' ? 0.5 : 1
  return base * byTool * byEfficacy
}

/** La sacudida de la cámara cuando cae algo grande, y el golpe corto al pegar. Solo es del dibujo: el jugador no se mueve. */
export class CameraShake {
  private left = 0
  private amount = 0
  private offset = { x: 0, y: 0 }
  private punchLeft = 0
  private punchAmount = 0
  private punchTime = PUNCH_TIME
  /** El golpe alterna de lado para que dos seguidos no se sientan idénticos. */
  private punchSide = 1

  /** Pasa algo a `distance` metros: cuanto más cerca, más tiembla. */
  start(distance: number) {
    this.left = SHAKE_TIME
    this.amount = SHAKE_AMOUNT * Math.max(0, 1 - distance / SHAKE_RANGE)
  }

  /** Un golpe pegado a la cámara: un empujón corto que decae. Si ya hay uno más fuerte, no se pisa. */
  punch(amount: number, seconds = PUNCH_TIME) {
    if (amount <= 0) return
    const current = this.punchLeft > 0 ? this.punchAmount * (this.punchLeft / this.punchTime) : 0
    if (amount <= current) return
    this.punchAmount = amount
    this.punchLeft = seconds
    this.punchTime = seconds
    this.punchSide = -this.punchSide
  }

  /** Por frame: cuánto apartar la cámara en este momento. */
  update(dt: number) {
    this.left = Math.max(0, this.left - dt)
    const fade = this.amount * (this.left / SHAKE_TIME)
    let x = Math.sin(this.left * 53) * fade
    let y = Math.sin(this.left * 71) * fade
    if (this.punchLeft > 0) {
      this.punchLeft = Math.max(0, this.punchLeft - dt)
      // Empieza fuerte y se apaga: t² de 1 a 0.
      const t = this.punchLeft / this.punchTime
      const p = this.punchAmount * t * t
      x += this.punchSide * p
      y -= p * 0.7
      if (this.punchLeft === 0) this.punchAmount = 0
    }
    this.offset.x = x
    this.offset.y = y
    return this.offset
  }
}
