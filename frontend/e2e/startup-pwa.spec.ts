// Start-up and connection on a phone (the worker's rule, never the data, is in pwa.spec.ts): something on screen from the first moment, the app opening
// without signal, losing the signal while it is open, a change that could not be sent, no jump
// when a screen's data arrives, and going back to where a list was.
import { expect, test, type Page } from '@playwright/test'
import { literal, t } from './text'

const API_DELAY_MS = 250
/** Web Vitals' "good" bound for cumulative layout shift. */
const MAX_SHIFT = 0.1
// Not Reports: its sections still arrive one by one (it is being rebuilt as tabs elsewhere).
const SHIFT_SCREENS = [
  '/',
  '/transactions',
  '/budget',
  '/pending',
  '/shared',
  '/investments',
  '/recurring',
  '/accounts',
  '/categories',
  '/tags',
  '/installments',
  '/review',
  '/log',
]
const SCROLL_SCREENS = ['/transactions', '/categories', '/accounts']

async function workerInControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}

/** The phone's bottom bar. */
function menu(page: Page) {
  return page.getByRole('navigation', { name: t('shell.nav.label') })
}

/** Moves to `path` inside the app (a history entry of the router, with its own key), as
 * following a link does, for the screens the phone keeps behind «More». */
async function go(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState({ key: `spec-${to}`, usr: null, idx: 1 }, '', to)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  }, path)
  await expect(page).toHaveURL(new RegExp(`${path}$`))
}

function banner(page: Page) {
  return page.getByTestId('offline-banner')
}

test.describe('start-up', () => {
  test('the mark is on screen before the interface arrives, and nothing else after', async ({
    page,
  }) => {
    let release = (): void => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/assets/*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/', { waitUntil: 'commit' })
    const boot = page.locator('#boot')
    await expect(boot).toBeVisible()
    await expect(boot.locator('svg')).toBeVisible()
    // The background is the app's, not white.
    expect(await boot.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
      'rgb(243, 245, 246)',
    )
    release()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(boot).toBeHidden()
  })

  test('the fonts never hold the text back', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const displays = await page.evaluate(() =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .filter((rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule)
        .map((rule) => rule.style.getPropertyValue('font-display')),
    )
    expect(displays.length).toBeGreaterThan(0)
    expect(new Set(displays)).toEqual(new Set(['swap']))
  })
})

test.describe('without signal', () => {
  test.use({ serviceWorkers: 'allow' })

  test('opening the app shows the offline screen, and the signal coming back opens it', async ({
    page,
    context,
  }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await workerInControl(page)
    await page.close()

    await context.setOffline(true)
    const cold = await context.newPage()
    // A screen inside the app, not only the home page.
    await cold.goto('/transactions')
    await expect(cold.getByRole('heading', { level: 1, name: t('common.offline.title') })).toBeVisible()
    await expect(cold.getByText(t('common.offline.body'))).toBeVisible()
    // Nothing of the data: it was never kept.
    await expect(cold.locator('[data-fingerprint]')).toHaveCount(0)

    const retry = cold.getByRole('button', { name: t('common.retry') })
    await retry.click()
    await expect(cold.getByText(t('common.offline.stillOffline'))).toBeVisible()
    await expect(retry).toBeEnabled()

    await context.setOffline(false)
    // By itself, without pressing anything.
    await expect(cold.locator('[data-fingerprint]').first()).toBeVisible()
  })

  test('the retry opens the app once there is signal', async ({ page, context }) => {
    await page.goto('/')
    await workerInControl(page)
    await page.close()
    await context.setOffline(true)
    const cold = await context.newPage()
    // The signal comes back without the browser saying so: no `online` event reaches the page.
    await cold.addInitScript(() =>
      window.addEventListener('online', (event) => event.stopImmediatePropagation(), true),
    )
    await cold.goto('/')
    const retry = cold.getByRole('button', { name: t('common.retry') })
    await expect(retry).toBeVisible()
    await context.setOffline(false)
    await retry.click()
    await expect(cold.getByRole('navigation').first()).toBeVisible()
    await expect(cold.getByRole('heading', { level: 1, name: t('common.offline.title') })).toHaveCount(0)
  })

  test('losing the signal keeps what is on screen, says it may be old, and recovers', async ({
    page,
    context,
  }) => {
    await page.goto('/')
    const cards = page.getByTestId('summary-cards')
    await expect(cards).toBeVisible()
    await expect(banner(page)).toHaveCount(0)

    await context.setOffline(true)
    await expect(banner(page)).toHaveText(t('common.offline.banner'))
    await expect(cards).toBeVisible()

    // A screen that was never loaded: its placeholder, not an error; and back is instant, from
    // memory.
    await go(page, '/log')
    await expect(page.locator('main [data-slot="skeleton"]').first()).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(banner(page)).toBeVisible()
    await page.goBack()
    await expect(cards).toBeVisible()
    await page.goForward()

    await context.setOffline(false)
    await expect(banner(page)).toHaveCount(0)
    await expect(page.locator('main [data-slot="skeleton"]')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('a change that could not be sent says so and can be sent again', async ({
    page,
    context,
  }) => {
    await page.goto('/categories')
    const hide = page.getByRole('button', { name: literal(t('categories.hideNamed', { name: '' })) }).first()
    await expect(hide).toBeVisible()
    const row = page.getByRole('listitem').filter({ has: hide })

    await context.setOffline(true)
    await hide.click()
    const note = page.getByTestId('save-failed')
    await expect(note).toContainText(t('common.offline.notSaved'))
    // The row says it too, in the interface's words (not the browser's).
    await expect(row.getByRole('alert')).toContainText(t('common.offline.requestFailed'))
    // Nothing changed.
    await expect(hide).toBeVisible()

    // Sending it again without signal fails again, and says so again.
    await note.getByRole('button', { name: t('common.retry') }).click()
    await expect(note).toBeVisible()
    await note.getByRole('button', { name: t('common.offline.dismiss') }).click()
    await expect(note).toHaveCount(0)
    await context.setOffline(false)
  })
})

test.describe('first load', () => {
  for (const path of SHIFT_SCREENS) {
    test(`${path} does not jump when its data arrives`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'only Chromium reports layout shifts')
      // Slow enough for every placeholder to be on screen before its data.
      await page.route('**/api/**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, API_DELAY_MS))
        await route.continue()
      })
      await page.addInitScript(() => {
        const state = window as unknown as { __shift: number }
        state.__shift = 0
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
            if (!shift.hadRecentInput) state.__shift += shift.value
          }
        }).observe({ type: 'layout-shift', buffered: true })
      })
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.locator('[aria-busy="true"], [data-slot="skeleton"]')).toHaveCount(0)
      await page.waitForLoadState('networkidle')
      const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift)
      expect(shift, `cumulative layout shift of ${path}`).toBeLessThan(MAX_SHIFT)
    })
  }
})

test.describe('going back', () => {
  for (const path of SCROLL_SCREENS) {
    test(`${path} returns to where it was`, async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await go(page, path)
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
      await page.waitForLoadState('networkidle')
      const target = await page.evaluate(() => {
        const most = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo(0, Math.min(600, most))
        return Math.round(window.scrollY)
      })
      expect(target).toBeGreaterThan(100)
      // The position is noted on the scroll event.
      await expect
        .poll(() => page.evaluate(() => Object.keys(sessionStorage).length))
        .toBeGreaterThan(0)

      await menu(page).getByRole('link', { name: t('shell.nav.summary'), exact: true }).click()
      await expect(page.getByTestId('summary-cards')).toBeVisible()
      expect(await page.evaluate(() => window.scrollY)).toBe(0)

      await page.goBack()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(target)
    })
  }
})
