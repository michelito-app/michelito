import { DateTiles } from '@/components/calm/DateTiles'
import { SectionCard } from '@/components/calm/SectionCard'
import { t } from '@/i18n'
import { upcomingLabel, type Upcoming } from '@/lib/debts'
import { formatMoney } from '@/lib/links'
import { shortName } from '@/lib/recurring'

/** "Coming up": the nearest installments as tiles (their day, a short name, the amount), like
 * Recurring's; the nearest one has its day in the watch ink. `today` is the server's. Nothing
 * when none has a day. */
export function ComingUpCard({ next, today }: { next: readonly Upcoming[]; today: string }) {
  if (next.length === 0) return null
  return (
    <SectionCard title={t('installments.comingUp')}>
      <div data-coming-up="">
        <DateTiles
          tiles={next.map((one, index) => ({
            key: one.key,
            label: upcomingLabel(one.day, today),
            name: <span title={one.name}>{shortName(one.name)}</span>,
            caption: formatMoney(one.cents, one.currency),
            due: index === 0,
          }))}
        />
      </div>
    </SectionCard>
  )
}
