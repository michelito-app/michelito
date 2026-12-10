import { describe, expect, it, vi } from 'vitest'
import { requestFonts } from './fonts'

describe('requestFonts', () => {
  it('asks for every face the interface sets text in', () => {
    const load = vi.fn((_face: string) => Promise.resolve([]))
    requestFonts({ load })
    const asked = load.mock.calls.map(([face]) => face)
    expect(asked).toContain('400 1em Lato')
    expect(asked).toContain('900 1em Lato')
    expect(asked).toContain('800 1em "Barlow Condensed"')
    expect(asked).toHaveLength(4)
  })

  it('a face that fails to load leaves no rejection behind', async () => {
    const failed = vi.fn()
    process.on('unhandledRejection', failed)
    requestFonts({ load: () => Promise.reject(new Error('offline')) })
    await new Promise((resolve) => setTimeout(resolve, 0))
    process.off('unhandledRejection', failed)
    expect(failed).not.toHaveBeenCalled()
  })
})
