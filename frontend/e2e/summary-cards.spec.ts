// The calm Summary (projects `chromium` on a desktop, `mobile` and `iphone` at phone size): the
// sentence that leads it and its line, the chart against what is usual and «left to spend», the
// month steps, what is coming, your
// turn, where it goes, the latest and the freshness line; each part leads to the list that
// explains it with the month and the accounts. Read-only.
import { expect, test, type Page } from './fixtures'
import type { MonthOption } from '../src/lib/api'
import { LOCALE } from '../src/i18n'
import { t } from './text'

const NEWEST = '2026-02'
const CARD_ACCOUNT = 'demo%3Acredit_card'
const PRICE_UP = 'Subió de US$ 9.99 a US$ 11.99' // spanish-data: the backend's alert text

function card(page: Page, id: string) {
  return page.locator(`[data-testid="summary-cards"] [data-card="${id}"]`)
}

const lead = (page: Page) => page.getByTestId('summary-lead')
const headline = (page: Page) => page.getByRole('heading', { level: 1 })

async function ready(page: Page) {
  await expect(lead(page)).toHaveAttribute('data-verdict', /./)
  await expect(page.locator('[data-testid="summary-cards"][aria-busy="true"]')).toHaveCount(0)
}

const MONTH_WORD = new Intl.DateTimeFormat(LOCALE, { month: 'long', timeZone: 'UTC' })

/** "2026-01" → the month's name as the app writes it inside a phrase (lowercase). */
function monthName(month: string): string {
  return MONTH_WORD.format(new Date(`${month}-01T00:00:00Z`))
}

/** …and as a sentence starts with it. */
function monthSubject(month: string): string {
  const name = monthName(month)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** "2026-01" → the month's title ("Enero 2026"). */
function monthTitle(month: string): string {
  return `${monthSubject(month)} ${month.slice(0, 4)}`
}

/** RD$ as the Summary writes it: whole units, a non-breaking space. */
function dop(cents: number): string {
  const whole = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(Math.abs(cents) / 100)
  return `${cents < 0 && whole !== '0' ? '−' : ''}RD$ ${whole}`
}

interface PaceBody {
  through_day: number
  finished: boolean
  current_cents: number[]
  previous_cents: number[]
  previous_same_day_cents: number
  total_to_date_cents: number
  average_months: number
  average_same_day_cents: number | null
  average_cents: number[]
  categories: { category: string; current_cents: number; previous_same_day_cents: number; usual_same_day_cents: number | null }[]
}

async function paceOf(page: Page, month: string): Promise<PaceBody> {
  return (await (await page.request.get(`/api/summary/pace?month=${month}`)).json()) as PaceBody
}

/** The pace the server sends, changed by `patch` (states the made-up data does not have). */
async function withPace(page: Page, patch: (body: PaceBody) => object) {
  await page.route('**/api/summary/pace?**', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: patch((await response.json()) as PaceBody) })
  })
}

test('the current month opens by default with its sentence; the chip names it', async ({ page }) => {
  const months = (await (await page.request.get('/api/months')).json()) as MonthOption[]
  expect(months[0].month).toBe(NEWEST)
  const pace = await paceOf(page, NEWEST)
  await page.goto('/')
  await ready(page)
  await expect(headline(page)).toHaveText(
    t('home.calm.title.spent', { amount: dop(pace.total_to_date_cents), month: monthName(NEWEST) }),
  )
  await expect(page.getByRole('button', { name: t('months.chipLabel', { month: monthSubject(NEWEST) }) })).toBeVisible()
  // No account has closed the month yet: the freshness line counts the statements missing.
  await expect(page.getByTestId('coverage-pill')).toContainText(t('summary.coverage.missing', { count: 4 }))
})

test('the freshness line opens a sheet with each account', async ({ page }) => {
  await page.goto('/?month=2025-12')
  const line = page.getByTestId('coverage-pill')
  await expect(line).toContainText(t('summary.coverage.upToDate'))
  await line.click()
  const sheet = page.getByRole('dialog', { name: t('home.coverage.sheetTitle') })
  await expect(sheet.getByRole('listitem')).toHaveCount(4)
  const scope = t('months.headerScope', {
    last: 31,
    month: monthName('2025-12'),
    scope: t('common.allYourAccounts'),
  })
  await expect(sheet.getByTestId('coverage-scope')).toHaveText(scope)
  await expect(sheet).toContainText(t('summary.coverage.complete'))
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test.describe('each part leads to the list that explains it', () => {
  test('the chart, the categories and the latest keep the month and the accounts', async ({ page }) => {
    await page.goto(`/?month=${NEWEST}&accounts=${CARD_ACCOUNT}`)
    await ready(page)
    await lead(page)
      .getByRole('link', { name: t('home.calm.chart.link', { month: monthName(NEWEST) }) })
      .click()
    await expect(page).toHaveURL(`/transactions?month=${NEWEST}&kind=expense&accounts=${CARD_ACCOUNT}`)
    await page.goBack()
    await card(page, 'latest').getByRole('link', { name: t('home.calm.latest.all') }).click()
    await expect(page).toHaveURL(`/transactions?month=${NEWEST}&accounts=${CARD_ACCOUNT}`)
    await page.goBack()
    await card(page, 'categories').getByRole('link', { name: t('home.calm.where.reports') }).click()
    await expect(page).toHaveURL(`/reports?month=${NEWEST}&accounts=${CARD_ACCOUNT}`)
  })

  test('a latest transaction opens its detail; a category, its expenses in the month', async ({ page }) => {
    await page.goto(`/?month=${NEWEST}`)
    await ready(page)
    const row = card(page, 'latest').getByRole('listitem').first().getByRole('link')
    const href = await row.getAttribute('href')
    expect(href).toMatch(new RegExp(`^/transactions\\?month=${NEWEST}&tx=`))
    await row.click()
    await expect(page).toHaveURL(href!)
    await page.goBack()

    const pace = await paceOf(page, NEWEST)
    const first = card(page, 'categories').locator('[data-where-row]').first()
    await expect(first).toHaveAttribute('data-where-row', pace.categories[0].category)
    await first.click()
    await expect(page).toHaveURL(
      `/transactions?${new URLSearchParams({ month: NEWEST, category: pace.categories[0].category, kind: 'expense' })}`,
    )
  })

  test('«Your turn» leads to review and to who owes you', async ({ page }) => {
    // Other specs review February's warnings on the same database: one made-up item stays here.
    await page.route('**/api/review?**', (route) =>
      route.fulfill({
        json: [
          {
            kind: 'one_off',
            fingerprint: 'made-up-review-1',
            day: '2026-02-13',
            month: NEWEST,
            merchant: 'MADE-UP SHOP',
            description: 'MADE-UP SHOP',
            account_label: 'MADE-UP ACCOUNT',
            amount_cents: 6_370_000,
            currency: 'DOP',
            amount_dop_cents: null,
            reason: 'made-up reason',
            reviewed: false,
          },
        ],
      }),
    )
    await page.goto(`/?month=${NEWEST}`)
    await ready(page)
    const turn = card(page, 'review')
    await expect(turn.getByTestId('turn-count')).toBeVisible()
    await turn.getByTestId('review-count').click()
    await expect(page).toHaveURL(`/review?month=${NEWEST}`)
    await page.goBack()
    await turn.getByTestId('turn-owed').first().getByRole('link').click()
    await expect(page).toHaveURL(/\/shared\/people\/\d+$/)
  })
})

test('«What is coming»: three date tiles, the recurring warning and «See all»', async ({ page }) => {
  await page.goto(`/?month=${NEWEST}`)
  const coming = card(page, 'upcoming')
  await expect(coming.getByRole('listitem')).toHaveCount(3)
  const alerts = coming.getByTestId('upcoming-alerts')
  await expect(alerts).toContainText(t('home.calm.coming.alerts', { count: 1 }))
  await expect(alerts).toContainText(PRICE_UP)
  await alerts.click()
  await expect(page).toHaveURL('/recurring')
  await page.goBack()
  await coming.getByRole('button', { name: t('home.calm.coming.all') }).click()
  const sheet = page.getByRole('dialog', { name: t('home.calm.coming.sheet') })
  expect(await sheet.getByRole('listitem').count()).toBeGreaterThan(3)
  await sheet.getByRole('link', { name: t('home.calm.coming.recurring') }).click()
  await expect(page).toHaveURL('/recurring')
})

test('«What is coming» holds its place until the recurring charges answer', async ({ page }) => {
  let release!: () => void
  const answered = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/recurring?**', async (route) => {
    await answered
    await route.continue()
  })
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect(page.locator('[data-held-card="upcoming"]')).toBeVisible()
  await expect(card(page, 'upcoming')).toHaveCount(0)
  release()
  await expect(card(page, 'upcoming')).toBeVisible()
  await expect(page.locator('[data-held-card]')).toHaveCount(0)
})

test('a past month has no «What is coming» nor «left to spend»', async ({ page }) => {
  await page.goto('/?month=2026-01')
  await ready(page)
  await expect(card(page, 'upcoming')).toHaveCount(0)
  await expect(page.getByTestId('room-line')).toHaveCount(0)
})

const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY))

test('«Back» from a latest transaction returns to the same scroll position', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 })
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  const target = card(page, 'latest').getByRole('listitem').last().getByRole('link')
  await expect(target).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const before = await scrollY(page)
  expect(before).toBeGreaterThan(150)
  await target.click()
  await expect(page).toHaveURL(/\/transactions\?/)
  await page.goBack()
  await expect(card(page, 'latest')).toBeVisible()
  await expect.poll(() => scrollY(page)).toBe(before)
})

// The sentence: what the month has spent; under it, how it goes against what is usual (the mean of
// the months before, day by day, without one-offs) up to the same day and how it would close.

test("the month in progress: the sentence, its line, the chart and what is left are the API's", async ({ page }) => {
  const pace = await paceOf(page, NEWEST)
  const today = await (await page.request.get(`/api/today?month=${NEWEST}`)).json()
  const current = pace.current_cents.at(-1)!
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect(lead(page)).toHaveAttribute('data-verdict', 'up')
  const sub = lead(page).locator('[data-usual-line]')
  await expect(sub).toContainText(
    t('home.calm.sub.usualToDate', { day: pace.through_day, usual: dop(pace.average_same_day_cents!) }),
  )
  await expect(sub).toContainText(t('home.calm.gap.above', { amount: dop(current - pace.average_same_day_cents!) }))
  await expect(sub).toContainText(pace.categories[0].category)
  // How it would close: what is spent plus what is usual from today to the end.
  await expect(lead(page).locator('[data-projection]')).toContainText(
    dop(pace.average_cents.at(-1)!),
  )
  // The month (solid) against what is usual (dashed, named in the legend), today marked.
  const chart = lead(page).locator('[data-usual-chart]')
  await expect(chart.getByRole('img', { name: t('home.calm.chart.label') })).toBeVisible()
  await expect(chart.locator('[data-line="month"]')).toHaveCount(1)
  await expect(chart.locator('[data-line="usual"]')).toHaveCount(1)
  await expect(chart.locator('[data-today]')).toHaveText(t('home.calm.chart.today'))
  // Today's values written beside their dots, without touching anything.
  await expect(chart.locator('[data-value="month"]')).toBeVisible()
  await expect(chart.locator('[data-value="usual"]')).toBeVisible()
  await expect(chart).toContainText(t('home.calm.chart.usual', { count: pace.average_months }))
  await expect(lead(page).locator('[data-one-offs]')).toHaveCount(0)
  const room = page.getByTestId('room-line')
  const left = today.room.left_cents as number
  await expect(room).toContainText(
    left < 0
      ? t('home.calm.room.over', { amount: dop(-left) })
      : t('home.calm.room.left', { amount: dop(left) }),
  )
  await expect(room).toContainText(t('home.calm.room.days', { count: today.room.days_left }))
})

test('the categories carry a pill with words', async ({ page }) => {
  const pace = await paceOf(page, NEWEST)
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  const rows = card(page, 'categories').locator('[data-where-row]')
  await expect(rows).toHaveCount(Math.min(5, pace.categories.length))
  const top = pace.categories[0]
  const reference = top.usual_same_day_cents ?? top.previous_same_day_cents
  await expect(rows.first()).toContainText(`+${dop(top.current_cents - reference)}`)
  await expect(rows.first()).toHaveAttribute('data-tone', 'over')
  const box = (await rows.first().boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
})

test('a finished month against the whole usual month, with no «HOY» and no projection', async ({ page }) => {
  const pace = await paceOf(page, '2026-01')
  await page.goto('/?month=2026-01')
  await ready(page)
  await expect(headline(page)).toHaveText(
    t('home.calm.title.spentWhole', { amount: dop(pace.total_to_date_cents), month: monthName('2026-01') }),
  )
  await expect(lead(page).locator('[data-projection]')).toHaveCount(0)
  await expect(lead(page)).toHaveAttribute('data-verdict', 'down')
  const chart = lead(page).locator('[data-usual-chart]')
  await expect(chart.locator('[data-line="month"]')).toHaveCount(1)
  await expect(chart.locator('[data-today]')).toHaveCount(0)
})

test('the first month on record has nothing to compare with', async ({ page }) => {
  await page.goto('/?month=2025-12')
  await ready(page)
  await expect(headline(page)).toHaveText(t('home.calm.title.first', { month: monthSubject('2025-12') }))
  await expect(lead(page).locator('[data-usual-chart]')).toHaveCount(0)
  await expect(card(page, 'categories')).toHaveCount(0)
})

test('on the 1st with almost nothing spent it is «about the same», flagged as early', async ({ page }) => {
  await withPace(page, (body) => ({
    ...body,
    through_day: 1,
    current_cents: [20_000],
    total_to_date_cents: 20_000,
    average_same_day_cents: 15_000,
    average_cents: body.average_cents.map((cents, index) => (index === 0 ? 15_000 : cents)),
    categories: [],
  }))
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect(lead(page)).toHaveAttribute('data-verdict', 'same')
  await expect(lead(page).locator('[data-usual-line]')).toContainText(t('home.calm.gap.even'))
  await expect(lead(page)).toContainText(t('home.calm.sub.early'))
})

test('a month with nothing spent yet says so; a one-off is left out by name', async ({ page }) => {
  await withPace(page, (body) => ({
    ...body,
    through_day: 1,
    current_cents: [0],
    total_to_date_cents: 0,
    average_same_day_cents: 15_000,
    average_cents: body.average_cents.map((cents, index) => (index === 0 ? 15_000 : cents)),
  }))
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect(headline(page)).toHaveText(t('home.calm.title.notStarted', { month: monthSubject(NEWEST) }))
  await expect(lead(page)).toContainText(
    t('home.calm.sub.notStarted', { amount: dop(15_000) }),
  )
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  await withPace(page, (body) => ({
    ...body,
    one_offs: [{ fingerprint: 'made-up-1', day: '2026-02-06', merchant: 'MADE-UP TRIP', amount_cents: 4_500_000 }],
  }))
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  // Inside the spent figure, said under it; the chart's legend says its line leaves it out.
  await expect(lead(page).locator('[data-one-offs]')).toHaveText(
    t('home.calm.oneOff', { merchant: 'MADE-UP TRIP', amount: dop(4_500_000) }),
  )
  await expect(lead(page).locator('[data-usual-chart]')).toContainText(
    t('home.calm.chart.withoutOneOffs', { month: monthSubject(NEWEST) }),
  )
})

test('the arrows step through the months and stop at both ends', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  const older = page.getByRole('button', { name: t('months.steps.older') })
  const newer = page.getByRole('button', { name: t('months.steps.newer') })
  // The newest month: nothing after it.
  await expect(newer).toBeDisabled()
  await expect(older).toBeEnabled()
  for (const arrow of [older, newer]) {
    const box = (await arrow.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await older.click()
  await expect(page).toHaveURL('/?month=2026-01')
  await ready(page)
  await expect(newer).toBeEnabled()
  await older.click()
  await expect(page).toHaveURL('/?month=2025-12')
  // The first month on record: nothing before it.
  await expect(older).toBeDisabled()
  await newer.click()
  await expect(page).toHaveURL('/?month=2026-01')
})

test('amounts in the lead never break after RD$', async ({ page }) => {
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  const text = await lead(page).textContent()
  expect(text).not.toMatch(/RD\$ /)
  expect(text).toMatch(/RD\$\u00a0/)
})

test('while the comparison loads a skeleton holds its place; if it fails, it says so', async ({ page }) => {
  let release: () => void = () => {}
  let fail = true
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/summary/pace?**', async (route) => {
    if (!fail) return route.fallback()
    await held
    await route.fulfill({ status: 500, json: { detail: 'made-up failure' } })
  })
  await page.goto(`/?month=${NEWEST}`)
  await expect(lead(page)).toHaveAttribute('aria-busy', 'true')
  release()
  const alert = page.getByRole('alert').filter({ hasText: t('common.loadError', { what: t('home.what.pace') }) })
  await expect(alert).toBeVisible({ timeout: 20_000 })
  await expect(headline(page)).toHaveText(monthTitle(NEWEST))
  // Just after loading, the Summary asks for its figures once more (the pace among them): while the
  // server fails, that answer keeps the alert; once it answers, that refetch would take the alert
  // (and its button) away before the click. Let it fail first.
  await page.waitForLoadState('networkidle')
  await expect(alert).toBeVisible()
  // The server answers from now on. Should a later refetch still bring the comparison back first,
  // Retry is clicked only while it is there. The click goes straight to the button: on WebKit the
  // cards keep laying out around it, and a pointer click can wait for a stable box that never comes.
  fail = false
  const retry = alert.getByRole('button', { name: t('common.retry') })
  await expect(async () => {
    if ((await retry.count()) > 0) await retry.dispatchEvent('click', undefined, { timeout: 1_000 })
    await expect(lead(page)).toHaveAttribute('data-verdict', /./, { timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  await ready(page)
})

test('to review that does not load says so and retries', async ({ page }) => {
  let fail = true
  await page.route('**/api/review?**', (route) =>
    fail ? route.fulfill({ status: 500, json: { detail: 'made-up failure' } }) : route.fallback(),
  )
  await page.goto(`/?month=${NEWEST}`)
  const turn = card(page, 'review')
  await expect(turn.getByRole('alert')).toContainText(t('common.loadError', { what: t('home.what.review') }), {
    timeout: 20_000,
  })
  fail = false
  await turn.getByRole('button', { name: t('common.retry') }).click()
  await expect(turn.getByRole('alert')).toHaveCount(0)
  await expect(page).toHaveURL(`/?month=${NEWEST}`)
})

// Speed: nothing on the Summary waits for another answer it does not need, and the months around
// are already there when the month changes.

function apiCalls(page: Page): string[] {
  const calls: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) calls.push(`${url.pathname}${url.search}`)
  })
  return calls
}

test('the pace is asked without waiting for the summary', async ({ page }) => {
  const calls = apiCalls(page)
  const pace = `/api/summary/pace?month=${NEWEST}`
  await page.route(`**/api/summary?month=${NEWEST}`, async (route) => {
    await expect.poll(() => calls.includes(pace)).toBe(true)
    await route.continue()
  })
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  expect(calls.filter((call) => call === pace)).toHaveLength(1)
})

test('the months around are fetched ahead: changing the month shows it without the server', async ({ page }) => {
  const calls = apiCalls(page)
  const around = ['2025-12', NEWEST].flatMap((month) => [
    `/api/summary?month=${month}`,
    `/api/summary/pace?month=${month}`,
  ])
  await page.goto('/?month=2026-01')
  await ready(page)
  await expect.poll(() => around.every((call) => calls.includes(call))).toBe(true)
  // From here on the server never answers about the older month again.
  await page.route('**/api/summary**month=2025-12**', () => {})

  await page.getByRole('button', { name: t('months.chipLabel', { month: monthSubject('2026-01') }) }).click()
  const grid = page.getByRole('dialog', { name: t('months.pick') })
  await grid.getByRole('button', { name: t('months.previousYear') }).click()
  await grid.getByRole('button', { name: new RegExp(`^${monthTitle('2025-12')}`) }).click()

  await expect(page).toHaveURL('/?month=2025-12')
  await expect(headline(page)).toHaveText(t('home.calm.title.first', { month: monthSubject('2025-12') }))
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

// The Summary fetches the months around in the background: a request still on its way through a
// route of this file when a test ends is dropped, not reported as that test's failure.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
