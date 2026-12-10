import { type APIRequestContext, expect, type Page, test } from './fixtures'
import { displayName } from '../src/lib/displayName'
import { literal, t } from './text'

// Made-up data from tests/e2e_server.py: December 2025 complete; January and February in
// progress, and the server's today is 20 February 2026. This file runs after board.spec.ts on
// the same database: it does not depend on what was marked there (it only reads, or undoes what
// it marks).
// Row and month labels of the months table come from the backend catalog (web.report.*, month
// labels), so they are data here.
const COMPARE = t('reports.compare.title')
const INSIGHTS = t('reports.insights.title')
const DECEMBER_LABEL = 'Diciembre 2025' // spanish-data: backend month label
const STREAMING = 'STREAMING FICTICIO'
const TABLE = '/reports?tab=trends&view=table'
const TRAVEL = 'Viajes' // spanish-data: seeded category

interface Changes {
  current_cents: number
  reference_cents: number
  categories: { category: string; current_cents: number; reference_cents: number }[]
}

/** What the server compares (earlier specs may have marked expenses as one-off, which leaves
 * them out): the screen must say the same. */
async function changes(request: APIRequestContext, query: string): Promise<Changes> {
  const response = await request.get(`/api/reports/changes?${query}`)
  expect(response.ok()).toBe(true)
  return (await response.json()) as Changes
}

const dop = (cents: number) => `RD$ ${Math.round(cents / 100).toLocaleString('en-US')}`

const headline = (page: Page) => page.getByTestId('changes-headline')
const tab = (page: Page, key: 'compare' | 'trends' | 'breakdown' | 'worth') =>
  page.getByRole('tab', { name: t(`reports.tabs.${key}`) })
const reference = (page: Page) => page.getByLabel(t('reports.changes.refLabel'))

test('reports: the menu opens Compare, with one title and the month against the previous one', async ({
  page,
  request,
}) => {
  const found = await changes(request, 'month=2026-02')
  await page.goto('/')
  await page
    .getByRole('navigation', { name: t('shell.nav.label') })
    .getByRole('link', { name: t('shell.nav.reports') })
    .click()
  await expect(tab(page, 'compare')).toHaveAttribute('aria-selected', 'true')
  // February (in progress, the 20th) against January up to the same day: the sentence is the
  // screen's only h1.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `${t('reports.changes.above', { month: 'Febrero', reference: 'enero' })}.`, // spanish-ui: month names from Intl
  )
  await expect(headline(page)).toHaveAttribute('data-state', 'up')
  await expect(page.getByTestId('changes-sub')).toContainText(t('reports.changes.when.day', { day: 20 }))
  // The two bars: February and January, the same amounts the server compares.
  const bars = page.locator('[data-compare-bars]')
  await expect(bars).toContainText(dop(found.current_cents))
  await expect(bars).toContainText(dop(found.reference_cents))
  await expect(reference(page)).toHaveValue('previous')
})

test('reports: a category row opens its transactions of the month with the accounts', async ({
  page,
  request,
}) => {
  const found = await changes(request, 'month=2026-02&accounts=demo%3Acredit_card')
  // The server sends the largest change first, and so does the list.
  const top = found.categories[0]
  expect(top.current_cents).toBeGreaterThan(top.reference_cents)
  await page.goto('/reports?accounts=demo%3Acredit_card')
  const first = page.getByTestId('changes-moved').locator('[data-variance-row]').first()
  await expect(first).toContainText(top.category)
  await expect(first).toContainText(`+${dop(top.current_cents - top.reference_cents)}`)
  await expect(first).toContainText(dop(top.current_cents))
  await expect(first).toContainText(dop(top.reference_cents))
  await first.click()
  await expect(page).toHaveURL(/\/transactions\?month=2026-02&category=[^&]+&kind=expense&accounts=demo%3Acredit_card/)
  expect(new URL(page.url()).searchParams.get('category')).toBe(top.category)
  await expect(page.getByRole('heading', { level: 1, name: t('transactions.title') })).toBeVisible()
})

test('reports: the reference is chosen and travels in the URL', async ({ page, request }) => {
  const lastYear = await changes(request, 'month=2026-02&reference=last_year')
  const biggest = [...lastYear.categories].sort((a, b) => b.current_cents - a.current_cents)[0]
  await page.goto('/reports')
  await expect(headline(page)).toBeVisible()
  await reference(page).selectOption('average')
  await expect(page).toHaveURL(/vs=average/)
  await expect(headline(page)).toHaveText(
    `${t('reports.changes.above', {
      month: 'Febrero', // spanish-ui: month name from Intl
      reference: t('reports.changes.name.average', { count: 2 }),
    })}.`,
  )
  // The rows say what the second bar is: the average.
  const row = page.locator('[data-variance-row]').first()
  await expect(row.locator('[data-bar="teal-light"]')).toContainText(t('reports.changes.averageShort'))
  // Another month: December, whole, cut at the same day as February.
  await reference(page).selectOption('2025-12')
  await expect(page).toHaveURL(/vs=2025-12/)
  await expect(headline(page)).toContainText('diciembre 2025') // spanish-ui: month name from Intl
  // Nothing on record a year earlier: it says so instead of comparing with zero.
  await reference(page).selectOption('last_year')
  await expect(headline(page)).toHaveAttribute('data-state', 'noReference')
  await expect(page.getByTestId('changes-sub')).toHaveText(t('reports.changes.noReferenceNote'))
  // Without a reference, the month's amounts alone, the largest first.
  await expect(page.getByTestId('changes-amounts').getByRole('link').first()).toHaveText(
    `${biggest.category}${dop(biggest.current_cents)}`,
  )
  // Back to the default: the URL is clean again.
  await reference(page).selectOption('previous')
  await expect(page).not.toHaveURL(/vs=/)
})

test('reports: a finished month compares whole months; the first one has nothing before', async ({
  page,
}) => {
  await page.goto('/reports?month=2026-01&vs=2025-12')
  // January is over on the server's today (20 February) and so is December: whole months.
  await expect(page.getByTestId('changes-sub')).toContainText(t('reports.changes.when.whole'))
  await page.goto('/reports?month=2025-12&vs=2025-12')
  // December cannot be its own reference: back to «previous», which has no data.
  await expect(reference(page)).toHaveValue('previous')
  await expect(headline(page)).toHaveAttribute('data-state', 'noReference')
})

test('reports: each tab has its address and keeps the month', async ({ page }) => {
  await page.goto('/reports?month=2026-01')
  await tab(page, 'trends').click()
  await expect(page).toHaveURL(/tab=trends/)
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(page.getByRole('region', { name: t('reports.trends.chartTitle', { count: 6 }) })).toBeVisible()
  await tab(page, 'breakdown').click()
  await expect(page).toHaveURL(/tab=breakdown/)
  await expect(page.getByRole('region', { name: t('reports.flow.title') })).toBeVisible()
  // The month shows in its chip (spanish-data: backend month label).
  await expect(page.getByRole('button', { name: t('months.chipLabel', { month: 'Enero 2026' }) })).toBeVisible()
  await tab(page, 'worth').click()
  await expect(page).toHaveURL(/tab=worth/)
  await expect(page.getByRole('region', { name: t('reports.worth.title') })).toBeVisible()
  // Net worth has no month.
  await expect(page.locator('[data-month-chip]')).toHaveCount(0)
  await page.getByRole('link', { name: t('reports.worth.accounts') }).click()
  await expect(page).toHaveURL(/\/accounts$/)
  // Every tab keeps a single title.
  for (const key of ['compare', 'trends', 'breakdown', 'worth'] as const) {
    await page.goto(`/reports?tab=${key}`)
    await expect(tab(page, key)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  }
  // Compare is the plain address.
  await tab(page, 'compare').click()
  await expect(page).not.toHaveURL(/tab=/)
})

test('reports: at 390 px Compare does not scroll sideways and its rows are 44 px touch targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports')
  await expect(headline(page)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  for (const row of await page.locator('[data-variance-row]').all()) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  for (const key of ['compare', 'trends', 'breakdown', 'worth'] as const) {
    const box = (await tab(page, key).boundingBox())!
    expect(box.height, key).toBeGreaterThanOrEqual(40)
  }
  expect((await reference(page).boundingBox())!.height).toBeGreaterThanOrEqual(44)
})

test('reports: Trends opens the table of months on request', async ({ page }) => {
  await page.goto('/reports?tab=trends')
  await expect(page.getByRole('region', { name: COMPARE })).toHaveCount(0)
  await page.getByRole('button', { name: t('reports.trends.showTable') }).click()
  await expect(page).toHaveURL(/view=table/)
  const table = page.getByRole('region', { name: COMPARE })
  await expect(table.getByRole('columnheader')).toContainText([
    t('reports.compare.row'),
    'Diciembre 25', // spanish-data: backend month label
    /Enero 26/, // spanish-data: backend month label
    /Febrero 26/, // spanish-data: backend month label
  ])
  const rows = table.getByRole('rowheader')
  await expect(rows.nth(0)).toHaveText('Ingresos') // spanish-data: web.report.income
  await expect(rows.nth(1)).toHaveText('Gastos') // spanish-data: web.report.expenses
  await expect(rows.nth(2)).toHaveText('Transferencias a terceros') // spanish-data: web.report.third_party
  await expect(rows.nth(3)).toHaveText('Te quedó') // spanish-data: web.report.net
  await expect(table.getByRole('row', { name: /^Gastos/ })).toContainText('19,883') // spanish-data
  await page.getByRole('button', { name: t('reports.trends.hideTable') }).click()
  await expect(page.getByRole('region', { name: COMPARE })).toHaveCount(0)
  await expect(page).not.toHaveURL(/view=/)
})

test('reports: a cell opens Transactions with the month, the category and the accounts', async ({
  page,
}) => {
  await page.goto(`${TABLE}&accounts=demo%3Acredit_card`)
  const table = page.getByRole('region', { name: COMPARE })
  const cell = t('reports.compare.cellLabel', {
    row: TRAVEL,
    month: 'Febrero 2026', // spanish-data: backend month label
    amount: '45,000',
    title: '',
  })
  await table.getByRole('link', { name: literal(cell.replace(/\. $/, ''), { start: true }) }).click()
  await expect(page).toHaveURL(/\/transactions\?month=2026-02&category=Viajes&accounts=demo%3Acredit_card/)
  await expect(page.getByRole('heading', { level: 1, name: t('transactions.title') })).toBeVisible()
})

test('reports: the range is chosen with "From" and "To"', async ({ page }) => {
  await page.goto(TABLE)
  const table = page.getByRole('region', { name: COMPARE })
  await table.getByLabel(t('reports.compare.from')).selectOption('2026-01')
  await expect(page).toHaveURL(/from=2026-01/)
  await expect(table.getByRole('columnheader', { name: /Diciembre/ })).toHaveCount(0) // spanish-data
  await expect(table.getByRole('columnheader', { name: /Enero 26/ })).toBeVisible() // spanish-data
})

test('review: the "To review" history filters by kind and allows reviewing again', async ({
  page,
}) => {
  await page.goto('/review')
  // Folded under the month's list: it loads when opened.
  await expect(page.getByRole('region', { name: t('reports.history.title') })).toHaveCount(0)
  await page.getByText(t('review.historyFold'), { exact: true }).click()
  const history = page.getByRole('region', { name: t('reports.history.title') })
  await expect(history).toContainText(displayName(STREAMING))
  const largeTransfer = history.getByRole('button', {
    name: t('review.kind.largeThirdParty'),
    exact: true,
  })
  await largeTransfer.click()
  await expect(largeTransfer).toHaveAttribute('aria-pressed', 'true')
  await expect(history).not.toContainText(displayName(STREAMING))

  // Only price rises; the streaming item may be reviewed or not: it is changed and undone.
  await history.getByRole('button', { name: t('review.kind.priceUp'), exact: true }).click()
  const undo = history.getByRole('button', {
    name: t('review.row.reviewAgainLabel', { merchant: STREAMING }),
  })
  const done = history.getByRole('button', { name: t('review.reviewedLabel', { merchant: STREAMING }) })
  await expect(undo.or(done)).toBeVisible()
  const wasReviewed = await undo.isVisible()
  await (wasReviewed ? undo : done).click()
  await expect(wasReviewed ? done : undo).toBeVisible()
  await (wasReviewed ? done : undo).click()
  await expect(wasReviewed ? undo : done).toBeVisible()
})

test('reports: at 390 px the table scrolls inside its box, not the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(TABLE)
  const scroller = page
    .getByRole('region', { name: COMPARE })
    .getByLabel(literal(t('reports.compare.tableLabel').split(' (')[0]))
  await expect(scroller).toBeVisible()
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(pageWidth).toBeLessThanOrEqual(390)
  const overflow = await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)
  expect(overflow).toBe(true)
})

test.describe('saved insights', () => {
  test.describe.configure({ mode: 'serial' })
  const DECEMBER = '2025-12'
  // Folded at the end of the breakdown: the month's saved analysis, or how to ask for one.
  const ANALYSIS = t('reports.breakdown.analysis', { label: DECEMBER_LABEL })
  const TEXT = 'Diciembre: la ferretería explica casi todo el gasto.' // spanish-data
  const CORRECTED = 'Diciembre corregido.' // spanish-data

  test('reports: a month without insight offers to copy the command', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(`/reports?tab=breakdown&month=${DECEMBER}`)
    await page.getByText(ANALYSIS, { exact: true }).click()
    const section = page.getByRole('region', { name: INSIGHTS, exact: true })
    await expect(section).toContainText('michelito analysis 2025-12')
    const copy = section.getByRole('button', {
      name: t('reports.insights.copyCommandLabel', { label: DECEMBER_LABEL }),
    })
    await copy.click()
    await expect(copy).toHaveText(t('summary.insight.copied'))
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('michelito analysis 2025-12')
  })

  test('summary: the saved insight shows in the Insight tab of "Month reading"', async ({
    page,
    request,
  }) => {
    // Like `michelito insight save`: the API saves it with the fingerprint of today's data.
    const saved = await request.put(`/api/insights/${DECEMBER}`, {
      headers: { 'X-Michelito': '1' },
      data: { text: TEXT },
    })
    expect(saved.ok()).toBe(true)
    await page.goto(`/reports?tab=breakdown&month=${DECEMBER}`)
    const card = page.getByRole('region', { name: t('summary.reading.title') })
    const tab = card.getByRole('tab', { name: t('summary.reading.tab.insight') })
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(card.getByRole('tabpanel')).toContainText(TEXT)
    // Not even the start of the stale note.
    await expect(card).not.toContainText(t('reports.insight.stale').split(' ').slice(0, 3).join(' '))
    await page.goto('/reports?tab=breakdown&month=2026-01')
    await expect(page.getByRole('button', { name: t('months.chipLabel', { month: 'Enero 2026' }) })).toBeVisible() // spanish-data: backend month label
    await expect(page.getByRole('tab', { name: t('summary.reading.tab.insight') })).toHaveCount(0)
  })

  test('reports: it is edited and deleted', async ({ page }) => {
    await page.goto(`/reports?tab=breakdown&month=${DECEMBER}`)
    await page.getByText(ANALYSIS, { exact: true }).click()
    const section = page.getByRole('region', { name: INSIGHTS, exact: true })
    const saved = section.getByRole('list', { name: t('reports.insights.savedLabel') })
    await expect(saved).toContainText(DECEMBER_LABEL)
    await expect(section).not.toContainText('michelito analysis 2025-12')
    await saved
      .getByRole('button', { name: t('reports.insights.editAction', { label: DECEMBER_LABEL }) })
      .click()
    await saved.getByLabel(t('reports.insights.editLabel', { label: DECEMBER_LABEL })).fill(CORRECTED)
    await saved.getByRole('button', { name: t('common.save') }).click()
    await expect(saved).toContainText(CORRECTED)

    await saved
      .getByRole('button', { name: t('reports.insights.deleteAction', { label: DECEMBER_LABEL }) })
      .click()
    await saved.getByRole('button', { name: t('reports.insights.yesDelete') }).click()
    await expect(section).toContainText('michelito analysis 2025-12')
    await expect(section.getByRole('list', { name: t('reports.insights.savedLabel') })).toHaveCount(0)
  })
})
