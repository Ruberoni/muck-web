import type { EnemyType, KeepDef, SpecialId } from '../sim/constants'

/**
 * Arena de desarrollo: qué enemigo se pone delante, a qué distancia y qué teclas hacen cada ataque.
 * Todo esto vive en un módulo que solo carga `main.ts` bajo `import.meta.env.DEV`.
 */
export type ArenaMode = 'vanilla' | 'inmortal'

/** Un ataque que se puede disparar a mano. Sin `special` es el ataque normal de un mob común. */
export interface ArenaAttack {
  code: string
  label: string
  special?: SpecialId
}

export interface ArenaDef {
  /** El id de la URL: `?arena=<id>`. */
  id: string
  type: EnemyType
  name: string
  /** Metros delante del jugador a los que sale. */
  distance: number
  /** Para que guarde las distancias aunque en el juego se acerque: así se le ve entero. */
  keep?: KeepDef
  attacks: ArenaAttack[]
  /** Tecla para quitar los mobs que haya llamado (sin ella, no hay tecla). */
  clear?: string
  /** Tecla para enfurecerlo y calmarlo (sin ella, no hay tecla). */
  fury?: string
  /** Tecla para romper y reparar la coraza (sin ella, no hay tecla). */
  shell?: string
  note: string
}

/**
 * Los nueve enemigos, con los ataques que se pueden disparar a mano. Los jefes usan sus ataques especiales;
 * los comunes, su ataque normal (el golpe o la lanza), que en la partida no se puede forzar de otra forma.
 */
export const ARENAS: readonly ArenaDef[] = [
  {
    id: 'goblin',
    type: 'goblin',
    name: 'Trasgo',
    distance: 1.6,
    attacks: [{ code: 'KeyJ', label: 'Golpe' }],
    note: 'Cuerpo a cuerpo. J hace su golpe; en la partida normal se acerca y ataca solo.',
  },
  {
    id: 'spearGoblin',
    type: 'spearGoblin',
    name: 'Trasgo lancero',
    distance: 10,
    keep: { max: 14 },
    attacks: [{ code: 'KeyJ', label: 'Lanzar la lanza' }],
    note: 'Se queda a 14 m como mucho; si te acercas, no retrocede. J le hace apuntar y soltar la lanza.',
  },
  {
    id: 'golem',
    type: 'golem',
    name: 'Gólem de piedra',
    distance: 1.9,
    attacks: [{ code: 'KeyJ', label: 'Golpe' }],
    note: 'Lento y duro. El pico le hace el doble de daño; el hacha, la mitad.',
  },
  {
    id: 'spirit',
    type: 'spirit',
    name: 'Espíritu del bosque',
    distance: 1.6,
    attacks: [{ code: 'KeyJ', label: 'Golpe' }],
    note: 'Rápido y flojo. El hacha le hace el doble de daño.',
  },
  {
    id: 'dog',
    type: 'dog',
    name: 'Perro salvaje',
    distance: 1.4,
    attacks: [{ code: 'KeyJ', label: 'Mordisco' }],
    note: 'Muy rápido y flojo; en la partida sale en manada.',
  },
  {
    id: 'giant',
    type: 'giant',
    name: 'Trasgo gigante',
    distance: 10.5,
    keep: { max: 10.5 },
    attacks: [
      { code: 'KeyJ', label: 'Pisotón', special: 'stomp' },
      { code: 'KeyK', label: 'Embestida', special: 'charge' },
      { code: 'KeyL', label: 'Tres flechas', special: 'arrowVolley' },
    ],
    note: 'Mini-jefe cuerpo a cuerpo. La embestida acaba aturdiéndolo: es el momento de golpearlo.',
  },
  {
    id: 'thrower',
    type: 'thrower',
    name: 'Lanzarrocas',
    distance: 11,
    attacks: [
      { code: 'KeyJ', label: 'Golpe al suelo', special: 'smash' },
      { code: 'KeyK', label: 'Llamar gólems', special: 'summonGolems' },
      { code: 'KeyL', label: 'Roca rápida', special: 'fastRock' },
    ],
    clear: 'Quitar los gólems',
    note: 'Mini-jefe a distancia. Llama gólems de piedra; G los quita.',
  },
  {
    id: 'guardian',
    type: 'guardian',
    name: 'Guardián del meteorito',
    distance: 8,
    keep: { max: 8.5 },
    attacks: [
      { code: 'KeyJ', label: 'Tajo de lava', special: 'lavaSlash' },
      { code: 'KeyK', label: 'Anillo de fuego', special: 'fireRing' },
      { code: 'KeyL', label: 'Charcos de lava', special: 'burningGround' },
      { code: 'KeyU', label: 'Meteorito', special: 'meteorDrop' },
    ],
    fury: 'Enfurecer / calmar',
    note: 'Arde y quema. A media vida se enfurece: el anillo sale dos veces y caen tres meteoritos.',
  },
  {
    id: 'colossus',
    type: 'colossus',
    name: 'Coloso de Cristal',
    distance: 11,
    attacks: [
      { code: 'KeyJ', label: 'Pulso', special: 'pulse' },
      { code: 'KeyK', label: 'Pilares', special: 'pillars' },
      { code: 'KeyL', label: 'Abanico de esquirlas', special: 'shardFan' },
      { code: 'KeyU', label: 'Haz de luz', special: 'lightBeam' },
    ],
    shell: 'Romper / reparar coraza',
    note: 'La coraza solo se rompe a pico; sin ella casi no recibe daño. H la rompe o la repara.',
  },
]

/** Teclas fijas de la arena (las de los ataques salen de cada entrada del catálogo). */
export const ARENA_CONTROLS = {
  respawn: 'KeyR',
  night: 'KeyN',
  clear: 'KeyG',
  fury: 'KeyH',
  immortal: 'KeyI',
  ai: 'KeyO',
  slow: 'KeyV',
  pause: 'KeyP',
  tick: 'BracketRight',
} as const

/** Cómo se busca en la URL: sin distinguir mayúsculas ni guiones (`spearGoblin`, `speargoblin`, `spear-goblin`). */
const norm = (id: string) => id.toLowerCase().replace(/[^a-z0-9]/g, '')

const BY_ID = new Map(ARENAS.map((arena) => [norm(arena.id), arena]))

/** Los `?muestra=` de siempre: los tres jefes del visor antiguo, ahora en modo inmortal. */
const MUESTRAS: Readonly<Record<string, string>> = {
  lanzarrocas: 'thrower',
  gigante: 'giant',
  guardian: 'guardian',
}

export interface ArenaSelection {
  arena: ArenaDef
  mode: ArenaMode
  /** De dónde salió, para el título y los avisos. */
  source: 'arena' | 'muestra'
}

export const arenaById = (id: string): ArenaDef | undefined => BY_ID.get(norm(id))

/** `modo` ausente o raro: inmortal, que es el modo de pruebas. */
export const parseArenaMode = (raw: string | null): ArenaMode => (raw?.trim().toLowerCase() === 'vanilla' ? 'vanilla' : 'inmortal')

/**
 * Lee `?arena=<id>&modo=vanilla|inmortal` y el alias retrocompatible `?muestra=lanzarrocas|gigante|guardian`
 * (siempre inmortal). Devuelve null si no hay nada o el id no existe (y lo avisa por consola).
 */
export function parseArenaQuery(params: URLSearchParams): ArenaSelection | null {
  const id = params.get('arena')
  if (id) {
    const arena = arenaById(id)
    if (!arena) {
      console.warn(`arena: no existe "${id}" (hay ${ARENAS.map((a) => a.id).join(', ')})`)
      return null
    }
    return { arena, mode: parseArenaMode(params.get('modo')), source: 'arena' }
  }
  const muestra = params.get('muestra')
  if (!muestra) return null
  const target = MUESTRAS[muestra.toLowerCase()]
  const arena = target && arenaById(target)
  if (!arena) {
    console.warn(`muestra: no hay muestra de "${muestra}" (hay ${Object.keys(MUESTRAS).join(', ')})`)
    return null
  }
  return { arena, mode: 'inmortal', source: 'muestra' }
}
