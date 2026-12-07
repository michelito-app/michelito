import { Fragment, type ReactNode } from 'react'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { useBudgetOverview } from '@/lib/budgetQueries'
import {
  budgetHref,
  type Invitation,
  recurringHref,
  recurringSource,
  SHARED_GROUPS_PATH,
  upcoming,
  visibleInvitations,
} from '@/lib/home'
import { useDismissedInvitations, usePace } from '@/lib/homeQueries'
import { localToday } from '@/lib/months'
import { pendingHref } from '@/lib/pending'
import { cashSource, CASH_ACCOUNT_HREF } from '@/lib/cashBox'
import { useCashBox, usePending, useRecurring } from '@/lib/queries'
import { useSharedHome } from '@/lib/sharedQueries'
import { Skeleton } from '@/components/ui/skeleton'
import { type Applies, sharedApplies, upcomingApplies } from '@/lib/slotReadiness'
import { BudgetCard } from './BudgetCard'
import { CARD } from './Card'
import { CategoriesCard } from './CategoriesCard'
import { FlowCard } from './FlowCard'
import { InvitationCard } from './InvitationCard'
import { LatestCard } from './LatestCard'
import { ReviewCountCard } from './ReviewCountCard'
import { SharedCard } from './SharedCard'
import { SpendingCard } from './SpendingCard'
import { UpcomingCard } from './UpcomingCard'

interface HomeCardsProps {
  summary: Summary
  selection: Selection
}

/** Where a panel goes: the lead across the width, the main column or the side one. */
type Place = 'lead' | 'main' | 'side'

/** A slot of the Summary: its card, or (when the card does not apply yet) its invitation. */
interface Slot {
  id: string
  place: Place
  /** Whether the card applies; undefined while that is loading (its place is held by a skeleton
   * of about its size). Without it, it always applies. */
  invitation?: { kind: Invitation; applies: Applies; href: string }
  /** Rows of the skeleton that holds the card's place while it may still apply. */
  heldRows?: number
  card: () => ReactNode
}

/** The Summary's panels: «Month spending» (the verdict and the month's route) leads across the
 * width; under it, from the laptop up, a main column (what moved, the flow, what is coming) and a
 * calmer side one (review, budget, shared, the latest), each panel as tall as its content. On a
 * phone everything is one column in that order. A card that does not apply yet becomes a quiet
 * invitation (at most two at once, by usefulness, each dismissible) at the end of the side
 * column; the rest stay hidden. */
export function HomeCards({ summary, selection }: HomeCardsProps) {
  const month = summary.option.month
  const overview = useBudgetOverview(month, selection)
  const recurring = useRecurring(month, selection)
  const shared = useSharedHome()
  const pending = usePending(selection)
  const cash = useCashBox()
  const cashSchedules = cash.data?.schedules ?? []
  const pace = usePace(month, selection)
  const [dismissed, dismiss] = useDismissedInvitations()
  const today = pace.data?.today ?? localToday()

  const recurringLink = recurringHref(selection)
  const slots: Slot[] = [
    {
      id: 'spending',
      place: 'lead',
      card: () => <SpendingCard summary={summary} selection={selection} />,
    },
    {
      id: 'categories',
      place: 'main',
      card: () => (
        <CategoriesCard month={month} categories={summary.categories} selection={selection} />
      ),
    },
    { id: 'flow', place: 'main', card: () => <FlowCard summary={summary} selection={selection} /> },
    {
      id: 'upcoming',
      place: 'main',
      invitation: {
        kind: 'recurring',
        // Undefined (its place held) until both sources answer: no card growing or appearing later.
        applies: upcomingApplies({
          recurring,
          cash,
          recurringCount: recurring.data?.items.length ?? 0,
          scheduleCount: cashSchedules.length,
        }),
        href: recurringLink,
      },
      heldRows: 4,
      card: () => (
        <UpcomingCard
          items={upcoming(
            [
              recurringSource(recurring.data?.items ?? [], recurringLink),
              cashSource(cashSchedules, CASH_ACCOUNT_HREF),
            ],
            today,
          )}
          alerts={recurring.data?.alerts ?? []}
          today={today}
          href={recurringLink}
          failure={
            recurring.isError
              ? { error: recurring.error, retry: () => void recurring.refetch() }
              : undefined
          }
        />
      ),
    },
    {
      id: 'review',
      place: 'side',
      card: () => <ReviewCountCard month={month} selection={selection} />,
    },
    {
      id: 'budget',
      place: 'side',
      invitation: {
        kind: 'budget',
        // Without the overview, the card says why (its own error).
        applies: overview.isError ? true : overview.data?.active,
        href: budgetHref(month, selection),
      },
      card: () => <BudgetCard month={month} selection={selection} />,
    },
    {
      id: 'shared',
      place: 'side',
      invitation: {
        kind: 'shared',
        applies: sharedApplies({
          shared,
          pending,
          hasShared: !!shared.data && (shared.data.groups.length > 0 || shared.data.people.length > 0),
        }),
        href: SHARED_GROUPS_PATH,
      },
      heldRows: 2,
      card: () => (
        <SharedCard
          totals={shared.data?.totals ?? []}
          href="/shared"
          pending={pending.data}
          pendingHref={pendingHref(selection)}
          failure={
            shared.isError ? { error: shared.error, retry: () => void shared.refetch() } : undefined
          }
        />
      ),
    },
    {
      id: 'latest',
      place: 'side',
      card: () => <LatestCard month={month} selection={selection} />,
    },
  ]

  const notApplying = new Set(
    slots.flatMap((slot) =>
      slot.invitation && slot.invitation.applies === false ? [slot.invitation.kind] : [],
    ),
  )
  const invited = visibleInvitations(notApplying, dismissed)
  const applying = (slot: Slot) => !slot.invitation || slot.invitation.applies === true
  const held = (slot: Slot) => slot.invitation !== undefined && slot.invitation.applies === undefined
  const column = (place: Place) =>
    slots
      .filter((slot) => slot.place === place && (applying(slot) || held(slot)))
      .map((slot) =>
        applying(slot) ? (
          <Fragment key={slot.id}>{slot.card()}</Fragment>
        ) : (
          <HeldCard key={slot.id} id={slot.id} rows={slot.heldRows ?? 2} />
        ),
      )
  const invitations = invited.flatMap((kind) => {
    const shown = slots.find((slot) => slot.invitation?.kind === kind)?.invitation
    return shown
      ? [
          <InvitationCard
            key={kind}
            kind={kind}
            href={shown.href}
            onDismiss={() => dismiss(kind)}
          />,
        ]
      : []
  })

  return (
    <div
      data-testid="summary-cards"
      aria-label={t('home.cards.label')}
      role="region"
      className="flex flex-col gap-4"
    >
      {column('lead')}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className={STACK}>{column('main')}</div>
        <div className={STACK}>
          {column('side')}
          {invitations.length > 0 && (
            <div data-testid="invitations" className="flex flex-col gap-2">
              {invitations}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** The place of a card that may still apply, about its size, while its sources answer. */
function HeldCard({ id, rows }: { id: string; rows: number }) {
  return (
    <div aria-hidden="true" data-held-card={id} className={CARD}>
      <Skeleton className="h-4 w-24 rounded" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: rows }, (_, row) => (
          <Skeleton key={row} className="h-6 rounded" />
        ))}
      </div>
    </div>
  )
}

/** A column of panels, each as tall as its content. */
const STACK = 'flex min-w-0 flex-col gap-4'
