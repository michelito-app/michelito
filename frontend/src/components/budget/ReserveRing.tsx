import { t } from '@/i18n'

const RING_SIZE = 44
const RING_HOLE = 34

/** A small progress ring with the percentage inside (a plan's progress, not money moved). */
export function ReserveRing({ share }: { share: number }) {
  return (
    <span
      role="img"
      aria-label={t('budget.reserve.ring', { share })}
      className="relative flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: RING_SIZE,
        height: RING_SIZE,
        background: `conic-gradient(var(--teal) ${share}%, var(--track) 0)`,
      }}
    >
      <span
        aria-hidden="true"
        className="flex items-center justify-center rounded-full bg-card text-[12px] font-extrabold text-ink tabular-nums"
        style={{ width: RING_HOLE, height: RING_HOLE }}
      >
        {share}%
      </span>
    </span>
  )
}
