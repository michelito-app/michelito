import { describe, expect, it } from 'vitest'
import type { Discovery, DiscoveryCard } from './api'
import { cardHref, currentCard, introMode, withState } from './discovery'

function card(id: DiscoveryCard['id'], target: string | null = null): DiscoveryCard {
  return { id, count: 2, amount_dop_cents: 1_000_000, target }
}

function discovery(cards: DiscoveryCard[], states: Discovery['states'] = {}): Discovery {
  return { cards, states }
}

describe('currentCard', () => {
  it('shows the first card of the queue', () => {
    const data = discovery([card('installments'), card('recurring')])

    expect(currentCard(data)?.id).toBe('installments')
  })

  it('skips cards already opened or dismissed while the queue is stale', () => {
    const data = discovery([card('installments'), card('recurring'), card('budget')], {
      installments: 'dismissed',
      recurring: 'opened',
    })

    expect(currentCard(data)?.id).toBe('budget')
  })

  it('keeps showing a card that was only seen', () => {
    expect(currentCard(discovery([card('shared')], { shared: 'seen' }))?.id).toBe('shared')
  })

  it('shows nothing while loading or with an empty queue', () => {
    expect(currentCard(undefined)).toBeNull()
    expect(currentCard(discovery([]))).toBeNull()
  })
})

describe('cardHref', () => {
  it('opens the newest installment-like charge, or the section without one', () => {
    expect(cardHref(card('installments', 'abc'))).toBe('/transactions/abc')
    expect(cardHref(card('installments', 'abc'), '2026-11')).toBe('/transactions?month=2026-11&tx=abc')
    expect(cardHref(card('installments'))).toBe('/installments')
  })

  it('lands on the section for reserves and budget', () => {
    expect(cardHref(card('reserves'))).toBe('/budget#reserves')
    expect(cardHref(card('budget'))).toBe('/budget')
  })

  it('highlights the recurring charge that fired the card', () => {
    expect(cardHref(card('recurring', 'GIMNASIO FICTICIO'))).toBe('/recurring?highlight=GIMNASIO+FICTICIO')
    expect(cardHref(card('recurring'))).toBe('/recurring')
  })

  it('opens the movement for shared, one-off and investments', () => {
    expect(cardHref(card('shared', 'fp1'), '2026-01')).toBe('/transactions?month=2026-01&tx=fp1')
    // Month not known yet (or its question failed): the movement's own screen.
    expect(cardHref(card('shared', 'fp1'))).toBe('/transactions/fp1')
    expect(cardHref(card('one_off', 'fp2'))).toBe('/transactions/fp2')
    expect(cardHref(card('investments', 'fp3'))).toBe('/transactions/fp3')
    expect(cardHref(card('investments'))).toBe('/transactions')
  })
})

describe('introMode', () => {
  it('shows the panel on the first visit and after it was only seen', () => {
    expect(introMode(discovery([]), 'installments', false)).toBe('first')
    expect(introMode(discovery([], { 'intro:installments': 'seen' }), 'installments', false)).toBe('first')
  })

  it('leaves only the «?» once read', () => {
    expect(introMode(discovery([], { 'intro:log': 'opened' }), 'log', false)).toBe('known')
    expect(introMode(discovery([], { 'intro:log': 'dismissed' }), 'log', false)).toBe('known')
  })

  it('shows nothing while loading or when the section is empty', () => {
    expect(introMode(undefined, 'log', false)).toBe('none')
    expect(introMode(discovery([]), 'pending', true)).toBe('none')
  })
})

describe('withState', () => {
  it('moves a card or intro forward without touching the original', () => {
    const before = discovery([card('budget')], { budget: 'seen' })

    const after = withState(before, 'budget', 'dismissed')

    expect(after.states.budget).toBe('dismissed')
    expect(before.states.budget).toBe('seen')
  })

  it('never moves a state backwards', () => {
    const before = discovery([], { 'intro:tags': 'opened' })

    expect(withState(before, 'intro:tags', 'seen')).toBe(before)
  })
})
