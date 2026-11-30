import { expect, test, type Page } from '@playwright/test'
import { t } from './text'

// The phone loses the network for a moment and comes back from the background with old figures:
// a request that never arrived is tried again by itself, and returning to the app after a while
// asks for the data again.

/** How many times the Log has been asked for and answered (or dropped). */
function logCalls(page: Page): { count: number } {
  const calls = { count: 0 }
  page.on('requestfinished', (request) => {
    if (new URL(request.url()).pathname === '/api/log') calls.count += 1
  })
  return calls
}

/** The page going to the background and coming back, as the browser tells the app. */
async function leaveAndReturn(page: Page) {
  for (const state of ['hidden', 'visible']) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  }
}

test('a request the network dropped is tried again without showing an error', async ({ page }) => {
  let dropped = 0
  await page.route('**/api/log?*', (route) => {
    if (dropped > 0) return route.fallback()
    dropped += 1
    return route.abort('connectionfailed')
  })
  const answered = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/log' && response.ok(),
  )
  await page.goto('/log')

  await answered
  await expect(page.getByRole('heading', { level: 1, name: t('log.title') })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(dropped).toBe(1)
})

test('an error the server answered is shown at once, not retried', async ({ page }) => {
  const calls = logCalls(page)
  await page.route('**/api/log?*', (route) =>
    route.fulfill({ status: 500, json: { detail: 'made-up failure' } }),
  )
  await page.goto('/log')
  await expect(page.getByRole('alert')).toContainText('made-up failure')
  expect(calls.count).toBe(1)
})

test('coming back to the app after a while asks for the data again', async ({ page }) => {
  await page.clock.install()
  const calls = logCalls(page)
  await page.goto('/log')
  await expect(page.getByRole('heading', { level: 1, name: t('log.title') })).toBeVisible()
  await expect.poll(() => calls.count).toBe(1)

  // Back within seconds: what is on screen is still good.
  const checked = { count: 0 }
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/health') checked.count += 1
  })
  await leaveAndReturn(page)
  await page.clock.fastForward(1_000)
  expect(checked.count).toBe(0)
  expect(calls.count).toBe(1)

  await page.clock.fastForward('05:00')
  await leaveAndReturn(page)
  await expect.poll(() => calls.count).toBe(2)
})

test('coming back without network leaves the screen as it was', async ({ page }) => {
  await page.clock.install()
  const calls = logCalls(page)
  await page.goto('/log')
  await expect(page.getByRole('heading', { level: 1, name: t('log.title') })).toBeVisible()
  await expect.poll(() => calls.count).toBe(1)

  await page.route('**/api/**', (route) => route.abort('internetdisconnected'))
  await page.clock.fastForward('05:00')
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/health')
  await leaveAndReturn(page)
  await asked
  await page.clock.fastForward(5_000)

  expect(calls.count).toBe(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
