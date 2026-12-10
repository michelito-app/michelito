import { Users } from 'lucide-react'
import { ROW_DIVIDER } from '@/components/summary/styles'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { t } from '@/i18n'
import { formatMoney, shortDay } from '@/lib/links'
import { type SharedItem, afterLine, paymentLine, sharedHeading, sharesLine } from '@/lib/proposals'
import { cn } from '@/lib/utils'

interface Props {
  item: SharedItem
  on: boolean
  onChange: (on: boolean) => void
}

/** One group of a shared proposal, ticked or unticked whole: the group (new or existing), the
 * people (new ones, ones who join), each expense with everyone's share, each payment, and each
 * person's balance once applied. The reason and the names come from the AI or the bank: text. */
export function SharedItemRow({ item, on, onChange }: Props) {
  const label = `proposal-shared-${item.id}`
  const preview = item.preview
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-start gap-3 py-3')} data-testid="proposal-shared">
      <Checkbox aria-labelledby={label} checked={on} onCheckedChange={(value) => onChange(value === true)} className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span id={label} className="flex items-center gap-2 text-sm font-semibold">
          <Users size={16} aria-hidden="true" className="shrink-0 text-primary" />
          <span className="truncate">{preview ? sharedHeading(preview) : item.reason}</span>
        </span>
        {item.reason && preview && <p className="text-xs text-ink-2">{item.reason}</p>}
        {preview?.error && (
          <p role="note" className="text-xs font-semibold text-destructive" data-testid="proposal-shared-stale">
            {t('connector.proposals.shared.stale', { reason: preview.error })}
          </p>
        )}
        {preview && !preview.error && (
          <>
            {preview.people.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" data-testid="proposal-shared-people">
                <span className="text-xs text-muted-foreground">{t('connector.proposals.shared.people')}:</span>
                {preview.people.map((person) => (
                  <span key={`${person.contact_id ?? 'new'}-${person.name}`} className="flex items-center gap-1 text-xs">
                    <span className="font-medium">{person.name}</span>
                    {person.new && <Badge variant="secondary">{t('connector.proposals.shared.newPerson')}</Badge>}
                    {person.joins && <Badge variant="secondary">{t('connector.proposals.shared.joins')}</Badge>}
                  </span>
                ))}
              </div>
            )}
            <ul className="flex flex-col gap-1 text-xs text-ink-2">
              {preview.entries.map((entry) => (
                <li key={`e${entry.id}`} className="flex flex-col" data-testid="proposal-shared-entry">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-medium text-ink">{entry.description}</span>
                    <span className="shrink-0 tabular-nums">{formatMoney(entry.amount_cents, entry.currency)}</span>
                  </span>
                  <span>
                    {shortDay(entry.day)} · {sharesLine(entry)}
                  </span>
                </li>
              ))}
              {preview.payments.map((payment) => (
                <li key={`p${payment.id}`} data-testid="proposal-shared-payment">
                  {paymentLine(payment)} · {shortDay(payment.day)}
                </li>
              ))}
            </ul>
            {preview.after.length > 0 && (
              <p className="text-xs" data-testid="proposal-shared-after">
                <span className="font-semibold">{t('connector.proposals.shared.after')}:</span>{' '}
                {preview.after.map(afterLine).join(' · ')}
              </p>
            )}
          </>
        )}
        {item.status === 'failed' && item.message && <p className="text-xs text-destructive">{item.message}</p>}
      </div>
    </li>
  )
}
