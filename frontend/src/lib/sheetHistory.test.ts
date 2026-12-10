import { describe, expect, it } from 'vitest'
import { holdsSheet, isTopSheet, withSheet } from './sheetHistory'

const ROUTER_STATE = { usr: null, key: 'made-up', idx: 3 }

describe('withSheet', () => {
  it("keeps the router's state and adds the sheet", () => {
    expect(withSheet(ROUTER_STATE, 's1')).toEqual({ ...ROUTER_STATE, sheets: ['s1'] })
  })

  it('stacks a sheet opened from inside another one', () => {
    expect(withSheet(withSheet(ROUTER_STATE, 's1'), 's2')).toEqual({ ...ROUTER_STATE, sheets: ['s1', 's2'] })
  })

  it('does not change the state it was given', () => {
    const state = { ...ROUTER_STATE, sheets: ['s1'] }
    withSheet(state, 's2')
    expect(state).toEqual({ ...ROUTER_STATE, sheets: ['s1'] })
  })

  it('starts from nothing when the entry has no state', () => {
    expect(withSheet(null, 's1')).toEqual({ sheets: ['s1'] })
  })
})

describe('holdsSheet / isTopSheet', () => {
  const state = withSheet(withSheet(ROUTER_STATE, 's1'), 's2')

  it('finds a sheet anywhere in the entry, and only the last one on top', () => {
    expect(holdsSheet(state, 's1')).toBe(true)
    expect(isTopSheet(state, 's1')).toBe(false)
    expect(isTopSheet(state, 's2')).toBe(true)
  })

  it('finds nothing in an entry the sheets did not write', () => {
    expect(holdsSheet(ROUTER_STATE, 's1')).toBe(false)
    expect(isTopSheet(null, 's1')).toBe(false)
    expect(holdsSheet({ sheets: 'not a list' }, 's1')).toBe(false)
  })
})
