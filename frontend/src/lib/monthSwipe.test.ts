import { describe, expect, it } from 'vitest'
import { atEdge, direction, follow, ownsGesture, swipeMonth } from './monthSwipe'

const MIDDLE = { older: '2026-01', newer: '2026-03' }
const NEWEST = { older: '2026-01', newer: null }

describe('swipeMonth', () => {
  it('to the left goes to the next month, to the right to the previous one', () => {
    expect(swipeMonth(-80, 5, MIDDLE)).toBe('2026-03')
    expect(swipeMonth(80, -5, MIDDLE)).toBe('2026-01')
  })

  it('a short, slanted or vertical movement, or one toward an end, changes nothing', () => {
    expect(swipeMonth(-59, 0, MIDDLE)).toBeNull()
    expect(swipeMonth(-80, 41, MIDDLE)).toBeNull()
    expect(swipeMonth(5, 200, MIDDLE)).toBeNull()
    expect(swipeMonth(-80, 0, NEWEST)).toBeNull()
  })
})

describe('the page under the finger', () => {
  it('follows half the way toward a month, and only a little toward an end', () => {
    expect(follow(-100, MIDDLE)).toBe(-50)
    expect(follow(-100, NEWEST)).toBe(-15)
    expect(follow(-1000, NEWEST)).toBe(-40)
  })

  it('decides sideways or vertical once the finger has moved a little', () => {
    expect(direction(4, 3)).toBe('undecided')
    expect(direction(20, 5)).toBe('sideways')
    expect(direction(10, 30)).toBe('vertical')
  })

  it('leaves the screen edges to the system back gesture', () => {
    expect(atEdge(10, 400)).toBe(true)
    expect(atEdge(390, 400)).toBe(true)
    expect(atEdge(200, 400)).toBe(false)
  })
})

describe('ownsGesture', () => {
  // Unit tests run without a DOM: an element is what `ownsGesture` reads of it.
  function node(own: boolean, parent: Element | null = null): Element {
    return { closest: () => (own ? ({} as Element) : null), parentElement: parent, scrollWidth: 100, clientWidth: 100 } as unknown as Element
  }

  it('fields, sliders and marked areas keep their own sideways gesture; plain content does not', () => {
    const area = node(false)
    const plain = () => ({ overflowX: 'visible', position: 'static' })
    expect(ownsGesture(node(true, area), area, plain)).toBe(true)
    expect(ownsGesture(node(false, node(false, area)), area, plain)).toBe(false)
    expect(ownsGesture(null, area, plain)).toBe(true)
  })

  it('a sheet, bar or button fixed on the screen is not the page', () => {
    const area = node(false)
    const sheet = node(false, area)
    const style = (el: Element) => ({ overflowX: 'visible', position: el === sheet ? 'fixed' : 'static' })
    expect(ownsGesture(node(false, sheet), area, style)).toBe(true)
  })
})
