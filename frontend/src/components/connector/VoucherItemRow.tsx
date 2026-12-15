import { StatusPill } from '@/components/calm/StatusPill'
import { ROW_DIVIDER } from '@/components/summary/styles'
import { Checkbox } from '@/components/ui/checkbox'
import { t } from '@/i18n'
import { shortDay } from '@/lib/links'
import { type VoucherItem, voucherHeading } from '@/lib/proposals'
import { cn } from '@/lib/utils'

interface Props {
  item: VoucherItem
  /** Who read it (the proposal's source, e.g. the AI). */
  source: string
  on: boolean
  onChange: (on: boolean) => void
}

/** One transfer voucher of a proposal, ticked or not: who read it, what it records («Recibiste
 * RD$ 2,500.00 de Ana»), and its account, day, reference and group. The names and the reason come
 * from the AI's reading of an image: text. */
export function VoucherItemRow({ item, source, on, onChange }: Props) {
  const label = `proposal-voucher-${item.id}`
  const preview = item.preview
  return (
    <li className={cn(ROW_DIVIDER, 'flex items-start gap-3 py-3')} data-testid="proposal-voucher">
      <Checkbox aria-labelledby={label} checked={on} onCheckedChange={(value) => onChange(value === true)} className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <StatusPill tone="good" size="small" className="self-start">
          {t('vouchers.proposal.kind', { source })}
        </StatusPill>
        <span id={label} className="text-[15px] font-bold break-words text-ink">
          {preview ? voucherHeading(preview) : item.reason}
        </span>
        {item.reason && preview && <p className="text-xs text-ink-2">{item.reason}</p>}
        {preview?.error && (
          <p role="note" className="text-xs font-semibold text-destructive" data-testid="proposal-voucher-stale">
            {t('vouchers.proposal.stale', { reason: preview.error })}
          </p>
        )}
        {preview && (
          <dl className="flex flex-col gap-0.5 text-[13px]">
            <Line term={t('vouchers.proposal.account')}>
              {preview.to_account_label
                ? t('vouchers.row.own', { from: preview.account_label, to: preview.to_account_label })
                : preview.account_label}
            </Line>
            <Line term={t('vouchers.proposal.day')}>{shortDay(preview.day)}</Line>
            {preview.reference && <Line term={t('vouchers.proposal.reference')}>{preview.reference}</Line>}
            {preview.group_name && <Line term={t('vouchers.proposal.group')}>{preview.group_name}</Line>}
          </dl>
        )}
        {item.status === 'failed' && item.message && <p className="text-xs text-destructive">{item.message}</p>}
      </div>
    </li>
  )
}

function Line({ term, children }: { term: string; children: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-soft">{term}</dt>
      <dd className="min-w-0 text-right font-semibold break-words text-ink">{children}</dd>
    </div>
  )
}
