import { describe, expect, test } from 'vitest'
import { isSilent, SILENT } from './silentMutation'

describe('isSilent', () => {
  test('marks a mutation whose meta says so', () => {
    expect(isSilent({ options: { meta: { [SILENT]: true } } })).toBe(true)
  })

  test('leaves the rest alone, with or without meta', () => {
    expect(isSilent({ options: {} })).toBe(false)
    expect(isSilent({ options: { meta: { [SILENT]: 'yes' } } })).toBe(false)
  })
})
