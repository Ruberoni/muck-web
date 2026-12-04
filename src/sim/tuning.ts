/**
 * Números que necesitan el contenido y la simulación. Vive aparte de `constants.ts` para que un registro de contenido
 * pueda importarlos sin crear un ciclo (constants reexporta los mapas de items).
 */
export const STAMINA_MAX = 100
/** Cadencia de las espadas (las herramientas usan HIT_COOLDOWN). */
export const SWORD_COOLDOWN = 0.42
/** Bayas de un arbusto y segundos que tarda en volver cada una. */
export const BERRIES_PER_BUSH = 6
export const BERRY_REGROW = 15
