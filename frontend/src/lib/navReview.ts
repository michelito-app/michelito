// The number beside Review in the menu: what waits in the newest month (with the cash account's
// questions, as the Review screen counts them) plus the AI's open proposals, so the Review screen
// can be found without the Summary's card.
import { cashReviewCount } from './cashBox'
import { useProposals } from './proposals'
import { useCashBox, useMonths, useReview } from './queries'

interface HasStatus {
  status: string
}

/** Items to review (null while unknown) plus the open proposals (undefined while unknown). */
export function navReviewCount(items: number | null, proposals: readonly HasStatus[] | undefined): number {
  const open = (proposals ?? []).filter((p) => p.status === 'open').length
  return (items ?? 0) + open
}

/** The menu's count, for all accounts and the newest month (the Review screen's default). */
export function useNavReviewCount(): number {
  const months = useMonths()
  const newest = months.data?.[0]?.month ?? ''
  const review = useReview(newest, null, newest !== '')
  const cash = useCashBox()
  const proposals = useProposals()
  const items = review.data ? review.data.length + cashReviewCount(cash.data) : null
  return navReviewCount(items, proposals.data)
}
