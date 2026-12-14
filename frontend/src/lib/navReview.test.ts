import { describe, expect, it } from 'vitest'
import { navReviewCount } from './navReview'

describe('navReviewCount', () => {
  it('adds the items to review and the open proposals', () => {
    expect(navReviewCount(3, [{ status: 'open' }, { status: 'applied' }, { status: 'open' }])).toBe(5)
  })

  it('counts what it knows while the other answer is still coming', () => {
    expect(navReviewCount(null, [{ status: 'open' }])).toBe(1)
    expect(navReviewCount(2, undefined)).toBe(2)
  })

  it('is zero with nothing waiting', () => {
    expect(navReviewCount(null, undefined)).toBe(0)
    expect(navReviewCount(0, [{ status: 'dismissed' }])).toBe(0)
  })
})
