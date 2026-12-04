import type { DebugApi } from './debug'
import type { Game } from './game/Game'
import { ARENAS, parseArenaQuery } from './arena/catalog'
import { installArena } from './arena/index'

/**
 * Visor antiguo de muestras (`?muestra=lanzarrocas|gigante|guardian`): se mantiene como alias de la arena en modo
 * inmortal. La implementación de verdad vive en `arena/`; aquí solo se traduce la URL.
 */
export function installMuestra(game: Game, debug: DebugApi, which: string) {
  const selection = parseArenaQuery(new URLSearchParams({ muestra: which }))
  if (!selection) {
    console.warn(`muestra: no hay muestra de "${which}" (hay lanzarrocas, gigante, guardian; arena: ${ARENAS.map((a) => a.id).join(', ')})`)
    return
  }
  installArena(game, debug, selection)
}
