import { useId } from 'react'
import { Link } from 'react-router'
import { BUTTON_GHOST, BUTTON_PRIMARY, CARD } from '@/components/calm/styles'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import type { DiscoveryCard } from '@/lib/api'
import { cardHref, currentCard, opensMovement } from '@/lib/discovery'
import { useIsSetUp } from '@/lib/discoveryHooks'
import { useDiscovery, useMarkSeen, useSetDiscovery } from '@/lib/discoveryQueries'
import { formatDop } from '@/lib/money'
import { useTransaction } from '@/lib/queries'
import { cn } from '@/lib/utils'

/** The Summary's Discover slot, at the end of the screen: the first card of the queue, and only
 * once the first review is closed (hosted mode), so it never competes with setting up. */
export function DiscoverSlot() {
  const isSetUp = useIsSetUp()
  const discovery = useDiscovery(isSetUp)
  const card = isSetUp ? currentCard(discovery.data) : null
  if (!card) return null
  // Keyed by id: the next card in line is a new card, with its own «seen».
  return <DiscoverCard key={card.id} card={card} isNew={discovery.data?.states[card.id] === undefined} />
}

interface DiscoverCardProps {
  card: DiscoveryCard
  /** Never shown before: showing it now records it as seen. */
  isNew: boolean
}

/** «DESCUBRE · CUOTAS», one fact from the person's data in bold, one line on what the feature
 * does, the button that goes there (the card counts as opened) and «No me interesa» (dismissed
 * for good; the next card in line takes its place). Same form for all seven. */
export function DiscoverCard({ card, isNew }: DiscoverCardProps) {
  const titleId = useId()
  const save = useSetDiscovery()
  const { mutate } = save
  const feature = t(`discovery.${card.id}.feature`)
  // A movement opens in its own month: ask for it while the card is on screen (until it is
  // known, the link opens the movement's own screen).
  const movement = useTransaction(card.target ?? '', opensMovement(card))
  const month = movement.data?.day.slice(0, 7) ?? null

  useMarkSeen(card.id, isNew)

  return (
    <section
      aria-labelledby={titleId}
      data-testid="discover-card"
      data-card={card.id}
      className={cn(CARD, 'border-l-[3px] border-teal px-4 py-3.5')}
    >
      <h2 id={titleId} className="text-[11.5px] font-extrabold tracking-[0.06em] text-teal uppercase">
        <span className="sr-only">{t('discovery.card.label', { feature })}</span>
        <span aria-hidden="true">{t('discovery.card.kicker', { feature })}</span>
      </h2>
      <p className="mt-1.5 text-[16px] leading-[1.3] font-extrabold text-ink">{factOf(card)}</p>
      <p className="mt-1 text-[14px] leading-[1.45] text-ink-soft">{t(`discovery.${card.id}.idea`)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link
          to={cardHref(card, month)}
          className={BUTTON_PRIMARY}
          onClick={() => mutate({ id: card.id, state: 'opened' })}
        >
          {t(`discovery.${card.id}.go`)}
        </Link>
        <button
          type="button"
          className={cn(BUTTON_GHOST, 'text-ink-soft')}
          onClick={() => mutate({ id: card.id, state: 'dismissed' })}
        >
          {t('discovery.card.no')}
        </button>
      </div>
      {save.isError && (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          {t('discovery.card.failed')}
        </p>
      )}
    </section>
  )
}

/** The card's fact, with its amount in bold (the budget card has none). */
function factOf(card: DiscoveryCard) {
  const amount =
    card.amount_dop_cents === null ? '' : (
      <b className="font-black whitespace-nowrap tabular-nums">{formatDop(card.amount_dop_cents)}</b>
    )
  return tn(`discovery.${card.id}.fact`, { count: card.count, amount })
}
