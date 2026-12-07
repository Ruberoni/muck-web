/**
 * Reparte los mandos conectados entre los jugadores locales sin repetir ninguno.
 *
 * `devices` son los mandos asignados ahora (null en P1 = teclado y ratón), `pads` los índices que ve la Gamepad API y
 * `players` cuántos juegan. Con `primaryAuto`, P1 usa mando solo si hay uno para cada jugador, y coge uno libre (nunca
 * el de otro jugador). Los puestos libres de P2–P4 se rellenan con los mandos que sobren. Los jugadores inactivos no
 * reservan mando y los mandos desconectados dejan su puesto libre.
 */
export function assignLocalPads(
  devices: readonly (number | null)[],
  pads: readonly number[],
  players: number,
  primaryAuto: boolean,
): (number | null)[] {
  const next: (number | null)[] = devices.slice(0, 4)
  while (next.length < 4) next.push(null)
  const connected = new Set(pads)

  for (let i = 0; i < 4; i++) {
    if (i >= players || (next[i] !== null && !connected.has(next[i]!))) next[i] = null
  }

  // P1 en automático suelta su mando para elegir uno libre entre los que queden.
  if (primaryAuto) next[0] = null

  // Nunca dos jugadores con el mismo mando: se queda el primero que lo tenía.
  const used = new Set<number>()
  for (let i = 0; i < players; i++) {
    const pad = next[i]
    if (pad === null) continue
    if (used.has(pad)) next[i] = null
    else used.add(pad)
  }

  if (primaryAuto && pads.length >= players) {
    const free = pads.find((index) => !used.has(index))
    if (free !== undefined) {
      next[0] = free
      used.add(free)
    }
  }

  for (let i = 1; i < players; i++) {
    if (next[i] !== null) continue
    const free = pads.find((index) => !used.has(index))
    if (free !== undefined) {
      next[i] = free
      used.add(free)
    }
  }

  return next
}
