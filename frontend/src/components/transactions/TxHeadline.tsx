import { Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Headline } from '@/components/calm/Headline'
import { AMOUNT, BUTTON_QUIET } from '@/components/calm/styles'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import type { Transactions } from '@/lib/api'
import { sentenceParts } from '@/lib/transactionsCalm'

interface TxHeadlineProps {
  /** "February, so far" for the month in progress, "The whole history" for all months. */
  title: string
  /** The sentence under it (null while the list loads: its place is kept). */
  sub: ReactNode
  /** The account filter. */
  picker?: ReactNode
  /** "Back to <month>": to the default month, or from the whole history to the month. */
  back?: { label: string; onClick: () => void } | null
}

/** The screen's sentence: the month (or the whole history) and, under it, what the list holds.
 * The screen's name leads the h1 for screen readers. */
export function TxHeadline({ title, sub, picker, back }: TxHeadlineProps) {
  return (
    <header className="flex min-w-0 flex-col gap-3 px-1">
      <Headline
        intro="transactions"
        title={
          <>
            <span className="sr-only">{t('transactions.title')}: </span>
            {title}
          </>
        }
        sub={
          <span aria-live="polite">
            {/* While the list loads, its place: two lines on a phone, one wider. */}
            {sub ?? <span aria-hidden="true" className="block h-[2.8em] sm:h-[1.4em]" />}
          </span>
        }
      />
      {(picker || back) && (
        <div className="flex flex-wrap items-center gap-2">
          {picker}
          {back && (
            <button type="button" onClick={back.onClick} className={BUTTON_QUIET}>
              <Undo2 size={16} strokeWidth={2.2} aria-hidden="true" />
              {back.label}
            </button>
          )}
        </div>
      )}
    </header>
  )
}

const MONEY_KEYS = {
  both: 'transactions.sentence.both',
  spent: 'transactions.sentence.spent',
  income: 'transactions.sentence.income',
} as const

/** "15 transactions. You spent RD$ 61,728 and RD$ 68,961 came in." */
export function MonthSentence({ data }: { data: Transactions }) {
  const parts = sentenceParts(data)
  const amount = (text: string) => <b className={AMOUNT}>{text}</b>
  return (
    <>
      {parts.count}
      {parts.money && (
        <>
          {' '}
          {tn(MONEY_KEYS[parts.money.key], { spent: amount(parts.money.spent), income: amount(parts.money.income) })}
        </>
      )}
      {parts.unconverted && (
        <>
          {' '}
          {tn('transactions.sentence.unconverted', { amount: amount(parts.unconverted) })}
        </>
      )}
    </>
  )
}
