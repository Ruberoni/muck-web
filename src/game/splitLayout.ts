/**
 * El reparto de la pantalla dividida: dónde va cada jugador. Es la misma función que usará el modo local
 * (2, 3 y 4 vistas) y la que usa el prototipo de medida (`debugSplit.ts`), para que lo que se mide sea
 * exactamente lo que se va a dibujar.
 *
 * Los rectángulos van en píxeles y con el origen arriba a la izquierda (como el CSS y el DOM). El render
 * los convierte a coordenadas de WebGL (origen abajo a la izquierda) al pasarlos a `setViewport`.
 */

export interface ViewRect {
  x: number
  y: number
  w: number
  h: number
}

const clampSize = (value: number) => Math.max(1, Math.round(value))

/**
 * Las vistas de `players` jugadores en una pantalla de `width` × `height`:
 *
 * - 1: toda la pantalla.
 * - 2: dos mitades verticales, lado a lado (la vista izquierda y la derecha).
 * - 3: dos arriba (mitad y mitad) y la tercera abajo, centrada, del mismo tamaño que las de arriba.
 *   A los lados de la de abajo quedan dos bandas (ver `splitBands`), que el modo real rellenará con blur.
 * - 4: cuadrantes 2×2.
 *
 * Los cortes se redondean a píxeles enteros y se reparte el píxel que sobra, para que no queden huecos ni
 * solapes de 1 px. Con 2 jugadores cada vista es más estrecha que la pantalla; con 3 y 4, cada vista
 * conserva el mismo aspecto que la pantalla.
 */
export function splitRects(players: number, width: number, height: number): ViewRect[] {
  const W = clampSize(width)
  const H = clampSize(height)
  if (players <= 1) return [{ x: 0, y: 0, w: W, h: H }]

  if (players === 2) {
    const left = Math.floor(W / 2)
    return [
      { x: 0, y: 0, w: left, h: H },
      { x: left, y: 0, w: W - left, h: H },
    ]
  }

  const topH = Math.floor(H / 2)
  const bottomH = H - topH
  const leftW = Math.floor(W / 2)
  const rightW = W - leftW

  if (players === 3) {
    const middleW = Math.floor(W / 2)
    const middleX = Math.floor((W - middleW) / 2)
    return [
      { x: 0, y: 0, w: leftW, h: topH },
      { x: leftW, y: 0, w: rightW, h: topH },
      { x: middleX, y: topH, w: middleW, h: bottomH },
    ]
  }

  return [
    { x: 0, y: 0, w: leftW, h: topH },
    { x: leftW, y: 0, w: rightW, h: topH },
    { x: 0, y: topH, w: leftW, h: bottomH },
    { x: leftW, y: topH, w: rightW, h: bottomH },
  ]
}

/**
 * Las bandas laterales de la vista inferior con 3 jugadores, que en el modo real se rellenan con el blur de
 * la propia vista (o de una pasada ancha de la misma cámara). Devuelve `null` si no son 3 jugadores.
 * Se calculan desde los rectángulos para que encajen al píxel con la vista central.
 */
export function splitBands(players: number, width: number, height: number): { left: ViewRect; right: ViewRect } | null {
  if (players !== 3) return null
  const [, , bottom] = splitRects(3, width, height)
  const W = clampSize(width)
  const left = { x: 0, y: bottom.y, w: bottom.x, h: bottom.h }
  const right = { x: bottom.x + bottom.w, y: bottom.y, w: W - bottom.x - bottom.w, h: bottom.h }
  return { left, right }
}
