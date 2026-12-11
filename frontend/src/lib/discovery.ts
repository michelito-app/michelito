// Feature discovery (`GET /api/discovery`): what the Summary's Discover card says and where its
// button leads, and when a section's intro shows. Pure: the hooks live in discoveryQueries.ts.
import type {
  Discovery,
  DiscoveryCard,
  DiscoveryId,
  DiscoveryState,
  IntroSection,
} from './api'

/** The query parameter Recurring reads to highlight the charge a card was about. */
export const HIGHLIGHT_PARAM = 'highlight'
/** The Budget page's reserves card (the reserves card's destination). */
export const RESERVES_ANCHOR = 'reserves'

/** The card the Summary shows: the first of the queue still in it (opened or dismissed ones
 * may linger in a stale queue until it is fetched again). */
export function currentCard(data: Discovery | undefined): DiscoveryCard | null {
  if (!data) return null
  return data.cards.find((card) => !isGone(data.states[card.id])) ?? null
}

function isGone(state: DiscoveryState | undefined): boolean {
  return state === 'opened' || state === 'dismissed'
}

/** Whether «See» opens a movement (the card's target is its fingerprint). */
export function opensMovement(card: DiscoveryCard): boolean {
  return (
    card.target !== null &&
    (card.id === 'installments' || card.id === 'shared' || card.id === 'one_off' || card.id === 'investments')
  )
}

/** Where «See» leads: the section, or the movement or charge that fired the card. A movement
 * opens in its own month (`movementMonth`, "YYYY-MM"): Transactions only finds it in the month's
 * list. While that month is unknown (still loading, or its question failed) it opens on its own
 * screen, which needs no month. */
export function cardHref(card: DiscoveryCard, movementMonth: string | null = null): string {
  switch (card.id) {
    case 'recurring':
      return card.target
        ? `/recurring?${new URLSearchParams({ [HIGHLIGHT_PARAM]: card.target })}`
        : '/recurring'
    case 'installments':
    case 'shared':
    case 'one_off':
    case 'investments':
      // The installments card opens the newest charge that looks like one: its plan starts there.
      if (!card.target) return card.id === 'installments' ? '/installments' : '/transactions'
      if (!movementMonth) return `/transactions/${encodeURIComponent(card.target)}`
      return `/transactions?${new URLSearchParams({ month: movementMonth, tx: card.target })}`
    case 'reserves':
      return `/budget#${RESERVES_ANCHOR}`
    case 'budget':
      return '/budget'
  }
}

export function introId(section: IntroSection): DiscoveryId {
  return `intro:${section}`
}

/** How a section's intro shows: `first` (the panel on top, until «Got it»), `known` (only the
 * «?» that reopens it) or `none` (still loading, or the section is empty: its empty state
 * already says what fills it). */
export type IntroMode = 'first' | 'known' | 'none'

export function introMode(
  data: Discovery | undefined,
  section: IntroSection,
  isEmpty: boolean,
): IntroMode {
  if (!data || isEmpty) return 'none'
  const state = data.states[introId(section)]
  return state === undefined || state === 'seen' ? 'first' : 'known'
}

/** The discovery data with this card or intro moved to `state` (never backwards), and a card
 * that leaves out of the queue. What the cache shows until the server answers. */
export function withState(data: Discovery, id: DiscoveryId, state: DiscoveryState): Discovery {
  const order: readonly DiscoveryState[] = ['seen', 'opened', 'dismissed']
  const current = data.states[id]
  if (current !== undefined && order.indexOf(current) >= order.indexOf(state)) return data
  return { ...data, states: { ...data.states, [id]: state } }
}
