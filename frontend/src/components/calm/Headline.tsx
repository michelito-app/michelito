import { type ReactNode, useEffect, useRef } from 'react'
import { IntroHelp, IntroPanel } from '@/components/discovery/SectionIntro'
import { useSectionIntro } from '@/lib/discoveryHooks'
import type { IntroSection } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BODY, HEADLINE } from './styles'

interface HeadlineProps {
  /** The screen's sentence, in the product's voice ("You are about the same as in January."). */
  title: ReactNode
  /** One sentence under it that says what was compared and what was left out (amounts in `<b>`). */
  sub?: ReactNode
  /** What goes under the sentence: the two bars, a segmented control… */
  children?: ReactNode
  className?: string
  /** The section whose intro goes with the sentence: its «?» beside it, its panel under the block. */
  intro?: IntroSection
  /** The section shows its empty state (or something more pressing): no intro yet. */
  introHidden?: boolean
}

/** The block that leads a calm screen: the h1 sentence and its sub-line. Never coloured by the
 * verdict: a hard month reads in the same ink as a good one. The h1 takes focus when the screen
 * opens, so a screen reader announces where the route change landed. */
export function Headline({ title, sub, children, className, intro: section, introHidden }: HeadlineProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const intro = useSectionIntro(section ?? null, introHidden)
  useEffect(() => {
    // Only when the route change left focus behind (on the page or the menu link just used): the
    // sentence can mount after its data loads, and must not pull focus out of an open month grid.
    const active = document.activeElement
    const isLeftBehind = active === null || active === document.body || active.closest('nav') !== null
    if (isLeftBehind) heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section className={cn('flex min-w-0 flex-col', className)} data-headline="">
      <div className="flex items-start justify-between gap-3">
        <h1 ref={heading} tabIndex={-1} className={cn(HEADLINE, 'min-w-0 outline-none')}>
          {title}
        </h1>
        <IntroHelp intro={intro} className="mt-[-2px]" />
      </div>
      {sub && <p className={cn(BODY, 'mt-2.5')}>{sub}</p>}
      {children}
      <IntroPanel intro={intro} className="mt-3.5" />
    </section>
  )
}
