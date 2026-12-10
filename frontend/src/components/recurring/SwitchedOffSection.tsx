import { FoldLine } from '@/components/calm/FoldLine'
import { t } from '@/i18n'
import type { Recurring, RecurringItem } from '@/lib/api'
import { RecurringList } from './GroupSection'

interface SwitchedOffSectionProps {
  items: RecurringItem[]
  month: string | null
  firstMonth: string | null
  overview: Recurring
  today: string
}

/** Inactive, cancelled and ended charges, collapsed at the end; each keeps its menu. */
export function SwitchedOffSection({ items, ...rest }: SwitchedOffSectionProps) {
  const title = t('recurring.off.title', { count: items.length })
  return (
    <section aria-label={title} className="max-w-[960px]">
      <FoldLine label={title}>
        <div className="rounded-card bg-card px-4 pb-1.5 shadow-card">
          <RecurringList items={items} {...rest} />
        </div>
      </FoldLine>
    </section>
  )
}
