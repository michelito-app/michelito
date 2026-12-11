// Playwright's `test`, with each spec file starting from the made-up database as
// tests/e2e_server.py builds it. The specs import everything from here instead of
// '@playwright/test' (the named exports below take the place of the ones re-exported).
//
// Why: the specs that write (marking items reviewed, paying, sharing…) used to leave their changes
// for the next file, so a spec's result depended on which files ran before it on the same server.
// Each project has a server of its own and runs one file at a time (playwright.config.ts); this
// fixture rebuilds that server's database (`POST /e2e/reset`, tests/e2e_reset.py) when a worker
// moves on to another file, so every file sees what it sees when it runs alone.
import { test as base } from '@playwright/test'

export * from '@playwright/test'

const RESET_PATH = '/e2e/reset'
const WRITE = { 'X-Michelito': '1' }

// The file whose database this worker last reset (one worker runs one file at a time).
let freshFor: string | undefined

export interface Options {
  /** The project's server is a tests/e2e_server.py one (it has the reset route). */
  resetsDatabase: boolean
  /** Feature discovery stays out of the way: no Discover card on the Summary and no section
   * intros, as for someone who has read them all. Off only in the discovery projects, which test
   * them (discovery.spec.ts). */
  quietDiscovery: boolean
}

// Every card and intro id of `GET /api/discovery` (src/michelito/web/discovery.py).
const DISCOVERY_IDS = [
  'installments',
  'recurring',
  'shared',
  'one_off',
  'investments',
  'reserves',
  'budget',
  ...[
    'summary',
    'transactions',
    'accounts',
    'budget',
    'categories',
    'installments',
    'investments',
    'log',
    'pending',
    'recurring',
    'reports',
    'shared',
    'tags',
  ].map((section) => `intro:${section}`),
]
const QUIET_DISCOVERY = {
  cards: [],
  states: Object.fromEntries(DISCOVERY_IDS.map((id) => [id, 'opened'])),
}

export const test = base.extend<{ freshDatabase: void; discoveryRead: void }, Options>({
  resetsDatabase: [false, { option: true, scope: 'worker' }],
  quietDiscovery: [true, { option: true, scope: 'worker' }],
  discoveryRead: [
    async ({ context, quietDiscovery }, use) => {
      if (quietDiscovery) {
        await context.route('**/api/discovery', (route) =>
          route.request().method() === 'GET' ? route.fulfill({ json: QUIET_DISCOVERY }) : route.fallback(),
        )
      }
      await use()
    },
    { auto: true },
  ],
  freshDatabase: [
    async ({ baseURL, resetsDatabase }, use, testInfo) => {
      if (resetsDatabase && freshFor !== testInfo.file) {
        const response = await fetch(new URL(RESET_PATH, baseURL), { method: 'POST', headers: WRITE })
        if (!response.ok) throw new Error(`${RESET_PATH} answered ${response.status} on ${baseURL}`)
        freshFor = testInfo.file
      }
      await use()
    },
    { auto: true },
  ],
})
