import { Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { reviewHref } from '@/lib/home'
import { cashReviewCount, occurrenceQuestion } from '@/lib/cashBox'
import { useCashBox, useReview } from '@/lib/queries'
import { type ProposalsLine, openProposals, proposalsLine, useProposals } from '@/lib/proposals'
import { KIND_LABELS, mainAmountText } from '@/lib/review'
import { cn } from '@/lib/utils'
import { Card, FIGURE, ROW_LINK } from './Card'
import { CardError } from './CardError'

interface ReviewCountCardProps {
  month: string
  selection: Selection
}

/** «To review»: how many and the first one, on one line; the actions live in the review list,
 * where the card leads. Below, the AI's open proposals (of any month and account), with their own
 * link; without them the line is not there (nor when they fail to load: Review says why). */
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
  return (
    <Card id="review" title={t('home.review.title')} href={reviewHref(month, selection)}>
      {review.isPending || cash.isPending || proposals.isPending ? (
        <Skeleton className="h-11 rounded-xl" />
      ) : review.isError ? (
        <CardError what={t('home.what.review')} error={review.error} onRetry={() => review.refetch()} />
      ) : total === 0 ? (
        !line && <p className="text-[13px] text-muted-foreground">{t('home.review.none')} ✓</p>
      ) : (
        <>
          <p className={cn(FIGURE, 'text-[24px] leading-none')} data-testid="review-count">
            {t('home.review.count', { count: total })}
          </p>
          {!first && cashFirst && (
            <p className="min-w-0 truncate text-[13px] text-ink-2">{occurrenceQuestion(cashFirst)}</p>
          )}
          {first && (
            <p className="flex min-w-0 items-baseline gap-2 text-[13px] text-ink-2">
              <span className="shrink-0 font-semibold">{KIND_LABELS[first.kind]}</span>
              <span className="min-w-0 truncate">{first.merchant}</span>
              <span className="shrink-0 tabular-nums">{mainAmountText(first)}</span>
            </p>
          )}
        </>
      )}
      {line && !(review.isPending || cash.isPending) && <ProposalsRow line={line} />}
    </Card>
  )
}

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
