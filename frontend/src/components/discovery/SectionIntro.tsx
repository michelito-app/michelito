import { type ReactNode, useCallback, useEffect, useId, useRef } from 'react'
import { BUTTON_QUIET, FOCUS } from '@/components/calm/styles'
import { SheetOrInline } from '@/components/ui/sheet-or-inline'
import { PAGE_SUB } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import type { IntroSection } from '@/lib/api'
import { introId } from '@/lib/discovery'
import { type SectionIntroState, useSectionIntro } from '@/lib/discoveryHooks'
import { useMarkSeen, useSetDiscovery } from '@/lib/discoveryQueries'
import { useIsMobile } from '@/lib/useMobile'
import { cn } from '@/lib/utils'

// A 44 px target that takes the room of its 28 px circle (the negative margin).
const HELP_BOX = 'relative -m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full'

// Sections whose «?» should take focus as it appears: the intro that had focus just closed.
// Dropped when the section leaves the screen, so a later visit does not take focus.
const focusOnMount = new Set<IntroSection>()

/** The id of a section's intro, for its «?»'s aria-controls. */
const panelId = (section: IntroSection) => `intro-panel-${section}`

/** Focus back on the section's «?» once its intro closes in place (now if the «?» is on
 * screen, else as soon as it appears), so a keyboard user is not dropped on the page's body. */
function returnFocus(section: IntroSection) {
  const help = document.querySelector<HTMLButtonElement>(`[data-intro-help="${section}"]`)
  if (help) help.focus()
  else focusOnMount.add(section)
}

/** The «?» beside the section's title, once its intro was read: opens it again. */
export function IntroHelp({ intro, className }: { intro: SectionIntroState; className?: string }) {
  const { section } = intro
  useEffect(
    () => () => {
      if (section !== null) focusOnMount.delete(section)
    },
    [section],
  )
  // The «?»'s place is kept while there is none to show yet: the title does not rewrap later.
  if (intro.keepsPlace) return <span aria-hidden="true" className={cn(HELP_BOX, className)} />
  if (intro.mode !== 'known' || intro.section === null) return null
  return <HelpButton section={intro.section} isOpen={intro.isOpen} setOpen={intro.setOpen} className={className} />
}

interface HelpButtonProps {
  section: IntroSection
  isOpen: boolean
  setOpen: (open: boolean) => void
  className?: string
}

function HelpButton({ section, isOpen, setOpen, className }: HelpButtonProps) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focusOnMount.delete(section)) button.current?.focus()
  }, [section])
  const name = t(`discovery.intro.${section}.title`)
  return (
    <button
      ref={button}
      type="button"
      data-testid="intro-help"
      data-intro-help={section}
      aria-label={t('discovery.intro.help', { section: name })}
      aria-expanded={isOpen}
      aria-controls={isOpen ? panelId(section) : undefined}
      onClick={() => setOpen(!isOpen)}
      className={cn(HELP_BOX, 'group', FOCUS, className)}
    >
      <span className="flex size-7 items-center justify-center rounded-full bg-chip text-[15px] font-black text-chip-ink group-hover:bg-[color-mix(in_oklch,var(--chip),var(--ink)_6%)]">
        ?
      </span>
    </button>
  )
}

/** Under the title: the first-visit panel (closed for good with «Entendido»), or the intro the
 * «?» opened again (a bottom sheet on a phone, in place on a computer). */
export function IntroPanel({ intro, className }: { intro: SectionIntroState; className?: string }) {
  const isPhone = useIsMobile()
  const { section } = intro
  if (section === null) return null
  if (intro.mode === 'first') return <FirstIntro section={section} isUnseen={intro.isUnseen} className={className} />
  if (intro.mode !== 'known' || !intro.isOpen) return null
  return <OpenIntro section={section} isPhone={isPhone} setOpen={intro.setOpen} className={className} />
}

interface OpenIntroProps {
  section: IntroSection
  isPhone: boolean
  setOpen: (open: boolean) => void
  className?: string
}

/** The intro the «?» opened again; Escape closes it in place too (the sheet does so itself). */
function OpenIntro({ section, isPhone, setOpen, className }: OpenIntroProps) {
  const close = useCallback(() => {
    setOpen(false)
    // The sheet gives focus back to its opener by itself.
    if (!isPhone) returnFocus(section)
  }, [isPhone, section, setOpen])
  useEffect(() => {
    if (isPhone) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isPhone, close])
  return (
    <SheetOrInline title={t(`discovery.intro.${section}.title`)} onClose={close}>
      <IntroBox
        section={section}
        className={isPhone ? undefined : className}
        inSheet={isPhone}
        action={t('discovery.intro.close')}
        onAction={close}
      />
    </SheetOrInline>
  )
}

interface FirstIntroProps {
  section: IntroSection
  isUnseen: boolean
  className?: string
}

function FirstIntro({ section, isUnseen, className }: FirstIntroProps) {
  const { mutate } = useSetDiscovery()
  const id = introId(section)
  useMarkSeen(id, isUnseen)
  return (
    <IntroBox
      section={section}
      className={className}
      action={t('discovery.intro.ok')}
      onAction={() => {
        mutate({ id, state: 'opened' })
        returnFocus(section)
      }}
    />
  )
}

interface IntroBoxProps {
  section: IntroSection
  action: string
  onAction: () => void
  /** The body of a phone's bottom sheet (no panel of its own, a full-width button). */
  inSheet?: boolean
  className?: string
}

function IntroBox({ section, action, onAction, inSheet = false, className }: IntroBoxProps) {
  const labelId = useId()
  return (
    <section
      id={panelId(section)}
      aria-labelledby={labelId}
      data-testid="section-intro"
      data-section={section}
      className={cn(!inSheet && 'max-w-[680px] rounded-[14px] bg-chip px-4 py-3.5 text-ink', className)}
    >
      <h2 id={labelId} className="sr-only">
        {t('discovery.intro.label', { section: t(`discovery.intro.${section}.title`) })}
      </h2>
      <p className="text-[14.5px] leading-[1.5] text-ink">{t(`discovery.intro.${section}.body`)}</p>
      <p className="mt-2 text-[13.5px] leading-[1.5] text-ink-soft">{t(`discovery.intro.${section}.example`)}</p>
      <button
        type="button"
        onClick={onAction}
        className={cn(inSheet ? cn(BUTTON_QUIET, 'mt-4 w-full') : '-mx-2 mt-1.5 inline-flex min-h-11 items-center rounded-full px-2 text-[13.5px] font-extrabold text-chip-ink', FOCUS)}
      >
        {action}
      </button>
    </section>
  )
}

interface TitleWithIntroProps {
  section: IntroSection
  /** The section shows its empty state (or something more pressing): no intro yet. */
  isHidden?: boolean
  /** The h1's classes. */
  className?: string
  /** The line under the title. */
  sub?: ReactNode
  /** What sits at the row's other end (a picker). */
  aside?: ReactNode
  children: ReactNode
}

/** A section's plain h1 title with its «?» beside it, the line under it, then the intro's panel. */
export function TitleWithIntro({ section, isHidden, className, sub, aside, children }: TitleWithIntroProps) {
  const intro = useSectionIntro(section, isHidden)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className={className}>{children}</h1>
          <IntroHelp intro={intro} />
        </div>
        {aside}
      </div>
      {sub && <p className={PAGE_SUB}>{sub}</p>}
      <IntroPanel intro={intro} className="mt-2" />
    </>
  )
}
