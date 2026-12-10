import { DateTiles } from '@/components/calm/DateTiles'
import { SectionCard } from '@/components/calm/SectionCard'
import { t } from '@/i18n'
import { tileDate } from '@/lib/calm'
import type { RecurringItem } from '@/lib/api'
import { displayName } from '@/lib/displayName'
import { chargeText, comingUp, shortName } from '@/lib/recurring'

/** "Coming up": the three nearest charges as tiles (their day, a short name, the amount); the
 * nearest one has its day in the watch ink. Nothing when no active charge has a next date. */
export function ComingUpCard({ items }: { items: readonly RecurringItem[] }) {
  const next = comingUp(items)
  if (next.length === 0) return null
  return (
    <SectionCard title={t('recurring.comingUp')} className="max-w-[960px]">
      <div data-coming-up="">
        <DateTiles
          tiles={next.map(({ item, day }, index) => ({
            key: `${item.merchant}|${item.currency}`,
            label: tileDate(day),
            name: <span title={displayName(item.name)}>{shortName(item.name)}</span>,
            caption: chargeText(item),
            due: index === 0,
          }))}
        />
      </div>
    </SectionCard>
  )
}
