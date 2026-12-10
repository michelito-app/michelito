import type { Transactions } from '@/lib/api'
import { historyTotalsParts } from '@/lib/transactions'

/** N results · RD$ X spent · income · US$ without a rate · from month A to month B (the line under
 * a whole-history search's headline; amounts in ink 700 through the headline's `<b>`). */
export function HistoryTotals({ data }: { data: Transactions }) {
  const parts = historyTotalsParts(data)
  return (
    <>
      {parts.count}
      {parts.total && (
        <>
          {' · '}
          <b className="tabular-nums whitespace-nowrap">{parts.total}</b>
        </>
      )}
      {parts.income && (
        <>
          {' · '}
          <span className="whitespace-nowrap">{parts.income}</span>
        </>
      )}
      {parts.unconverted && <> · {parts.unconverted}</>}
      {parts.span && <> · {parts.span}</>}
    </>
  )
}
