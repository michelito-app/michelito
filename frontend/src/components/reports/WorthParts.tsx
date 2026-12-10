import { SectionCard } from '@/components/calm/SectionCard'
import { NOTE, ROW_AMOUNT } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { NetWorth } from '@/lib/api'
import { formatDop, unbreakableDop } from '@/lib/money'
import { groupName, type Side, shares } from '@/lib/netWorth'
import { cn } from '@/lib/utils'

/** Each side's colours, largest part first: the teals for what you have, the over colour and a
 * muted amber for what you owe. */
const COLORS: Record<Side, readonly string[]> = {
  asset: ['var(--teal)', 'var(--teal-light)', 'var(--ink-soft)', 'var(--track)', 'var(--chip-ink)'],
  debt: ['var(--over-ink)', 'color-mix(in oklch, var(--watch-ink) 55%, transparent)', 'var(--ink-soft)'],
}

function colorAt(side: Side, index: number): string {
  const palette = COLORS[side]
  return palette[Math.min(index, palette.length - 1)]
}

/** «What you have and what you owe»: each side's total, a 12 px stacked bar and one row per part
 * with its dot. */
export function WorthParts({ worth }: { worth: NetWorth }) {
  return (
    <SectionCard title={t('reports.worth.partsTitle')}>
      <Side worth={worth} side="asset" />
      <div className="mt-5 border-t border-track pt-4">
        <Side worth={worth} side="debt" />
      </div>
    </SectionCard>
  )
}

function Side({ worth, side }: { worth: NetWorth; side: Side }) {
  const parts = shares(worth, side)
  const total = side === 'asset' ? worth.assets_cents : worth.debts_cents
  return (
    <section aria-label={side === 'asset' ? t('reports.worth.have') : t('reports.worth.owe')} className="mt-3 first:mt-3">
      <div className="flex items-baseline justify-between gap-3 text-[15px] font-extrabold text-ink">
        <h3>{side === 'asset' ? t('reports.worth.have') : t('reports.worth.owe')}</h3>
        <span className="text-[17px] tabular-nums whitespace-nowrap">{unbreakableDop(formatDop(total))}</span>
      </div>
      {parts.length === 0 ? (
        <p className={cn(NOTE, 'mt-1.5')}>{t('reports.worth.empty')}</p>
      ) : (
        <>
          <div aria-hidden="true" className="mt-2.5 mb-1 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-track">
            {parts.map((part, index) => (
              <span
                key={part.group}
                className="h-full"
                style={{ width: `${part.share * 100}%`, background: colorAt(side, index) }}
              />
            ))}
          </div>
          <ul className="flex flex-col">
            {parts.map((part, index) => (
              <li
                key={part.group}
                className="flex min-h-11 items-center justify-between gap-3 py-[11px] [&+&]:border-t [&+&]:border-line"
              >
                <span className="flex min-w-0 items-center gap-2 text-[15px] text-ink">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: colorAt(side, index) }} />
                  <span className="truncate">{groupName(part.group)}</span>
                </span>
                <span className={ROW_AMOUNT} title={`${Math.round(part.share * 100)} %`}>
                  {unbreakableDop(formatDop(part.total_cents))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
