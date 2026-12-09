import { runInNewContext } from 'node:vm'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { THEME_COLORS, THEME_KEY, parseChoice, readChoice, resolveTheme, saveChoice, themeBootSource } from './theme'

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

describe('theme choice', () => {
  it('reads anything unknown as following the system', () => {
    expect(parseChoice('dark')).toBe('dark')
    expect(parseChoice('light')).toBe('light')
    expect(parseChoice(null)).toBe('system')
    expect(parseChoice('sepia')).toBe('system')
  })

  it('follows the system only when asked to', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('keeps a choice on the device and forgets it when back to automatic', () => {
    const store = memoryStore()
    expect(saveChoice('light', store)).toBe(true)
    expect(readChoice(store)).toBe('light')
    saveChoice('system', store)
    expect(store.data.has(THEME_KEY)).toBe(false)
    expect(readChoice(store)).toBe('system')
  })

  it('survives a device that will not store anything', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readChoice(broken)).toBe('system')
    expect(saveChoice('dark', broken)).toBe(false)
    expect(saveChoice('dark', null)).toBe(false)
  })
})

describe('boot script', () => {
  function boot(saved: string | null, systemDark: boolean) {
    const attributes: Record<string, string> = {}
    const meta = { media: '(prefers-color-scheme: light)' as string | null, content: '' }
    const context = {
      localStorage: { getItem: (key: string) => (key === THEME_KEY ? saved : null) },
      window: { matchMedia: true },
      matchMedia: () => ({ matches: systemDark }),
      document: {
        documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) },
        querySelectorAll: () => [
          {
            removeAttribute: () => (meta.media = null),
            setAttribute: (_: string, value: string) => (meta.content = value),
          },
        ],
      },
    }
    runInNewContext(themeBootSource(), context)
    return { theme: attributes['data-theme'], meta }
  }

  it('paints the saved choice over the system one', () => {
    expect(boot('light', true).theme).toBe('light')
    expect(boot('dark', false).theme).toBe('dark')
  })

  it('follows the system without a choice', () => {
    expect(boot(null, true).theme).toBe('dark')
    expect(boot(null, false).theme).toBe('light')
  })

  it('gives the status bar the theme background', () => {
    const { meta } = boot('dark', false)
    expect(meta).toEqual({ media: null, content: THEME_COLORS.dark })
  })
})

describe('status bar colours', () => {
  it('are the backgrounds index.css paints in each theme', () => {
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const background = (selector: string) => {
      const block = css.slice(css.indexOf(`${selector} {`))
      return /--background: (#[0-9a-f]{6});/.exec(block)?.[1]
    }
    expect(background(':root')).toBe(THEME_COLORS.light)
    expect(background(":root[data-theme='dark']")).toBe(THEME_COLORS.dark)
  })
})
