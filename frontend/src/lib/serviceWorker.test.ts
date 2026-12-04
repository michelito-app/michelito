import { describe, expect, it } from 'vitest'
import { shouldReloadForUpdate } from './serviceWorker'

describe('shouldReloadForUpdate', () => {
  it('reloads for a new build only while nobody is looking and nothing is being written', () => {
    expect(shouldReloadForUpdate({ updated: true, hidden: true, editing: false })).toBe(true)
    expect(shouldReloadForUpdate({ updated: true, hidden: false, editing: false })).toBe(false)
    expect(shouldReloadForUpdate({ updated: true, hidden: true, editing: true })).toBe(false)
  })

  it('never reloads without a new build', () => {
    expect(shouldReloadForUpdate({ updated: false, hidden: true, editing: false })).toBe(false)
  })
})
