import {
  CalendarRange,
  ChartColumn,
  Ellipsis,
  FileUp,
  FlaskConical,
  HandCoins,
  History,
  Lock,
  PiggyBank,
  Repeat,
  Settings,
  Shapes,
  Sprout,
  Tags,
  Users,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, type SyntheticEvent, useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { CrashScreen } from '@/components/CrashScreen'
import { DemoBanner } from '@/components/demo/DemoBanner'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { OfflineBanner } from '@/components/OfflineBanner'
import { SaveFailedToast } from '@/components/SaveFailedToast'
import { ThemeSwitch } from '@/components/ThemeSwitch'
import { SampleBand } from '@/components/onboarding/SampleBand'
import { FOCUS } from '@/components/summary/styles'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { t } from '@/i18n'
import { countVisit, isDemo, isHosted, productName, useMode } from '@/lib/demo'
import { useMonthSwipeArea } from '@/lib/monthSwipe'
import { type NavMonthContext, navHref } from '@/lib/navMonth'
import { linkPath, prefetchScreen } from '@/lib/navPrefetch'
import { useScrollMemory, useScrollToTopOnNewScreen } from '@/lib/scrollMemory'
import { cn } from '@/lib/utils'

const ICON = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

/** Where an item lives: the four main sections (the phone's bar), the money sections, or
 * settings and data. */
type NavGroup = 'main' | 'money' | 'data'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  group: NavGroup
  /** The route colour of a main section (a CSS variable): its band in the bar, its icon in the
   * sidebar. */
  route?: string
}

const NAV: NavItem[] = [
  {
    to: '/',
    label: t('shell.nav.summary'),
    icon: (
      <svg {...ICON}>
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
    group: 'main',
    route: 'var(--route-red)',
  },
  {
    to: '/transactions',
    label: t('shell.nav.transactions'),
    icon: (
      <svg {...ICON}>
        <path d="M8 6h13M8 12h13M8 18h13" />
        <circle cx="4" cy="6" r="1" />
        <circle cx="4" cy="12" r="1" />
        <circle cx="4" cy="18" r="1" />
      </svg>
    ),
    group: 'main',
    route: 'var(--route-mango-ink)',
  },
  {
    to: '/budget',
    label: t('shell.nav.budget'),
    icon: <PiggyBank size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'main',
    route: 'var(--route-green)',
  },
  {
    to: '/reports',
    label: t('shell.nav.reports'),
    icon: <ChartColumn size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'main',
    route: 'var(--route-blue)',
  },
  {
    to: '/pending',
    label: t('shell.nav.pending'),
    icon: <HandCoins size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'money',
  },
  {
    to: '/shared',
    label: t('shell.nav.shared'),
    icon: <Users size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'money',
  },
  {
    to: '/investments',
    label: t('shell.nav.investments'),
    icon: <Sprout size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'money',
  },
  {
    to: '/recurring',
    label: t('shell.nav.recurring'),
    icon: <Repeat size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'money',
  },
  {
    to: '/installments',
    label: t('shell.nav.installments'),
    icon: <CalendarRange size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'money',
  },
  {
    to: '/accounts',
    label: t('shell.nav.accounts'),
    icon: (
      <svg {...ICON}>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20M6 15h4" />
      </svg>
    ),
    group: 'money',
  },
  {
    to: '/tags',
    label: t('tags.nav'),
    icon: <Tags size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'data',
  },
  {
    to: '/categories',
    label: t('shell.nav.categories'),
    icon: <Shapes size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'data',
  },
  {
    to: '/log',
    label: t('shell.nav.log'),
    icon: <History size={18} strokeWidth={2} aria-hidden="true" />,
    group: 'data',
  },
]

// In the demo, the sample statement (locally it is imported with `michelito import`); in hosted
// mode, uploading statements (the same screen as the gate).
const IMPORT_NAV: NavItem = {
  to: '/import',
  label: t('shell.nav.import'),
  icon: <FileUp size={18} strokeWidth={2} aria-hidden="true" />,
  group: 'data',
}

// Only in hosted mode: the account and its devices.
const SETTINGS_NAV: NavItem = {
  to: '/settings',
  label: t('auth.shell.settings'),
  icon: <Settings size={18} strokeWidth={2} aria-hidden="true" />,
  group: 'data',
}

/** The footnote under the menu: where the data lives in each mode. */
function ModeNote({ demo, hosted }: { demo: boolean; hosted: boolean }) {
  if (demo) {
    return (
      <>
        <FlaskConical size={14} aria-hidden="true" />
        {t('shell.publicDemo')}
      </>
    )
  }
  return (
    <>
      <Lock size={14} aria-hidden="true" />
      {hosted ? t('auth.shell.signedIn') : t('shell.localOnly')}
    </>
  )
}

/** The mark: an ink route plate with the month's route in mango and today's stop. Compact on a
 * phone, where it heads the page (there is no sidebar). */
function Logo({ name, compact = false }: { name: string; compact?: boolean }) {
  const size = compact ? 22 : 28
  return (
    <div className={cn('flex items-center', compact ? 'gap-2' : 'gap-2.5 px-3 pt-1 pb-6')}>
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <rect width="28" height="28" rx="6" fill="var(--band)" />
        <path
          d="M6 19l5-6 4 3 5-7"
          stroke="var(--route-mango)"
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="9" r="2.6" fill="var(--band)" stroke="var(--band-foreground)" strokeWidth="1.6" />
      </svg>
      <span
        className={cn(
          'font-heading font-extrabold tracking-wide uppercase',
          compact ? 'text-[17px] leading-none' : 'text-[20px]',
        )}
      >
        {name}
      </span>
    </div>
  )
}

/** The heading of a group of sections, in the sidebar and in the «More» sheet. */
const GROUP_LABEL: Record<Exclude<NavGroup, 'main'>, string> = {
  money: t('shell.nav.groupMoney'),
  data: t('shell.nav.groupData'),
}
const GROUP_HEADING =
  'px-3 pt-5 pb-1.5 font-heading text-[13px] font-bold tracking-[0.08em] text-muted-foreground uppercase'

/** A sidebar link: the main sections paint their icon in their route colour when active. */
function SideLink({ item, navMonth }: { item: NavItem; navMonth: string | null }) {
  const { to, label, icon, route } = item
  return (
    <NavLink
      to={navHref(to, navMonth)}
      end={to === '/'}
      className={({ isActive }) =>
        cn(
          'flex min-h-11 items-center gap-3 rounded-md px-3 text-sm no-underline',
          FOCUS,
          isActive ? 'bg-secondary font-semibold text-foreground' : 'font-medium text-ink-2 hover:bg-muted',
        )
      }
      style={({ isActive }) => (isActive && route ? { ['--nav-icon' as string]: route } : undefined)}
    >
      <span className="text-[var(--nav-icon,currentColor)]">{icon}</span>
      {label}
    </NavLink>
  )
}

/** Sidebar + content; on phones (below `md`) a bottom bar replaces the sidebar. While Summary or Transactions
 * look at a month other than the default one, their links carry it (`?month=`). */
export function AppShell() {
  const [navMonth, setNavMonth] = useState<string | null>(null)
  // Stable: changing the menu's month does not re-render the page.
  const context = useMemo<NavMonthContext>(() => ({ setNavMonth }), [])
  const mode = useMode()
  const demo = isDemo(mode)
  const { pathname, search } = useLocation()
  useScrollToTopOnNewScreen()
  // Every screen: going back returns to where its list was.
  useScrollMemory()
  // A sideways swipe anywhere on the page changes the month of a screen that shows one.
  const swipeArea = useRef<HTMLElement>(null)
  const swipeContent = useRef<HTMLDivElement>(null)
  useMonthSwipeArea(swipeArea, swipeContent)
  const queryClient = useQueryClient()
  // A link pressed or pointed at (the menu, the bottom bar, a card): its screen's first question
  // is asked before the screen is there.
  const fetchAhead = (event: SyntheticEvent) => {
    const path = linkPath(event.target, window.location.origin)
    if (path !== null && path !== pathname) prefetchScreen(queryClient, path)
  }
  useEffect(() => {
    if (demo) countVisit(pathname)
  }, [demo, pathname])
  const hosted = isHosted(mode)
  const nav = demo ? [...NAV, IMPORT_NAV] : hosted ? [...NAV, IMPORT_NAV, SETTINGS_NAV] : NAV
  const shell = (
    <div
      className={cn('flex flex-wrap items-stretch', demo ? 'flex-1' : 'min-h-screen')}
      onPointerDown={fetchAhead}
      onMouseOver={fetchAhead}
      onFocus={fetchAhead}
    >
      <nav
        aria-label={t('shell.nav.label')}
        className="flex max-w-full max-md:hidden flex-[1_1_232px] flex-col gap-1 border-r border-border bg-card px-4 py-6"
      >
        <Logo name={productName(mode)} />
        {nav
          .filter((item) => item.group === 'main')
          .map((item) => (
            <SideLink key={item.to} item={item} navMonth={navMonth} />
          ))}
        {(['money', 'data'] as const).map((group) => (
          // A labelled group, not a heading: the page's own h1 stays the first heading.
          <div key={group} role="group" aria-labelledby={`nav-group-${group}`} className="flex flex-col gap-1">
            <span id={`nav-group-${group}`} className={GROUP_HEADING}>
              {GROUP_LABEL[group]}
            </span>
            {nav
              .filter((item) => item.group === group)
              .map((item) => (
                <SideLink key={item.to} item={item} navMonth={navMonth} />
              ))}
          </div>
        ))}
        <ThemeSwitch className="mt-auto px-3 pt-6" />
        <div className="flex items-center gap-2 px-3 pt-4 text-xs text-muted-foreground">
          <ModeNote demo={demo} hosted={hosted} />
        </div>
      </nav>
      <main ref={swipeArea} className="flex min-w-0 overflow-x-clip flex-[999_1_560px] flex-col gap-6 px-4 pt-3 pb-12 max-md:pb-[calc(var(--bottom-bar)+env(safe-area-inset-bottom)+1.5rem)] sm:px-10 md:pt-8">
        {/* The wordmark on a phone, small and above the page: the sidebar that carries it is hidden. */}
        <div data-testid="phone-wordmark" className="-mb-3 md:hidden">
          <Logo name={productName(mode)} compact />
        </div>
        <OfflineBanner />
        <div ref={swipeContent} className="flex min-w-0 flex-col gap-6">
          <ErrorBoundary resetKey={`${pathname}${search}`} fallback={(error) => <CrashScreen error={error} />}>
            <Outlet context={context} />
          </ErrorBoundary>
        </div>
      </main>
      <BottomBar nav={nav} navMonth={navMonth} demo={demo} hosted={hosted} />
      <SaveFailedToast />
    </div>
  )
  if (!demo) return shell
  // In the demo the notice header goes on top of everything and the rest fills what is left.
  return (
    <div className="flex min-h-screen flex-col">
      {mode.return_url && <SampleBand returnUrl={mode.return_url} />}
      <DemoBanner />
      {shell}
    </div>
  )
}

interface BottomBarProps {
  nav: NavItem[]
  navMonth: string | null
  demo: boolean
  hosted: boolean
}

const BAR_ITEM =
  'relative flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 pt-1 font-heading text-[13px] leading-tight tracking-[0.01em] no-underline'

/** The route band over the active bar item: the section's colour (ink for «More»). */
function RouteBand({ color }: { color: string }) {
  return (
    <span aria-hidden="true" className="absolute inset-x-2 top-0 h-[3px] rounded-b-sm" style={{ background: color }} />
  )
}

/** Phone navigation, fixed at the bottom (above the home indicator): the four main sections,
 * each with its route colour, and "More", a sheet with the other sections in two groups. */
function BottomBar({ nav, navMonth, demo, hosted }: BottomBarProps) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const main = nav.filter((item) => item.group === 'main')
  const rest = nav.filter((item) => item.group !== 'main')
  const inRest = rest.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  return (
    <>
      <nav
        aria-label={t('shell.nav.label')}
        data-bottom-bar=""
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="flex h-[calc(var(--bottom-bar)-1px)] items-stretch gap-1 px-1.5 pb-1.5">
          {main.map(({ to, label, icon, route }) => (
            <li key={to} className="flex min-w-0 flex-1">
              <NavLink
                to={navHref(to, navMonth)}
                end={to === '/'}
                className={({ isActive }) =>
                  cn(BAR_ITEM, FOCUS, isActive ? 'font-semibold text-foreground' : 'font-medium text-ink-2')
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && route && <RouteBand color={route} />}
                    {icon}
                    <span className="max-w-full truncate">{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li className="flex min-w-0 flex-1">
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-current={inRest ? 'page' : undefined}
              onClick={() => setOpen(true)}
              className={cn(
                BAR_ITEM,
                FOCUS,
                'w-full cursor-pointer',
                inRest ? 'font-semibold text-foreground' : 'font-medium text-ink-2',
              )}
            >
              {inRest && <RouteBand color="var(--foreground)" />}
              <Ellipsis size={18} strokeWidth={2} aria-hidden="true" />
              <span className="max-w-full truncate">{t('shell.nav.more')}</span>
            </button>
          </li>
        </ul>
      </nav>
      {open && (
        <BottomSheet title={t('shell.nav.moreTitle')} onClose={() => setOpen(false)}>
          {(['money', 'data'] as const).map((group) => (
            <section key={group} className="flex flex-col gap-1.5">
              <h3 className="font-heading text-[13px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                {GROUP_LABEL[group]}
              </h3>
              <ul className="grid grid-cols-2 gap-1.5">
                {rest
                  .filter((item) => item.group === group)
                  .map(({ to, label, icon }) => (
                    <li key={to} className="flex min-w-0">
                      <NavLink
                        to={navHref(to, navMonth)}
                        onClick={() => setOpen(false)}
                        className={({ isActive }) =>
                          cn(
                            'flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md border border-border px-3 text-sm no-underline',
                            FOCUS,
                            isActive ? 'bg-secondary font-semibold text-foreground' : 'font-medium text-ink-2',
                          )
                        }
                      >
                        {icon}
                        <span className="truncate">{label}</span>
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
          <ThemeSwitch />
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ModeNote demo={demo} hosted={hosted} />
          </p>
        </BottomSheet>
      )}
    </>
  )
}
