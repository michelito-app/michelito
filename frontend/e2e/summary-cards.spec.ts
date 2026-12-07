// The Summary as a stack of cards (projects `chromium` on a desktop and `mobile` at 390×844):
// the current month opens by default, each card leads to its list with the month and the
// accounts, «Back» returns to the same scroll, the invitations (at most two, dismissible) and a
// walk that fails if anything shown on a card cannot be tapped. Read-only: nothing is saved on
// the server (dismissed invitations live in the browser).
import { expect, test, type Page } from '@playwright/test'
import type { MonthOption } from '../src/lib/api'
import { LOCALE } from '../src/i18n'
import { t } from './text'

const NEWEST = '2026-02'
const CARD_ACCOUNT = 'demo%3Acredit_card'
const VISA_ACCOUNT = 'demo:credit_card'
const PRICE_UP = 'Subió de US$ 9.99 a US$ 11.99' // spanish-data: the backend's alert text

function card(page: Page, id: string) {
  return page.locator(`[data-testid="summary-cards"] [data-card="${id}"]`)
}

async function cardsReady(page: Page) {
  await expect(card(page, 'spending')).toBeVisible()
  await expect(card(page, 'categories')).toBeVisible()
  await expect(page.locator('[data-testid="summary-cards"] [aria-busy="true"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="summary-cards"] [data-slot="skeleton"]')).toHaveCount(0)
}

test('the current month opens by default, live', async ({ page }) => {
  const months = (await (await page.request.get('/api/months')).json()) as MonthOption[]
  expect(months[0].month).toBe(NEWEST)
  expect(months[0].partial).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(months[0].label)
  // No account has closed the month yet: the pill counts the statements still missing.
  await expect(page.getByTestId('coverage-pill')).toHaveText(t('summary.coverage.missing', { count: 4 }))
  // The spending curve goes up to the server's today and marks it.
  await expect(card(page, 'spending').getByTestId('curve-today')).toBeVisible()
})

test('the coverage pill opens a sheet with each account', async ({ page }) => {
  await page.goto(`/?month=2025-12`)
  const pill = page.getByTestId('coverage-pill')
  await expect(pill).toHaveText(t('summary.coverage.upToDate'))
  await pill.click()
  const sheet = page.getByRole('dialog', { name: t('home.coverage.sheetTitle') })
  await expect(sheet.getByRole('listitem')).toHaveCount(4)
  // The month's scope lives here (not under the month on the Summary).
  const scope = t('months.headerScope', {
    last: 31,
    month: 'diciembre', // spanish-ui: month name built with Intl
    scope: t('common.allYourAccounts'),
  })
  await expect(sheet.getByTestId('coverage-scope')).toHaveText(scope)
  await expect(page.getByRole('main').getByText(scope)).toHaveCount(1)
  await expect(sheet).toContainText(t('summary.coverage.complete'))
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test.describe('each card leads to the list that explains it', () => {
  test('spending, flow and to review keep the month and the accounts', async ({ page }) => {
    await page.goto(`/?month=2025-12&accounts=${CARD_ACCOUNT}`)
    await cardsReady(page)
    await card(page, 'spending').getByRole('link', { name: new RegExp(t('home.spending.title')) }).click()
    await expect(page).toHaveURL(`/transactions?month=2025-12&kind=expense&accounts=${CARD_ACCOUNT}`)
    await page.goBack()

    // Its heading is the card's link: the count when something waits, else the card's name.
    await card(page, 'review').locator('a[data-card-link]').click()
    await expect(page).toHaveURL(`/review?month=2025-12&accounts=${CARD_ACCOUNT}`)
    await expect(page.getByRole('region', { name: new RegExp(t('summary.review.title')) })).toBeVisible()
    await page.goBack()

    // Only cards chosen: no flow to show, but the card still leads to the month in Reports.
    await expect(card(page, 'flow')).toContainText(t('summary.noFlow'))
    await card(page, 'flow').getByRole('link', { name: new RegExp(t('home.flow.title')) }).click()
    await expect(page).toHaveURL(`/reports?tab=breakdown&month=2025-12&accounts=${CARD_ACCOUNT}`)
    await expect(
      page.getByRole('region', { name: t('summary.kpi.sectionLabel'), exact: true }),
    ).toBeVisible()
  })

  test('a latest transaction opens its detail; a category, its expenses in the month', async ({
    page,
  }) => {
    await page.goto(`/?month=${NEWEST}`)
    await cardsReady(page)
    const row = card(page, 'latest').getByRole('listitem').first().getByRole('link')
    const href = await row.getAttribute('href')
    expect(href).toMatch(new RegExp(`^/transactions\\?month=${NEWEST}&tx=`))
    await row.click()
    await expect(page).toHaveURL(href!)
    await page.goBack()

    const first = card(page, 'categories').getByRole('listitem').first().getByRole('link')
    const name = (await first.getAttribute('aria-label'))!.split(':')[0]
    await first.click()
    await expect(page).toHaveURL(
      `/transactions?${new URLSearchParams({ month: NEWEST, category: name, kind: 'expense' })}`,
    )
    await page.goBack()
    // Bars, not a donut: the five largest categories (no «Others» row), the largest first, each
    // with a tick at its usual; any bar opens its own category's expenses.
    const summary = (await (await page.request.get(`/api/summary?month=${NEWEST}`)).json()) as {
      categories: { category: string; amount_cents: number }[]
    }
    const top = summary.categories
      .filter((line) => line.amount_cents > 0)
      .toSorted((a, b) => b.amount_cents - a.amount_cents || a.category.localeCompare(b.category))
      .slice(0, 5)
      .map((line) => line.category)
    expect(top.length).toBeGreaterThan(1)
    expect(name).toBe(top[0])
    const bars = card(page, 'categories').locator('[data-category-bar]')
    const barNames = () => bars.evaluateAll((els) => els.map((el) => el.getAttribute('data-category-bar')))
    await expect(bars).toHaveCount(top.length)
    expect(await barNames()).toEqual(top)
    await expect(card(page, 'categories').locator('circle[data-slice]')).toHaveCount(0)
    await expect(card(page, 'categories').locator('[data-usual-tick]')).toHaveCount(top.length)
    await bars.last().click()
    await expect(page).toHaveURL(
      `/transactions?${new URLSearchParams({ month: NEWEST, category: top.at(-1)!, kind: 'expense' })}`,
    )

    // With more categories than five, still five bars (the largest) and no «Others» row.
    await page.route(`**/api/summary?month=${NEWEST}`, async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      const extra = Array.from({ length: 4 }, (_, n) => ({
        ...body.categories[0],
        category: `Made-up ${n + 1}`,
        amount_cents: 1_000 + n,
      }))
      await route.fulfill({ response, json: { ...body, categories: [...body.categories, ...extra] } })
    })
    await page.goto(`/?month=${NEWEST}`)
    await cardsReady(page)
    await expect(bars).toHaveCount(5)
    expect(await barNames()).toEqual([...top, 'Made-up 4', 'Made-up 3', 'Made-up 2', 'Made-up 1'].slice(0, 5))
  })

  test('upcoming, shared and the budget invitation', async ({ page }) => {
    await page.goto(`/?month=${NEWEST}`)
    await cardsReady(page)
    await card(page, 'upcoming').getByRole('link', { name: t('home.upcoming.title') }).click()
    await expect(page).toHaveURL('/recurring')
    await page.goBack()
    await card(page, 'shared').getByRole('link', { name: t('home.shared.title') }).click()
    await expect(page).toHaveURL('/shared')
    await page.goBack()
    await card(page, 'invite-budget').getByRole('link', { name: new RegExp(t('home.invite.budget.action')) }).click()
    await expect(page).toHaveURL(`/budget?month=${NEWEST}`)
  })
})

test('«Upcoming» holds its place until the recurring charges answer: no card that grows later', async ({
  page,
}) => {
  let release!: () => void
  const answered = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/recurring?**', async (route) => {
    await answered
    await route.continue()
  })
  await page.goto(`/?month=${NEWEST}`)
  await expect(card(page, 'flow')).toBeVisible()
  // While recurring is pending (the cash box may have answered): a skeleton, not a partial card.
  await expect(page.locator('[data-held-card="upcoming"]')).toBeVisible()
  await expect(card(page, 'upcoming')).toHaveCount(0)
  release()
  await expect(card(page, 'upcoming')).toBeVisible()
  await expect(page.locator('[data-held-card]')).toHaveCount(0)
})

const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY))

test.describe('«Back» returns to the Summary at the same scroll position', () => {
  // A short window, so the page scrolls a long way on a desktop too and the destinations are
  // shorter than the Summary's scroll (their scroll would be clamped).
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 })
  })

  const targets: [string, (page: Page) => ReturnType<Page['locator']>][] = [
    ['a category row', (page) => card(page, 'categories').getByRole('listitem').first().getByRole('link')],
    ['the latest transactions title', (page) => card(page, 'latest').getByRole('link', { name: t('home.latest.title') })],
    ['the flow card', (page) => card(page, 'flow').getByRole('link', { name: new RegExp(t('home.flow.title')) })],
  ]
  for (const [what, target] of targets) {
    test(`from ${what}: the destination starts at the top`, async ({ page }) => {
      await page.goto(`/?month=${NEWEST}`)
      await cardsReady(page)
      // As far down as the page goes, then the target in the middle of the window (clear of the
      // phone's bottom bar, so the tap does not scroll the page first).
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await target(page).evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const before = await scrollY(page)
      if (what !== 'the flow card') expect(before).toBeGreaterThan(150)
      await target(page).click()
      await expect(page).not.toHaveURL(/\/\?month=/)
      await expect.poll(() => scrollY(page)).toBe(0)
      await page.goBack()
      await expect(card(page, 'categories')).toBeVisible()
      await expect.poll(() => scrollY(page)).toBe(before)
    })
  }
})

test.describe('invitations', () => {
  // Nothing applies yet: no budget, no recurring charges and no groups.
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/shared', (route) =>
      route.fulfill({ json: { totals: [], people: [], groups: [] } }),
    )
    await page.route('**/api/recurring?**', async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      await route.fulfill({ response, json: { ...body, items: [], alerts: [] } })
    })
  })

  test('at most two, by usefulness; «×» dismisses one for good', async ({ page }) => {
    await page.goto(`/?month=${NEWEST}`)
    const invites = page.locator('[data-invitation]')
    await expect(invites).toHaveCount(2)
    await expect(invites.nth(0)).toHaveAttribute('data-invitation', 'budget')
    await expect(invites.nth(1)).toHaveAttribute('data-invitation', 'recurring')
    await expect(card(page, 'upcoming')).toHaveCount(0)
    await expect(card(page, 'shared')).toHaveCount(0)

    await page
      .getByRole('button', { name: t('home.invite.dismiss', { text: t('home.invite.budget.text') }) })
      .click()
    await expect(invites).toHaveCount(2)
    await expect(invites.nth(0)).toHaveAttribute('data-invitation', 'recurring')
    await expect(invites.nth(1)).toHaveAttribute('data-invitation', 'shared')

    await page.reload()
    await expect(invites).toHaveCount(2)
    await expect(page.locator('[data-invitation="budget"]')).toHaveCount(0)
    await page.locator('[data-invitation="shared"]').getByRole('link').click()
    await expect(page).toHaveURL('/shared?view=groups')
  })
})

test('every figure, category and account on the header and the cards can be tapped', async ({
  page,
}) => {
  for (const url of [`/?month=${NEWEST}`, '/?month=2025-12']) {
    await page.goto(url)
    await cardsReady(page)
    const loose = await page.evaluate(() => {
      // The month header (month, arrows, accounts, coverage pill) and every card.
      const roots = ['summary-header', 'summary-cards'].map(
        (id) => document.querySelector(`[data-testid="${id}"]`)!,
      )
      const found: string[] = []
      for (const start of roots) {
        const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent?.trim() ?? ''
          const parent = node.parentElement
          if (!text || !parent || parent.closest('[aria-hidden="true"], .sr-only')) continue
          parent.scrollIntoView({ block: 'center', inline: 'nearest' })
          const range = document.createRange()
          range.selectNodeContents(node)
          const box = range.getBoundingClientRect()
          if (box.width === 0 || box.height === 0) continue
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          if (!hit?.closest('a, button')) found.push(text)
        }
      }
      return found
    })
    expect(loose, url).toEqual([])
  }
})

test('the spending card marks one-off expenses as dots that open them', async ({ page }) => {
  // December has no one-off expense marked: the made-up pace below adds one.
  await page.route('**/api/summary/pace?**', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: {
        ...body,
        one_offs: [{ fingerprint: 'made-up-fp', day: '2025-12-10', merchant: 'TIENDA FICTICIA', amount_cents: 500000 }], // spanish-data
      },
    })
  })
  await page.goto('/?month=2025-12')
  const dot = card(page, 'spending').locator('[data-one-off]')
  await expect(dot).toHaveCount(1)
  const box = (await dot.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  await dot.click()
  await expect(page).toHaveURL('/transactions?month=2025-12&tx=made-up-fp')
})

// The verdict: how the month is going against last month up to the same day, without one-offs.

interface PaceBody {
  through_day: number
  current_cents: number[]
  previous_cents: number[]
  previous_same_day_cents: number
  average_months: number
  categories: { category: string; current_cents: number; previous_same_day_cents: number }[]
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

async function paceOf(page: Page, month: string): Promise<PaceBody> {
  return (await (await page.request.get(`/api/summary/pace?month=${month}`)).json()) as PaceBody
}

test('the month in progress gets a verdict against last month to the same day', async ({ page }) => {
  const pace = await paceOf(page, NEWEST)
  const current = pace.current_cents.at(-1)!
  expect(current).toBeGreaterThan(pace.previous_same_day_cents)
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const spending = card(page, 'spending')
  const names = { month: monthSubject(NEWEST), previous: monthName('2026-01') }
  // The destination band: direction and amount in words (not only a colour), as a heading.
  const verdict = spending.getByTestId('verdict')
  await expect(verdict).toHaveText(
    t('home.band.above', { amount: dop(current - pace.previous_same_day_cents) }),
  )
  await expect(verdict).toHaveAttribute('data-verdict', 'up')
  expect(await verdict.evaluate((node) => node.tagName)).toBe('H2')
  // …and one plain line: by how much, against what and mainly because of which category.
  await expect(spending.getByTestId('verdict-against')).toContainText(
    t('home.band.more', {
      amount: dop(current - pace.previous_same_day_cents),
      reference: t('home.band.reference', { previous: names.previous, day: pace.through_day }),
    }),
  )
  await expect(spending.getByTestId('verdict-against')).toContainText(pace.categories[0].category)
  await expect(spending.getByTestId('verdict-basis')).toHaveText(
    t('home.verdict.basis', {
      current: dop(current),
      amount: dop(pace.previous_same_day_cents),
      previous: names.previous,
    }),
  )
  // Two months on record before this one: the average of both, to the same day.
  expect(pace.average_months).toBe(2)
  await expect(spending.getByTestId('verdict-average')).toContainText(
    t('home.verdict.average', { count: 2, amount: '' }).trim(),
  )
  // The chart has a scale, today on the day axis and last month's closing amount.
  await expect(spending.getByTestId('pace-gridline')).toHaveCount(2)
  await expect(spending.getByTestId('pace-today-tick')).toHaveText(String(pace.through_day))
  // The route: this month in the verdict's tone, the gap shaded, the HOY plate and the
  // difference at today.
  await expect(spending.locator('[data-series="current"]')).toHaveAttribute('data-direction', 'up')
  await expect(spending.getByTestId('pace-gap')).toHaveCount(1)
  await expect(spending.getByTestId('pace-today-plate')).toHaveText(t('home.route.today'))
  await expect(spending.getByTestId('pace-difference')).toContainText(
    `+${dop(current - pace.previous_cents[pace.through_day - 1])}`,
  )
  await expect(spending.getByRole('img', { name: /./ })).toHaveCount(1)
  await expect(spending.getByTestId('pace-previous-end')).toContainText(
    dop(pace.previous_cents.at(-1)!),
  )
})

test('the categories that changed most open their expenses of the month', async ({ page }) => {
  const pace = await paceOf(page, NEWEST)
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const rows = card(page, 'spending').getByTestId('movers').locator('[data-variance-row]')
  await expect(rows).toHaveCount(3)
  // The API sends them with the largest change first.
  const top = pace.categories[0]
  const diff = top.current_cents - top.previous_same_day_cents
  const reference = t('compare.reference.toDate', { month: monthName('2026-01') })
  // The chip with the name, what it is compared with, and the signed difference with an arrow.
  await expect(rows.first()).toContainText(top.category)
  await expect(rows.first()).toContainText(
    t('compare.row.reference', { reference, amount: dop(top.previous_same_day_cents) }),
  )
  const delta = rows.first().locator('[data-delta]')
  await expect(delta).toHaveText(`+${dop(diff)}`)
  await expect(delta).toHaveAttribute('data-delta', 'up')
  await expect(delta.locator('svg')).toHaveCount(1)
  await expect(rows.first()).toHaveAttribute(
    'aria-label',
    t('compare.row.referenceLabel', {
      label: top.category,
      delta: t('compare.delta.more', { amount: plain(dop(diff)) }),
      current: plain(dop(top.current_cents)),
      reference,
      previous: plain(dop(top.previous_same_day_cents)),
    }),
  )
  await expect(card(page, 'spending').getByTestId('variance-before')).toHaveCount(0)
  const box = (await rows.first().boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  await rows.first().click()
  await expect(page).toHaveURL(
    `/transactions?month=${NEWEST}&category=${encodeURIComponent(top.category)}&kind=expense`,
  )
})

test('a finished month «closed» against the whole of the one before', async ({ page }) => {
  const pace = await paceOf(page, '2026-01')
  await page.goto('/?month=2026-01')
  await cardsReady(page)
  const spending = card(page, 'spending')
  await expect(spending.getByTestId('verdict')).toHaveText(
    t('home.band.belowWhole', {
      amount: dop(pace.previous_same_day_cents - pace.current_cents.at(-1)!),
    }),
  )
  await expect(spending.getByTestId('verdict')).toHaveAttribute('data-verdict', 'down')
  await expect(spending.locator('[data-series="current"]')).toHaveAttribute('data-direction', 'down')
  await expect(spending.getByTestId('pace-today-tick')).toHaveCount(0)
  await expect(spending.getByTestId('pace-today-plate')).toHaveCount(0)
})

test('the first month on record has nothing to compare with', async ({ page }) => {
  await page.goto('/?month=2025-12')
  await cardsReady(page)
  const spending = card(page, 'spending')
  await expect(spending.getByTestId('verdict')).toHaveText(
    t('home.verdict.first', { month: monthSubject('2025-12') }),
  )
  await expect(spending.getByTestId('verdict-note')).toHaveText(t('home.verdict.firstNote'))
  await expect(spending.locator('[data-delta]')).toHaveCount(0)
  await expect(spending.getByTestId('movers')).toHaveCount(0)
  await expect(spending.locator('[data-series="previous"]')).toHaveCount(0)
})

/** The pace the server sends, changed by `patch` (states the made-up data does not have). */
async function withPace(page: Page, patch: (body: PaceBody) => object) {
  await page.route('**/api/summary/pace?**', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: patch((await response.json()) as PaceBody) })
  })
}

test('on the 1st with almost nothing spent the verdict is «about the same», flagged as early', async ({
  page,
}) => {
  await withPace(page, (body) => ({
    ...body,
    through_day: 1,
    current_cents: [20_000],
    total_to_date_cents: 20_000,
    previous_same_day_cents: 15_000,
    categories: [],
  }))
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const spending = card(page, 'spending')
  await expect(spending.getByTestId('verdict')).toHaveAttribute('data-verdict', 'same')
  await expect(spending.getByTestId('verdict')).toHaveText(t('home.band.same'))
  // The small difference is still said, as almost even.
  await expect(spending.getByTestId('verdict-against')).toHaveText(
    t('home.band.almost', {
      line: t('home.band.more', {
        amount: dop(5_000),
        reference: t('home.band.reference', { previous: monthName('2026-01'), day: 1 }),
      }),
    }),
  )
  await expect(spending.getByTestId('verdict-early')).toHaveText(t('home.verdict.early'))
  await expect(spending.getByTestId('movers')).toHaveCount(0)
})

test('past the end of a shorter last month the card says it compares with all of it', async ({
  page,
}) => {
  // As on the 30th of a month whose previous one has 28 days.
  await withPace(page, (body) => ({
    ...body,
    through_day: 30,
    previous_cents: body.previous_cents.slice(0, 28),
  }))
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  await expect(card(page, 'spending').getByTestId('verdict-against')).toContainText(
    t('home.band.referenceShorter', { previous: monthName('2026-01'), days: 28 }),
  )
})

test('amounts on the card never break after RD$', async ({ page }) => {
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const texts = await card(page, 'spending')
    .locator(
      '[data-testid="verdict"], [data-delta], [data-testid="verdict-basis"], [data-variance-row]',
    )
    .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
  expect(texts.length).toBeGreaterThan(3)
  expect(texts.join('|')).not.toMatch(/RD\$ /)
  expect(texts.join('|')).toMatch(/RD\$ /)
})

test('a month with nothing spent yet says so; one-offs are counted apart', async ({ page }) => {
  await withPace(page, (body) => ({
    ...body,
    through_day: 1,
    current_cents: [0],
    total_to_date_cents: 0,
    previous_same_day_cents: 15_000,
  }))
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const spending = card(page, 'spending')
  await expect(spending.getByTestId('verdict')).toHaveText(
    t('home.verdict.notStarted', { month: monthSubject(NEWEST) }),
  )
  await expect(spending.getByTestId('verdict-note')).toHaveText(
    t('home.verdict.notStartedNote', { previous: monthSubject('2026-01'), amount: dop(15_000) }),
  )
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  await withPace(page, (body) => ({
    ...body,
    one_offs: [
      { fingerprint: 'made-up-1', day: '2026-02-06', merchant: 'SHOP A', amount_cents: 450_000 },
      { fingerprint: 'made-up-2', day: '2026-02-12', merchant: 'SHOP B', amount_cents: 30_000 },
    ],
  }))
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  await expect(spending.getByTestId('verdict-one-offs')).toHaveText(
    t('home.verdict.oneOffs', { count: 2, amount: dop(480_000) }),
  )
})

test('while the pace loads the card keeps its total; if it fails, it says so', async ({ page }) => {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/summary/pace?**', async (route) => {
    await held
    await route.fulfill({ status: 500, json: { detail: 'made-up failure' } })
  })
  await page.goto(`/?month=${NEWEST}`)
  const spending = card(page, 'spending')
  await expect(spending.getByTestId('spending-total')).toBeVisible()
  await expect(spending.locator('[data-slot="skeleton"]').first()).toBeVisible()
  await expect(spending.getByTestId('verdict')).toHaveCount(0)
  release()
  await expect(spending.getByRole('alert')).toContainText(
    t('common.loadError', { what: t('home.what.pace') }),
    { timeout: 20_000 },
  )
  await expect(spending.getByTestId('spending-total')).toBeVisible()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await spending.getByRole('button', { name: t('common.retry') }).click()
  await expect(spending.getByTestId('verdict')).toBeVisible()
})

test('desktop: «Month spending» across the width, then two columns sized to their content', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'desktop layout')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const box = async (id: string) => (await card(page, id).boundingBox())!
  const grid = (await page.getByTestId('summary-cards').boundingBox())!
  const spending = await box('spending')
  expect(Math.abs(spending.x - grid.x)).toBeLessThan(2)
  expect(Math.abs(spending.width - grid.width)).toBeLessThan(2)
  // The main column (what moved, the flow, what is coming) and the side one (review, shared,
  // the latest, then the invitations), both under «Month spending», in that order.
  const main = await Promise.all(['categories', 'flow', 'upcoming'].map(box))
  const side = await Promise.all(['review', 'shared', 'latest'].map(box))
  const invitations = (await page.getByTestId('invitations').boundingBox())!
  for (const column of [main, [...side, invitations]]) {
    expect(new Set(column.map((b) => Math.round(b.x))).size).toBe(1)
    expect(column[0].y).toBeGreaterThan(spending.y + spending.height)
    for (let n = 1; n < column.length; n++) {
      expect(column[n].y).toBeGreaterThanOrEqual(column[n - 1].y + column[n - 1].height)
    }
  }
  expect(Math.abs(main[0].y - side[0].y)).toBeLessThan(2)
  expect(side[0].x).toBeGreaterThan(main[0].x + main[0].width)
  // 3fr / 2fr: the main column is about one and a half times the side one.
  const ratio = main[0].width / side[0].width
  expect(ratio).toBeGreaterThan(1.35)
  expect(ratio).toBeLessThan(1.65)
  // Each column is as tall as its panels (nothing stretched to the other column's height), and
  // the two columns do not end on the same line just because they share a row.
  const columns = await card(page, 'categories')
    .locator('xpath=..')
    .evaluate((mainColumn) => {
      const extent = (el: Element) => {
        const kids = [...el.children].map((kid) => kid.getBoundingClientRect())
        return {
          height: el.getBoundingClientRect().height,
          content: kids.at(-1)!.bottom - kids[0].top,
        }
      }
      return [extent(mainColumn), extent(mainColumn.nextElementSibling!)]
    })
  for (const column of columns) expect(Math.abs(column.height - column.content)).toBeLessThan(2)
  // The invitations sit inside the side column, not across the whole width.
  expect(Math.abs(invitations.width - side[0].width)).toBeLessThan(2)
})

test('phone: swiping the header changes the month', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile, 'touch gesture')
  test.skip(browserName === 'webkit', "Playwright's WebKit cannot synthesize touches; the iOS simulator walk covers this gesture")
  await page.goto(`/?month=${NEWEST}`)
  await cardsReady(page)
  const header = page.getByTestId('summary-header')
  const box = (await header.boundingBox())!
  const swipe = async (fromX: number, toX: number) => {
    const y = box.y + 20
    await header.evaluate(
      (el, { fromX, toX, y }) => {
        const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y })
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(fromX)], changedTouches: [touch(fromX)] }))
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(toX)] }))
      },
      { fromX, toX, y },
    )
  }
  await swipe(100, 300) // the finger moves right: the previous month
  await expect(page).toHaveURL('/?month=2026-01')
  await swipe(300, 100) // and left: the next one
  await expect(page).toHaveURL('/?month=2026-02')
})

/** The same amount with a plain space (as accessible names and other screens write it). */
function plain(text: string): string {
  return text.replace(/\u00a0/g, ' ')
}

interface TrendPoint {
  month: string
  partial: boolean
  income_cents: number
  income_habitual_cents?: number | null
}

/** A month's usual income as the Flow card reads it: the server's, or the median of the last
 * three complete months with income before it. */
function usualIncome(trend: TrendPoint[], month: string): number | null {
  const own = trend.find((point) => point.month === month)?.income_habitual_cents
  if (own != null && own > 0) return own
  const before = trend
    .filter((point) => point.month < month && !point.partial && point.income_cents > 0)
    .slice(-3)
    .map((point) => point.income_cents)
    .toSorted((a, b) => a - b)
  if (before.length === 0) return null
  const middle = Math.floor(before.length / 2)
  return before.length % 2 === 1 ? before[middle] : Math.round((before[middle - 1] + before[middle]) / 2)
}

/** RD$ as the cards write it: whole units, «−» for negatives, a non-breaking space. */
function dop(cents: number): string {
  const whole = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(Math.abs(cents) / 100)
  return `${cents < 0 && whole !== '0' ? '−' : ''}RD$ ${whole}`
}

test('the figures on the cards are the API\'s', async ({ page }) => {
  for (const month of [NEWEST, '2025-12']) {
    const summary = await (await page.request.get(`/api/summary?month=${month}`)).json()
    const pace = await (await page.request.get(`/api/summary/pace?month=${month}`)).json()
    const shared = await (await page.request.get('/api/shared')).json()
    await page.goto(`/?month=${month}`)
    await cardsReady(page)
    // The hero is the month's total (provisional ones included), as far as the pace counts.
    await expect(page.getByTestId('spending-total')).toHaveText(dop(summary.total_cents))
    expect(pace.total_to_date_cents).toBe(summary.total_cents)
    const flow = card(page, 'flow')
    await expect(flow).toContainText(dop(summary.income_cents))
    await expect(flow).toContainText(dop(summary.income_cents - summary.net_cents))
    if (month === NEWEST) {
      // In progress, below the usual income, with less than nothing left so far: it waits.
      expect(summary.option.partial).toBe(true)
      expect(summary.net_cents).toBeLessThan(0)
      const usual = usualIncome(summary.trend, month)!
      expect(summary.income_cents).toBeLessThan(usual * 0.8)
      await expect(flow.getByTestId('flow-kept')).toHaveCount(0)
      await expect(flow.getByTestId('flow-expected')).toHaveText(
        t('home.flow.expectedAmount', { amount: dop(usual) }),
      )
      await expect(flow.getByTestId('flow-waiting')).toBeVisible()
    } else {
      await expect(flow.getByTestId('flow-kept')).toHaveText(dop(summary.net_cents))
      await expect(flow.getByTestId('flow-waiting')).toHaveCount(0)
    }
    const dopTotal = shared.totals.find((total: { currency: string }) => total.currency === 'DOP')
    await expect(card(page, 'shared').getByTestId('shared-owed')).toHaveText(
      dop(dopTotal.owed_to_me_cents),
    )
    await expect(card(page, 'shared').getByTestId('shared-owe')).toHaveText(dop(dopTotal.i_owe_cents))
  }
})

test('flow: before the income the month waits; once it is in, what stayed, and the dot when closed', async ({
  page,
}) => {
  // More went out than came in (other specs change December's figures on the same database:
  // the month's own numbers are set here), with the income known only through 15 December or
  // complete, and a usual income set per case.
  let through: string | null = '2025-12-15'
  let usual = 2_000_000
  await page.route('**/api/summary?**', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: {
        ...body,
        income_cents: 1_000_000,
        net_cents: -500_000,
        income_through: through,
        trend: [
          ...body.trend.filter((point: { month: string }) => point.month !== '2025-12'),
          {
            ...body.trend.find((point: { month: string }) => point.month === '2025-12'),
            month: '2025-12',
            partial: false,
            income_cents: 1_000_000,
            income_habitual_cents: usual,
          },
        ].toSorted((a, b) => a.month.localeCompare(b.month)),
      },
    })
  })
  await page.goto('/?month=2025-12')
  const flow = card(page, 'flow')
  // Half the usual income in so far: no leftover line, nor a dot; the income it expects instead.
  await expect(flow.getByTestId('flow-through')).toHaveText(
    t('summary.income.through', { day: '15 dic' }), // spanish-ui: short day built with Intl
  )
  await expect(flow.getByTestId('flow-kept')).toHaveCount(0)
  await expect(flow.getByTestId('flow-overspent')).toHaveCount(0)
  await expect(flow.getByTestId('flow-expected')).toHaveText(
    t('home.flow.expectedAmount', { amount: dop(2_000_000) }),
  )
  await expect(flow.getByTestId('flow-waiting')).toHaveText(t('home.flow.keptLater'))
  // Each row carries its own bar on one scale (the usual income): half of it came in.
  await expect(flow.getByTestId('flow-bar')).toHaveCount(2)
  expect(
    await flow.getByTestId('flow-bar').first().evaluate((bar) => (bar.firstElementChild as HTMLElement).style.width),
  ).toBe('50%')
  await expect(flow).toContainText(dop(1_000_000))
  await expect(flow).toContainText(dop(1_500_000))
  await expect(flow.locator('a[data-card-link]')).toHaveAccessibleName(
    t('home.flow.waitingLabel', { in: plain(dop(1_000_000)), out: plain(dop(1_500_000)) }),
  )

  // Most of the usual income in, still open: what stayed shows, neutral (no dot).
  usual = 1_100_000
  await page.reload()
  await expect(flow.getByTestId('flow-through')).toBeVisible()
  await expect(flow.getByTestId('flow-kept')).toHaveText(dop(-500_000))
  await expect(flow.getByTestId('flow-overspent')).toHaveCount(0)
  await expect(flow.getByTestId('flow-waiting')).toHaveCount(0)
  await expect(flow.getByTestId('flow-expected')).toHaveCount(0)

  // The income complete: what stayed, and the dot for spending more than came in.
  through = null
  usual = 2_000_000
  await page.reload()
  await expect(flow.getByTestId('flow-through')).toHaveCount(0)
  await expect(flow.getByTestId('flow-kept')).toContainText(dop(-500_000))
  await expect(flow.getByTestId('flow-overspent')).toHaveAccessibleName(t('home.flow.overspent'))
  await expect(flow.getByTestId('flow-waiting')).toHaveCount(0)
})

test('«Upcoming» shows the recurring warnings and leads to Recurring', async ({ page }) => {
  await page.goto(`/?month=${NEWEST}`)
  const alerts = card(page, 'upcoming').getByTestId('upcoming-alerts')
  await expect(alerts).toContainText(t('home.upcoming.alerts', { count: 1 }))
  await expect(alerts).toContainText(PRICE_UP)
  await card(page, 'upcoming').getByRole('link', { name: t('home.upcoming.title') }).click()
  await expect(page).toHaveURL('/recurring')
})

test('«Shared» leads to Pending only when Pending adds to its figures, keeping the accounts', async ({
  page,
}) => {
  const shared = await (await page.request.get('/api/shared')).json()
  const dopTotal = shared.totals.find((total: { currency: string }) => total.currency === 'DOP')
  // Pending's RD$ figures (other specs change the exchanges on the same database: they are set
  // here): `extra` more owed to you than the card's own balance (an exchange), or the same.
  let extra = 1_234_500
  await page.route('**/api/pending**', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: {
        ...body,
        owed_to_me_dop_cents: dopTotal.owed_to_me_cents + extra,
        i_owe_dop_cents: dopTotal.i_owe_cents,
      },
    })
  })
  for (const accounts of [null, VISA_ACCOUNT]) {
    const query = accounts ? `&accounts=${encodeURIComponent(accounts)}` : ''
    await page.goto(`/?month=${NEWEST}${query}`)
    // The card's own RD$ figures, in a span of each row's value.
    const sharedCard = card(page, 'shared')
    await expect(sharedCard.locator('dd > [data-testid="shared-owed"]').first()).toHaveText(
      dop(dopTotal.owed_to_me_cents),
    )
    await expect(sharedCard.locator('dd > [data-testid="shared-owe"]').first()).toHaveText(
      dop(dopTotal.i_owe_cents),
    )
    // A short link, no sentence repeating figures.
    const line = sharedCard.getByTestId('shared-pending')
    await expect(line).toHaveText(t('home.shared.pendingLink'))
    await expect(sharedCard).not.toContainText(t('home.shared.pending', { owed: '', owe: '' }).split(':')[0])
    await line.click()
    await expect(page).toHaveURL(
      accounts ? `/pending?accounts=${encodeURIComponent(accounts)}` : '/pending',
    )
    // …where the figures are the ones the card did not have.
    await expect
      .poll(async () => plain((await page.getByTestId('pending-owed').textContent()) ?? '').trim())
      .toBe(plain(dop(dopTotal.owed_to_me_cents + extra)))
  }

  // When Pending's RD$ figures are the card's own, there is no link.
  extra = 0
  await page.goto(`/?month=${NEWEST}`)
  await expect(card(page, 'shared').getByTestId('shared-owed').first()).toBeVisible()
  await expect(card(page, 'shared').getByTestId('shared-pending')).toHaveCount(0)
})

test('a card that does not load says so and retries', async ({ page }) => {
  let fail = true
  await page.route('**/api/review?**', (route) =>
    fail ? route.fulfill({ status: 500, json: { detail: 'made-up failure' } }) : route.fallback(),
  )
  await page.goto(`/?month=${NEWEST}`)
  const review = card(page, 'review')
  await expect(review.getByRole('alert')).toContainText(
    t('common.loadError', { what: t('home.what.review') }),
  )
  fail = false
  await review.getByRole('button', { name: t('common.retry') }).click()
  await expect(review.getByRole('alert')).toHaveCount(0)
  // Retrying stays on the Summary: the button sits above the card's link.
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
  // The summary's answer is held until the pace has been asked for: if the pace waited for the
  // summary, neither would arrive.
  await page.route(`**/api/summary?month=${NEWEST}`, async (route) => {
    await expect.poll(() => calls.includes(pace)).toBe(true)
    await route.continue()
  })

  await page.goto(`/?month=${NEWEST}`)

  await cardsReady(page)
  expect(calls.filter((call) => call === pace)).toHaveLength(1)
})

test('the months around are fetched ahead: changing the month shows it without the server', async ({
  page,
}) => {
  const calls = apiCalls(page)
  const around = ['2025-12', NEWEST].flatMap((month) => [
    `/api/summary?month=${month}`,
    `/api/summary/pace?month=${month}`,
  ])
  await page.goto('/?month=2026-01')
  await cardsReady(page)
  await expect.poll(() => around.every((call) => calls.includes(call))).toBe(true)
  // From here on the server never answers about the older month again: what shows next can
  // only be what was fetched ahead.
  await page.route('**/api/summary**month=2025-12**', () => {})

  await page.getByRole('button', { name: t('months.previous') }).first().click()

  await expect(page).toHaveURL('/?month=2025-12')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('2025')
  await expect(card(page, 'spending')).toBeVisible()
  await expect(card(page, 'categories')).toBeVisible()
  await expect(page.locator('[data-testid="summary-cards"] [aria-busy="true"]')).toHaveCount(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

// The Summary fetches the months around in the background: a request still on its way through a
// route of this file when a test ends is dropped, not reported as that test's failure.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
