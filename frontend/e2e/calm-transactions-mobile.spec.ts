// The calm Transactions screen on a phone (projects `mobile`, `iphone` and `mobile-360`): the
// sentence on top, the header's month steps (‹ chip ›) and «+», the quick chips, one card per day and the
// month swipe. Made-up data from tests/e2e_server.py (today 2026-02-20, a visit on record with
// three new expenses since). Read-only: «New» would mark them as seen, so that request is answered
// here without reaching the server.
import { expect, test, type Locator, type Page } from './fixtures'
import { swipe } from './swipe'
import type { Tx } from '../src/lib/api'
import { escapeRegExp, t } from './text'

const MONTH = '2026-02'
const FEBRUARY = 'Febrero' // spanish-ui: month name built with Intl
const JANUARY = 'Enero' // spanish-ui: month name built with Intl
const LIST = t('transactions.list.label')

function chips(page: Page): Locator {
  return page.getByRole('group', { name: t('transactions.filters.scope') })
}

function monthChip(page: Page, month: string): Locator {
  return page.locator('[data-app-header]').getByRole('button', { name: t('months.chipLabel', { month }) })
}

/** Answers «seen» without touching the server's data, and counts the calls. */
async function fakeSeen(page: Page): Promise<() => number> {
  let calls = 0
  await page.route('**/api/today/seen', (route) => {
    calls += 1
    return route.fulfill({ json: { marked: 0 } })
  })
  return () => calls
}

async function monthItems(page: Page): Promise<Tx[]> {
  const response = await page.request.get(`/api/transactions?month=${MONTH}`)
  return ((await response.json()) as { items: Tx[] }).items
}

/** The month's rows that arrived since the last visit (what «New» shows), as the server has them
 * now: other specs share the server, so nothing here assumes a fixed number. */
async function newInMonth(page: Page): Promise<string[]> {
  const today = (await (await page.request.get(`/api/today?month=${MONTH}`)).json()) as {
    since: { count: number; fingerprints: string[] } | null
  }
  const month = new Set((await monthItems(page)).map((tx) => tx.fingerprint))
  return today.since && today.since.count > 0 ? today.since.fingerprints.filter((fp) => month.has(fp)) : []
}

/** The month's rows waiting in Review. */
async function toReview(page: Page): Promise<Set<string>> {
  const review = (await (await page.request.get(`/api/review?month=${MONTH}`)).json()) as {
    fingerprint: string
    reviewed: boolean
  }[]
  const month = new Set((await monthItems(page)).map((tx) => tx.fingerprint))
  return new Set(review.filter((item) => !item.reviewed && month.has(item.fingerprint)).map((item) => item.fingerprint))
}

test.beforeEach(async ({ page }) => {
  await fakeSeen(page)
})

test('a sentence on top, the month chip and «+» in the header, no floating button', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}`)
  const items = await monthItems(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    t('transactions.headline.inProgress', { month: FEBRUARY }),
  )
  await expect(page.locator('main header [aria-live="polite"]')).toContainText(
    t('transactions.sentence.count', { count: items.length }),
  )
  await expect(monthChip(page, FEBRUARY)).toBeVisible()
  await expect(page.locator('[data-quick-cash]')).toHaveCount(0)

  // The header's «+» asks what to record; «Efectivo» opens the cash sheet.
  await page
    .locator('[data-app-header]')
    .getByRole('button', { name: t('vouchers.add.label'), exact: true })
    .click()
  await page
    .getByRole('dialog', { name: t('vouchers.add.title') })
    .getByRole('button', { name: t('vouchers.add.cash') })
    .click()
  const sheet = page.getByRole('dialog', { name: t('cashBox.quick.title') })
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test('one card per day with its label and total; names in title case, questions on a line of their own', async ({
  page,
}) => {
  await page.goto(`/transactions?month=${MONTH}`)
  const list = page.getByRole('region', { name: LIST })
  const first = list.locator('[data-day-header]').first()
  await expect(first).toHaveCSS('text-transform', 'uppercase')
  await expect(first).toContainText('RD$')

  // A transfer the bank printed in capitals reads in title case; the stored text is unchanged.
  const items = await monthItems(page)
  const capitals = items.find((tx) => tx.merchant === tx.merchant.toUpperCase() && /[A-Z]{4}/.test(tx.merchant))!
  const row = list.locator(`[data-fingerprint="${capitals.fingerprint}"]`)
  await expect(row).toContainText(capitals.merchant, { ignoreCase: true })
  await expect(row).not.toContainText(capitals.merchant)

  // A question (one-off?, exchange?, investment?) sits under the row, below the caption.
  const questions = [
    t('transactions.question.oneOff'),
    t('transactions.question.exchange'),
    t('transactions.question.investment'),
  ]
  const asking = list
    .locator('[data-fingerprint]')
    .filter({ hasText: new RegExp(questions.map(escapeRegExp).join('|')) })
  if ((await asking.count()) > 0) {
    const askedRow = asking.first()
    const question = askedRow.getByText(new RegExp(questions.map(escapeRegExp).join('|'))).first()
    // Name and caption take the first two lines; the question starts below them.
    expect((await question.boundingBox())!.y).toBeGreaterThan((await askedRow.boundingBox())!.y + 40)
  }

  // Rows keep a 44 px target and the page does not scroll sideways.
  for (const height of await list.locator('[data-fingerprint]').evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().height),
  ))
    expect(height).toBeGreaterThanOrEqual(44)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('«New · N» shows what arrived since the last visit and sends it as seen', async ({ page }) => {
  const seen = await fakeSeen(page)
  const fresh = await newInMonth(page)
  test.skip(fresh.length === 0, 'another spec already marked the visit as seen')
  await page.goto(`/transactions?month=${MONTH}`)
  const list = page.getByRole('region', { name: LIST })
  const pills = list.getByText(t('transactions.badge.new'), { exact: true })
  await expect(pills).toHaveCount(fresh.length)
  await expect(chips(page).getByRole('button', { name: t('transactions.filters.scopeMonth') })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await chips(page).getByRole('button', { name: t('transactions.quick.new', { count: fresh.length }) }).click()
  await expect(page).toHaveURL(/view=new/)
  await expect(list.locator('[data-fingerprint]')).toHaveCount(fresh.length)
  for (const fingerprint of fresh) await expect(list.locator(`[data-fingerprint="${fingerprint}"]`)).toBeVisible()
  await expect(pills).toHaveCount(fresh.length)
  await expect.poll(seen).toBe(1)

  await chips(page).getByRole('button', { name: t('transactions.filters.scopeMonth') }).click()
  await expect(page).not.toHaveURL(/view=/)
  await expect.poll(() => list.locator('[data-fingerprint]').count()).toBeGreaterThan(fresh.length)
})

test('«To review» keeps only the rows waiting in Review', async ({ page }) => {
  const pending = await toReview(page)
  test.skip(pending.size === 0, 'nothing left to review in the month')
  await page.goto(`/transactions?month=${MONTH}`)
  await chips(page).getByRole('button', { name: t('transactions.quick.review', { count: pending.size }) }).click()
  await expect(page).toHaveURL(/view=review/)
  const list = page.getByRole('region', { name: LIST })
  await expect(list.locator('[data-fingerprint]')).toHaveCount(pending.size)
  for (const fingerprint of pending) await expect(list.locator(`[data-fingerprint="${fingerprint}"]`)).toBeVisible()
})

test('the month chip opens the grid as a bottom sheet and changes the month', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}&q=FICTICIO`)
  await monthChip(page, FEBRUARY).click()
  const grid = page.getByRole('dialog', { name: t('months.pick') })
  await expect(grid).toBeVisible()
  await grid.getByRole('button', { name: new RegExp(`^${JANUARY} 2026`) }).click()
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(page).toHaveURL(/q=FICTICIO/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(JANUARY)
  await expect(monthChip(page, JANUARY)).toBeVisible()
})


test('the header arrows show that the month moves and step to the neighbour month', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}&q=FICTICIO`)
  const header = page.locator('[data-app-header]')
  const older = header.getByRole('button', { name: t('months.steps.older') })
  const newer = header.getByRole('button', { name: t('months.steps.newer') })
  await expect(older).toBeVisible()
  await expect(newer).toBeDisabled() // February is the newest month with data
  // The steps, the chip and «+» fit in the header without sideways scroll.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  for (const button of [older, newer]) {
    const box = await button.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }

  await older.click()
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(page).toHaveURL(/q=FICTICIO/)
  await expect(monthChip(page, JANUARY)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(JANUARY)
  await newer.click()
  await expect(monthChip(page, FEBRUARY)).toBeVisible()

  // The longest names, with the year, fit whole: on a phone the header keeps only the logo's mark.
  await page.goto('/transactions?month=2025-12')
  const name = page.locator('[data-app-header] [data-month-chip] button span').first()
  await expect(name).toHaveText(/2025/)
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('a sideways swipe on the list moves to the neighbour month and the chip follows', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}`)
  const list = page.getByRole('region', { name: LIST })
  await expect(list.locator('[data-fingerprint]').first()).toBeVisible()
  await swipe(list.locator('[data-day-header]').first(), 100, 300)
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(monthChip(page, JANUARY)).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(JANUARY)
  // And back, once January's rows are in: to the left, the next month.
  await expect(list).toHaveAttribute('aria-busy', 'false')
  await swipe(list.locator('[data-day-header]').first(), 300, 100)
  await expect(monthChip(page, FEBRUARY)).toBeVisible()
})

test('dragging along the quick chips never changes the month', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}`)
  await expect(chips(page)).toBeVisible()
  await swipe(chips(page), 100, 300)
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/month=2026-02/)
  await expect(monthChip(page, FEBRUARY)).toBeVisible()
})
