import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { BODY, CARD_LINK } from '@/components/calm/styles'
import { t } from '@/i18n'
import { sinceText, sinceTitle } from '@/lib/summaryTurn'
import type { Since } from '@/lib/today'
import { cn } from '@/lib/utils'
import { emphasize } from '@/lib/summaryHeadline'
import { Segments } from './Segments'

/** Share of the card that must be on screen for it to count as seen. */
const SEEN_SHARE = 0.5

interface SinceCardProps {
  since: Since
  today: string
  /** Where «See all» leads (the month's expenses). */
  href: string
  /** The card was on screen: what it shows becomes seen when the person leaves. */
  onShown: (since: Since) => void
  /** «See all»: mark it seen now (the link then goes). */
  onOpen: (since: Since) => void
  className?: string
}

/** «Since yesterday»: how many expenses arrived since the last visit, for how much, and the
 * largest. It survives a glance: it only counts as seen once the person opens it or leaves the
 * Summary after it was on screen. */
export function SinceCard({ since, today, href, onShown, onOpen, className }: SinceCardProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onShown(since)
      },
      { threshold: SEEN_SHARE },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [since, onShown])
  const text = sinceText(since)
  return (
    <div ref={ref} data-card="since" className={cn('flex min-w-0 flex-col', className)}>
      <SectionCard
        title={sinceTitle(since.visited_at ?? today, today)}
        className="flex-1"
        aside={
          <Link to={href} className={CARD_LINK} onClick={() => onOpen(since)}>
            {t('home.calm.since.all', { count: since.count })}
          </Link>
        }
      >
        <p className={cn(BODY, 'mt-1.5')}>
          <Segments parts={emphasize(text.lead, text.amount)} />
          {text.largest && ` ${text.largest}`}
        </p>
      </SectionCard>
    </div>
  )
}
