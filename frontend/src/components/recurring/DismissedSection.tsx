import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { BUTTON_QUIET, CARD, FOCUS, NOTE, ROW_NAME } from '@/components/calm/styles'
import { displayName } from '@/lib/displayName'
import { t } from '@/i18n'
import type { RecurringItem } from '@/lib/api'
import { useMarkRecurring } from '@/lib/queries'
import { cadenceText, costLines, lastChargeText, statusBody } from '@/lib/recurring'
import { cn } from '@/lib/utils'

interface DismissedSectionProps {
  items: RecurringItem[]
}

/** The items the user marked as not recurring, a collapsed line at the end; each one can be
 * undone. */
export function DismissedSection({ items }: DismissedSectionProps) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  return (
    <section aria-label={t('recurring.dismissed.label')} className="flex max-w-[960px] flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-tile px-1 text-left text-ink-soft transition-colors hover:text-ink',
          FOCUS,
        )}
      >
        <span className="flex flex-col">
          <span className="text-[14.5px] font-bold">
            {t('recurring.dismissed.title', { count: items.length })}
          </span>
          <span className={NOTE}>
            {t('recurring.dismissed.hint')}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          strokeWidth={2.2}
          className={cn('shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <ul id={listId} className={cn(CARD, 'mt-1 px-4')}>
          {items.map((item) => (
            <DismissedRow key={`${item.merchant}|${item.currency}`} item={item} />
          ))}
        </ul>
      )}
    </section>
  )
}

function DismissedRow({ item }: { item: RecurringItem }) {
  const mark = useMarkRecurring()
  return (
    <li className="flex flex-col gap-2 border-line py-3 [&+&]:border-t">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={cn(ROW_NAME, 'text-ink-soft [overflow-wrap:anywhere]')}>
            {displayName(item.name)}
          </span>
          <span className={NOTE}>
            {costLines(item).main} · {cadenceText(item)} · {lastChargeText(item)}
          </span>
        </span>
        <button
          type="button"
          aria-label={t('recurring.dismissed.undoNamed', { name: item.name })}
          disabled={mark.isPending}
          onClick={() => mark.mutate(statusBody(item, null))}
          className={cn(BUTTON_QUIET, 'cursor-pointer')}
        >
          {mark.isPending ? t('recurring.saving') : t('recurring.undo')}
        </button>
      </div>
      {mark.isError && (
        <p
          role="alert"
          className="rounded-tile bg-over-soft px-3 py-2.5 text-[13px] text-over-ink"
        >
          {t('recurring.undoFailed', { message: mark.error.message })}
        </p>
      )}
    </li>
  )
}
