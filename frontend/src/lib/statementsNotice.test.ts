import { describe, expect, it } from 'vitest'
import type { ByHand, Overdue } from './forwarding'
import { HIDE_DAYS, isHidden, noticeOf, parseDismissal } from './statementsNotice'

// Made-up accounts.
const LATE: Overdue = { bank: 'bhd', kind: 'card', identifier: '1111', expected: '2026-02-28', arrives: '2026-03-06' }
const OTHER_LATE: Overdue = { ...LATE, identifier: '2222' }
const HAND: ByHand = { bank: 'popular', kind: 'account', identifier: '3333', closes: '2026-03-31' }

describe('noticeOf', () => {
  it('counts late statements and those due by hand together', () => {
    const notice = noticeOf({ overdue: [LATE], by_hand: [HAND] })
    expect(notice?.kind).toBe('late')
    expect(notice?.count).toBe(2)
  })
  it('says «to upload» when only statements due by hand are left', () => {
    expect(noticeOf({ overdue: [], by_hand: [HAND] })).toMatchObject({ kind: 'byHand', count: 1 })
  })
  it('is absent with nothing late and nothing by hand', () => {
    expect(noticeOf({ overdue: [], by_hand: [] })).toBeNull()
  })
  it('signs the set the same way whatever the order', () => {
    const one = noticeOf({ overdue: [LATE, OTHER_LATE], by_hand: [] })!
    const two = noticeOf({ overdue: [OTHER_LATE, LATE], by_hand: [] })!
    expect(one.entries).toEqual(two.entries)
  })
})

describe('isHidden', () => {
  const notice = noticeOf({ overdue: [LATE], by_hand: [HAND] })!
  const dismissal = { entries: notice.entries, on: '2026-03-10' }

  it('stays hidden for the same statements until the days run out', () => {
    expect(isHidden(notice, dismissal, '2026-03-10')).toBe(true)
    expect(isHidden(notice, dismissal, '2026-03-16')).toBe(true)
    expect(isHidden(notice, dismissal, `2026-03-${10 + HIDE_DAYS}`)).toBe(false)
  })
  it('comes back when a new statement is late', () => {
    const more = noticeOf({ overdue: [LATE, OTHER_LATE], by_hand: [HAND] })!
    expect(isHidden(more, dismissal, '2026-03-11')).toBe(false)
  })
  it('stays hidden when one of them arrives', () => {
    const fewer = noticeOf({ overdue: [LATE], by_hand: [] })!
    expect(isHidden(fewer, dismissal, '2026-03-11')).toBe(true)
  })
  it('shows without a dismissal or with one from the future', () => {
    expect(isHidden(notice, null, '2026-03-11')).toBe(false)
    expect(isHidden(notice, { ...dismissal, on: '2026-04-01' }, '2026-03-11')).toBe(false)
  })
})

describe('parseDismissal', () => {
  it('reads what was stored and refuses anything else', () => {
    expect(parseDismissal('{"entries":["a"],"on":"2026-03-10"}')).toEqual({ entries: ['a'], on: '2026-03-10' })
    expect(parseDismissal(null)).toBeNull()
    expect(parseDismissal('not json')).toBeNull()
    expect(parseDismissal('{"entries":[1],"on":"2026-03-10"}')).toBeNull()
    expect(parseDismissal('{"entries":[],"on":"never"}')).toBeNull()
  })
})
