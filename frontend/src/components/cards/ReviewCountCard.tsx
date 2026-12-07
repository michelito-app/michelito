import { ChevronRight, Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import { PANEL_TITLE } from '@/components/summary/styles'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { displayName } from '@/lib/displayName'
import { reviewHref } from '@/lib/home'
import { cashReviewCount, occurrenceQuestion } from '@/lib/cashBox'
import { useCashBox, useReview } from '@/lib/queries'
import { type ProposalsLine, openProposals, proposalsLine, useProposals } from '@/lib/proposals'
import { KIND_LABELS, mainAmountText } from '@/lib/review'
import { cn } from '@/lib/utils'
import { CARD, ROW_LINK } from './Card'
import { CardError } from './CardError'

interface ReviewCountCardProps {
  month: string
  selection: Selection
}

/** «To review»: when something is waiting, the count itself is the card's heading and link
 * (the count and its chevron, no label above it) with the first item under it; the actions live in the
 * review list, where the card leads. While loading, with nothing to review or on an error, the
 * heading is the card's name. Below, the AI's open proposals (of any month and account), with their
 * own link; without them the line is not there (nor when they fail to load: Review says why). */
export function ReviewCountCard({ month, selection }: ReviewCountCardProps) {
  const review = useReview(month, selection)
  const cash = useCashBox()
  const items = review.data ?? []
  const first = items[0]
  // The cash account's items count too (its occurrences and the monthly reconcile).
  const cashCount = cashReviewCount(cash.data)
  const cashFirst = cash.data?.occurrences[0]
  const total = items.length + cashCount
  const proposals = useProposals()
  const line = proposals.data ? proposalsLine(openProposals(proposals.data)) : null
  const href = reviewHref(month, selection)
  const loading = review.isPending || cash.isPending || proposals.isPending
  const counted = !loading && !review.isError && total > 0
  return (
    <section
      data-card="review"
      aria-labelledby={HEADING_ID}
      className={cn(CARD, PRESSABLE)}
    >
      <h2 id={HEADING_ID} className="-my-1 flex min-h-6 items-center">
        <Link
          to={href}
          data-card-link=""
          data-testid={counted ? 'review-count' : undefined}
          className={cn(
            'inline-flex items-center gap-0.5',
            counted ? COUNT_HEADING : PANEL_TITLE,
            STRETCHED,
          )}
        >
          {counted ? t('home.review.count', { count: total }) : t('home.review.title')}
          <ChevronRight size={counted ? 18 : 14} strokeWidth={2.4} aria-hidden="true" className="mt-px" />
        </Link>
      </h2>
      {loading ? (
        <Skeleton className="h-11 rounded-xl" />
      ) : review.isError ? (
        <CardError what={t('home.what.review')} error={review.error} onRetry={() => review.refetch()} />
      ) : total === 0 ? (
        !line && <p className="text-[13px] text-muted-foreground">{t('home.review.none')} ✓</p>
      ) : (
        <>
          {!first && cashFirst && (
            <p className="min-w-0 truncate text-[13px] text-ink-2">{occurrenceQuestion(cashFirst)}</p>
          )}
          {first && (
            <p className="flex min-w-0 items-baseline gap-2 text-[13px] text-ink-2">
              <span className="shrink-0 font-semibold">{KIND_LABELS[first.kind]}</span>
              <span className="min-w-0 truncate" title={first.merchant}>
                {displayName(first.merchant)}
              </span>
              <span className="shrink-0 tabular-nums">{mainAmountText(first)}</span>
            </p>
          )}
        </>
      )}
      {line && !(review.isPending || cash.isPending) && <ProposalsRow line={line} />}
    </section>
  )
}

const HEADING_ID = 'card-review-title'
/** The count as the heading: the figure's size in route-sign lettering, in ink. */
const COUNT_HEADING =
  'font-heading text-[24px] font-bold uppercase leading-none tracking-[0.02em] tabular-nums text-foreground'
// The same pressable card as `Card` (whose heading is always the quiet caps title): the link
// covers the whole card, which shows its hover, press and focus.
const PRESSABLE =
  'transition-colors duration-100 has-[a[data-card-link]:hover]:border-ink-2/40 has-[a[data-card-link]:active]:bg-muted/40 has-[a[data-card-link]:focus-visible]:ring-3 has-[a[data-card-link]:focus-visible]:ring-ring/50'
const STRETCHED =
  'outline-none after:absolute after:inset-0 after:z-[1] after:rounded-lg after:content-[""]'

/** The open proposals' line: its own link, above the card's. Their titles come from the AI: text. */
function ProposalsRow({ line }: { line: ProposalsLine }) {
  return (
    <Link to={line.href} className={cn(ROW_LINK, 'gap-2 text-[13px]')} data-testid="review-proposals">
      <Sparkles size={14} aria-hidden="true" className="shrink-0 text-primary" />
      <span className="min-w-0 truncate font-semibold">{line.title}</span>
      {line.kind && <span className="shrink-0 text-ink-2">· {line.kind}</span>}
    </Link>
  )
}
