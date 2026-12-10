import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasNews, isOver, MAX_SEEN_FINGERPRINTS, seenBody, type Since, urgentCards } from './today'
import { postSeen, putCardPaid } from './todayQueries'

const SINCE: Since = {
  visited_at: '2026-02-19T13:05:00+00:00',
  count: 2,
  total_cents: 2_000,
  largest: null,
  fingerprints: ['a', 'b'],
}

function card(days_left: number) {
  return { key: `k${days_left}`, label: 'VISA', due_date: '2026-02-22', days_left, amounts: [], minimums: [] }
}

describe('seenBody', () => {
  it('sends the fingerprints that were shown', () => {
    expect(seenBody(SINCE)).toEqual({ fingerprints: ['a', 'b'] })
  })
  it('marks everything on the first visit', () => {
    expect(seenBody({ ...SINCE, visited_at: null })).toEqual({ fingerprints: null })
  })
  it('marks everything when the server cut the list short', () => {
    const many = Array.from({ length: MAX_SEEN_FINGERPRINTS }, (_, i) => `f${i}`)
    expect(seenBody({ ...SINCE, count: MAX_SEEN_FINGERPRINTS + 3, fingerprints: many })).toEqual({
      fingerprints: null,
    })
  })
})

describe('hasNews', () => {
  it('needs a previous visit and something new', () => {
    expect(hasNews(SINCE)).toBe(true)
    expect(hasNews({ ...SINCE, count: 0 })).toBe(false)
    expect(hasNews({ ...SINCE, visited_at: null })).toBe(false)
  })
})

describe('urgentCards', () => {
  it('keeps the cards due within three days and the overdue ones', () => {
    expect(urgentCards([card(-2), card(0), card(3), card(4), card(12)]).map((c) => c.days_left)).toEqual([
      -2, 0, 3,
    ])
  })
})

describe('isOver', () => {
  it('is true only past the reference', () => {
    const room = {
      basis: 'last_month' as const,
      reference_cents: 100,
      spent_cents: 100,
      left_cents: 0,
      days_left: 3,
      per_day_cents: 0,
      set_aside_cents: 0,
    }
    expect(isOver(room)).toBe(false)
    expect(isOver({ ...room, left_cents: -1 })).toBe(true)
  })
})

describe('today requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch() {
    const fetch = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ marked: 2 }), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('posts what was seen with the write header', async () => {
    const fetch = stubFetch()
    await postSeen(SINCE)
    const [path, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(path).toContain('/api/today/seen')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ fingerprints: ['a', 'b'] })
    expect(new Headers(init.headers).get('X-Michelito')).toBe('1')
  })

  it('puts "already paid" for a card and its due date', async () => {
    const fetch = stubFetch()
    await putCardPaid({ key: 'bhd:credit_card', dueDate: '2026-02-20', paid: true })
    const [path, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(path).toContain('/api/today/cards/bhd%3Acredit_card/paid')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual({ due_date: '2026-02-20', paid: true })
  })
})
