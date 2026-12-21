import { Link } from 'react-router'
import { FOCUS } from '@/components/summary/styles'
import { SECTION, SECTION_TITLE } from '@/components/transactions/linkParts'
import type { Tx } from '@/lib/api'
import { bankReversalView } from '@/lib/bankReversal'
import { cn } from '@/lib/utils'

/** In the detail of a bank debit given back by a "DEV ..." credit, or of that credit: the other
 * half, what the pair means (they cancel out) and the way to it. Nothing for any other row. */
export function BankReversalSection({ tx }: { tx: Tx }) {
  const view = bankReversalView(tx)
  if (!view) return null
  return (
    <section aria-label={view.title} className={SECTION} data-testid="bank-reversal">
      <h3 className={SECTION_TITLE}>{view.title}</h3>
      <p className="text-[13px] text-ink-2">{view.body}</p>
      <Link
        to={view.href}
        className={cn(
          'inline-flex h-11 items-center self-start rounded-xl border border-input bg-card px-4 text-sm font-semibold text-ink-2 no-underline hover:bg-muted',
          FOCUS,
        )}
      >
        {view.linkText}
      </Link>
    </section>
  )
}
