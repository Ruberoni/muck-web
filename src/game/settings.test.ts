import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings, SETTING_RANGES, SETTINGS_KEY } from './settings'

const memory = () => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('ajustes', () => {
  it('sin nada guardado valen los de por defecto', () => {
    expect(loadSettings(memory())).toEqual(DEFAULT_SETTINGS)
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  })

  it('se guardan y se vuelven a leer igual', () => {
    const storage = memory()
    saveSettings({ ...DEFAULT_SETTINGS, sensitivity: 1.5, fov: 90, volume: 0.25, mapRadius: 50, antialias: false }, storage)
    expect(loadSettings(storage)).toEqual({ ...DEFAULT_SETTINGS, sensitivity: 1.5, fov: 90, volume: 0.25, mapRadius: 50, antialias: false })
  })

  it('las teclas se guardan y se vuelven a leer igual', () => {
    const storage = memory()
    saveSettings({ ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, jump: 'KeyK', sprint: '' } }, storage)
    expect(loadSettings(storage).bindings).toMatchObject({ jump: 'KeyK', sprint: '' })
  })

  it('los controles de cada mando se guardan por jugador', () => {
    const storage = memory()
    const padBindings = DEFAULT_SETTINGS.padBindings.map((bindings) => ({ ...bindings }))
    padBindings[1] = { ...padBindings[1]!, jump: 'Pad1' }
    saveSettings({ ...DEFAULT_SETTINGS, padBindings }, storage)
    const loaded = loadSettings(storage).padBindings
    expect(loaded).toHaveLength(4)
    expect(loaded[1]!.jump).toBe('Pad1')
    expect(loaded[0]!.jump).toBe(DEFAULT_SETTINGS.padBindings[0]!.jump)
  })

  it('el zoom del minimapa se recorta a su rango', () => {
    const { min, max } = SETTING_RANGES.mapRadius
    expect(sanitizeSettings({ mapRadius: 1 }).mapRadius).toBe(min)
    expect(sanitizeSettings({ mapRadius: 9999 }).mapRadius).toBe(max)
    expect(sanitizeSettings({ mapRadius: 'lejos' }).mapRadius).toBe(DEFAULT_SETTINGS.mapRadius)
  })

  it('los interruptores solo los cambia un booleano', () => {
    expect(sanitizeSettings({ antialias: false }).antialias).toBe(false)
    expect(sanitizeSettings({ antialias: true }).antialias).toBe(true)
    // Guardado de una versión anterior, o basura: se queda el valor por defecto.
    expect(sanitizeSettings({}).antialias).toBe(DEFAULT_SETTINGS.antialias)
    expect(sanitizeSettings({ antialias: 'sí' }).antialias).toBe(DEFAULT_SETTINGS.antialias)
    expect(sanitizeSettings({ antialias: null }).antialias).toBe(DEFAULT_SETTINGS.antialias)
  })

  it('sombras y vegetación decorativa también son interruptores', () => {
    expect(sanitizeSettings({ shadows: false, decor: false })).toMatchObject({ shadows: false, decor: false })
    expect(sanitizeSettings({})).toMatchObject({ shadows: true, decor: true })
    expect(sanitizeSettings({ shadows: 'no', decor: 0 })).toMatchObject({ shadows: true, decor: true })
  })

  it('recorta valores fuera de rango y descarta los que no son números', () => {
    const s = sanitizeSettings({ sensitivity: 99, fov: 'mucho', volume: -1 })
    expect(s.sensitivity).toBe(SETTING_RANGES.sensitivity.max)
    expect(s.fov).toBe(DEFAULT_SETTINGS.fov)
    expect(s.volume).toBe(0)
    expect(sanitizeSettings({ fov: NaN }).fov).toBe(DEFAULT_SETTINGS.fov)
  })

  it('con datos corruptos o un almacenamiento que falla no rompe', () => {
    const storage = memory()
    storage.data.set(SETTINGS_KEY, '{no es json')
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS)
    const broken = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS)
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow()
  })

  it('los valores por defecto están dentro de su rango', () => {
    for (const key of Object.keys(SETTING_RANGES) as (keyof typeof SETTING_RANGES)[]) {
      expect(DEFAULT_SETTINGS[key]).toBeGreaterThanOrEqual(SETTING_RANGES[key].min)
      expect(DEFAULT_SETTINGS[key]).toBeLessThanOrEqual(SETTING_RANGES[key].max)
    }
  })
})
