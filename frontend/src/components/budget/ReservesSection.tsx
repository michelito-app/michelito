import { useState } from 'react'
import { SectionCard } from '@/components/calm/SectionCard'
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD_LINK, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { Category } from '@/lib/api'
import {
  bodyFromSuggestion,
  type ReserveBody,
  type Reserves,
  type ReserveSuggestion,
  suggestionText,
} from '@/lib/budget'
import { useChangeReserve } from '@/lib/budgetQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { RESERVES_ANCHOR } from '@/lib/discovery'
import { useScrollToHash } from '@/lib/useScrollToHash'
import { cn } from '@/lib/utils'
import { ReserveForm } from './ReserveForm'
import { ReserveRow } from './ReserveRow'

interface ReservesSectionProps {
  data: Reserves
  categories: readonly Category[]
  /** This month (YYYY-MM). */
  today: string
  selection: Selection
}

/** "Reserves": one line of explanation, the pending suggestions, then one row per reserve with
 * its progress ring; "New" opens the form. */
export function ReservesSection({ data, categories, today, selection }: ReservesSectionProps) {
  const [creating, setCreating] = useState(false)
  useScrollToHash(RESERVES_ANCHOR)
  const change = useChangeReserve()
  const save = (body: ReserveBody) =>
    change.mutate({ action: 'create', body }, { onSuccess: () => setCreating(false) })
  return (
    <SectionCard
      id={RESERVES_ANCHOR}
      title={t('budget.reserves.title')}
      aside={
        <button
          type="button"
          aria-label={t('budget.reserves.new')}
          aria-expanded={creating}
          className={cn(CARD_LINK, 'bg-transparent')}
          onClick={() => setCreating((value) => !value)}
        >
          {t('budget.reserves.newLink')}
        </button>
      }
    >
      <p className={cn(NOTE, 'mt-1.5 text-[14.5px]')}>
        {t('budget.reserves.helpShort')}
        {data.items.length > 0 &&
          ` ${unbreakableDop(t('budget.reserves.monthlyShort', { amount: formatDop(data.monthly_cents) }))}`}
      </p>
      {creating && (
        <div className="mt-3.5">
          <ReserveForm
            categories={categories}
            today={today}
            busy={change.isPending}
            error={change.isError ? change.error.message : null}
            onSave={save}
            onCancel={() => setCreating(false)}
          />
        </div>
      )}
      {data.suggestions.length > 0 && <Suggestions items={data.suggestions} />}
      {data.items.length > 0 ? (
        <ul className="mt-1 flex flex-col">
          {data.items.map((reserve) => (
            <ReserveRow
              key={reserve.id}
              reserve={reserve}
              categories={categories}
              today={today}
              selection={selection}
            />
          ))}
        </ul>
      ) : (
        !creating && <p className={cn(NOTE, 'mt-3')}>{t('budget.reserves.none')}</p>
      )}
    </SectionCard>
  )
}

function Suggestions({ items }: { items: ReserveSuggestion[] }) {
  const change = useChangeReserve()
  return (
    <div role="group" aria-label={t('budget.suggestions.label')} className="mt-3.5 flex flex-col gap-2">
      <h3 className="text-[13px] font-bold text-ink-soft">{t('budget.suggestions.title')}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.key} aria-label={item.name} className="flex flex-col gap-2 rounded-tile bg-ground p-3">
            <p className="text-[15px] font-bold leading-[1.4] text-ink">{unbreakableDop(suggestionText(item))}</p>
            <p className={NOTE}>{item.reason}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={BUTTON_PRIMARY}
                aria-label={t('budget.suggestions.createLabel', { name: item.name })}
                disabled={change.isPending}
                onClick={() => change.mutate({ action: 'create', body: bodyFromSuggestion(item) })}
              >
                {t('budget.form.create')}
              </button>
              <button
                type="button"
                className={BUTTON_QUIET}
                aria-label={t('budget.suggestions.dismissLabel', { name: item.name })}
                disabled={change.isPending}
                onClick={() => change.mutate({ action: 'dismiss', key: item.key, name: item.name })}
              >
                {t('budget.suggestions.dismiss')}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {change.isError && (
        <p role="alert" className="text-[13px] text-over-ink">
          {t('budget.saveError', { message: change.error.message })}
        </p>
      )}
    </div>
  )
}
