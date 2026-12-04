// What a screen asks first, fetched as soon as a link to it is pressed (or pointed at): by the
// time the screen mounts its answer is already on the way, or in. Only the cheap, fixed questions
// (lists the screen always needs), and only when nothing is in memory yet: what is there shows at
// once and the screen refreshes it itself.
import type { FetchQueryOptions, QueryClient } from '@tanstack/react-query'
import { readStored } from './accountFilter'
import { browserOnline } from './connection'
import { installmentsOptions } from './installmentQueries'
import { loansOptions } from './loanQueries'
import { accountsOptions, categoriesOptions, monthsOptions, netWorthOptions } from './queries'
import { sharedHomeOptions } from './sharedQueries'
import type { Prefetch } from './summaryPrefetch'
import { tagsOptions } from './tagQueries'

/** Fetches `options` unless the question was already asked (answered, on its way or failed: the
 * screen deals with a failure and shows it; asking again on every hover would not help). */
function ahead<T, K extends readonly unknown[]>(
  options: FetchQueryOptions<T, Error, T, K>,
): Prefetch {
  return {
    queryKey: options.queryKey,
    run: async (client: QueryClient) => {
      if (client.getQueryState(options.queryKey) !== undefined) return
      await client.prefetchQuery(options)
    },
  }
}

/** The screens that start from the month list for the chosen accounts. */
const MONTH_SCREENS = new Set([
  '/',
  '/budget',
  '/transactions',
  '/pending',
  '/investments',
  '/recurring',
  '/reports',
  '/review',
])

/** What to fetch ahead for the screen at `pathname`. `hasStoredAccounts`: a remembered account
 * selection exists, so the month list depends on accounts that must load first. */
export function navPrefetches(pathname: string, hasStoredAccounts: boolean): Prefetch[] {
  if (MONTH_SCREENS.has(pathname)) {
    const accounts = ahead(accountsOptions())
    return hasStoredAccounts ? [accounts] : [accounts, ahead(monthsOptions(null))]
  }
  switch (pathname) {
    case '/shared':
      return [ahead(sharedHomeOptions())]
    case '/tags':
      return [ahead(tagsOptions())]
    case '/accounts':
      return [ahead(accountsOptions()), ahead(netWorthOptions()), ahead(loansOptions())]
    case '/installments':
      return [ahead(loansOptions()), ahead(installmentsOptions())]
    case '/categories':
      return [ahead(categoriesOptions())]
    default:
      return []
  }
}

/** The app path a pressed element leads to: the closest link's, when it stays in this app. */
export function linkPath(target: EventTarget | null, origin: string): string | null {
  if (!(target instanceof Element)) return null
  const link = target.closest('a[href]')
  if (!(link instanceof HTMLAnchorElement)) return null
  const url = new URL(link.href, origin)
  return url.origin === origin ? url.pathname : null
}

/** Starts fetching what the screen at `pathname` asks first (all at once: they are independent). */
export function prefetchScreen(client: QueryClient, pathname: string): void {
  if (!browserOnline()) return
  for (const wanted of navPrefetches(pathname, readStored() !== null)) {
    void wanted.run(client).catch(() => {
      // Quiet on purpose: the screen asks again and shows the failure.
    })
  }
}
