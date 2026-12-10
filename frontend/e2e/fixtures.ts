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
}

export const test = base.extend<{ freshDatabase: void }, Options>({
  resetsDatabase: [false, { option: true, scope: 'worker' }],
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
