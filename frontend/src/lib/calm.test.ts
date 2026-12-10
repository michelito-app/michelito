import { describe, expect, it } from 'vitest'
import { fillShare, tileDate } from './calm'

describe('fillShare', () => {
  it('is the share of the maximum, as a percentage', () => {
    expect(fillShare(25, 100)).toBe(25)
    expect(fillShare(100, 100)).toBe(100)
  })
  it('never goes past the end of the track', () => {
    expect(fillShare(130, 100)).toBe(100)
  })
  it('is empty with nothing to measure against or nothing spent', () => {
    expect(fillShare(10, 0)).toBe(0)
    expect(fillShare(0, 100)).toBe(0)
    expect(fillShare(-5, 100)).toBe(0)
    expect(fillShare(Number.NaN, 100)).toBe(0)
  })
})

describe('tileDate', () => {
  it('reads as the short weekday and the day in capitals', () => {
    // spanish-data: begin (weekday labels)
    expect(tileDate('2026-02-22')).toBe('DOM 22')
    expect(tileDate('2026-02-25')).toBe('MIÉ 25')
    expect(tileDate('2026-02-28T10:00:00')).toBe('SÁB 28')
    // spanish-data: end
  })
})
