// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../game/settings'
import { createSettingsPanel } from './settings'

afterEach(() => document.body.replaceChildren())

function mount() {
  const root = document.createElement('div')
  document.body.append(root)
  const settings: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  const onCommit = vi.fn()
  createSettingsPanel(root, settings, vi.fn(), onCommit)
  return { root, settings, onCommit }
}

const toggle = (root: HTMLElement, key: string) => root.querySelector<HTMLInputElement>(`input[data-setting="${key}"]`)!

describe('panel de ajustes', () => {
  it('los interruptores de gráficos guardan su clave y el nuevo valor', () => {
    const { root, settings, onCommit } = mount()
    for (const key of ['shadows', 'decor'] as const) {
      const input = toggle(root, key)
      expect(input.checked).toBe(true)
      input.checked = false
      input.dispatchEvent(new Event('change'))
      expect(settings[key]).toBe(false)
      expect(onCommit).toHaveBeenLastCalledWith(settings, key)
    }
  })

  it('el suavizado sigue avisando para guardarse', () => {
    const { root, settings, onCommit } = mount()
    const input = toggle(root, 'antialias')
    input.checked = false
    input.dispatchEvent(new Event('change'))
    expect(settings.antialias).toBe(false)
    expect(onCommit).toHaveBeenLastCalledWith(settings, 'antialias')
  })
})
