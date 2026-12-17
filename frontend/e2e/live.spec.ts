import type { APIRequestContext } from '@playwright/test'
import { expect, test, type Locator, type Page } from './fixtures'
import { escapeRegExp, t } from './text'

// Live sync on its own server (tests/e2e_server.py --live, see tests/e2e_live.py): the base data
// plus six made-up provisional purchases on the synthetic Popular card in February. Runs on a
// desktop, on a phone and on WebKit at an iPhone's size; each test starts from the same database
// (reset route).
const MONTH = '2026-02'
const COLMADO = /COLMADO FICTICIO/i
const BOOKSTORE = /LIBRERIA FICTICIA/i
const SHOES = /ZAPATERIA FICTICIA/i
// spanish-data: begin (made-up merchants, as tests/e2e_live.py stores them)
const ICE = /HELADOS INVENTADOS/i
const ICE_ALERT = 'HELADOS INVENTADOS'
const ICE_ROW = 'HELADOS INVENTADOS SANTO DOMINGO'
// The bakery charged RD$ 1,900 and, the same day, RD$ 1,520: the first was reversed.
const BAKERY = /PANADERIA IMAGINARIA/i
const BAKERY_NAME = 'PANADERIA IMAGINARIA'
const BAKERY_QUESTION = '¿Se reversó el de RD$ 1,900? Llegó otro de RD$ 1,520 en PANADERIA IMAGINARIA'
// spanish-data: end
const FIRST_CHARGE = /RD\$\s1,900/
const SECOND_CHARGE = /RD\$\s1,520/
const REVERSED = 'reversed-badge'

// The ice cream shop: alerted for RD$ 900, charged RD$ 1,150 on the statement.
const ICE_DIFFERENCE = t('review.near.difference', { amount: '+RD$ 250.00' })
const ICE_QUESTION = t('transactions.question.nearAlert', { amount: 'RD$ 900' })
const HEALTH = 'Salud' // spanish-data
const WRITE = { 'X-Michelito': '1' }
const PENDING = t('transactions.badge.provisional')

test.describe.configure({ mode: 'serial' })

test.beforeEach(async ({ request }) => {
  expect((await request.post('/e2e/reset', { headers: WRITE })).ok()).toBe(true)
})

function isPhone(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1280) < 768
}

function list(page: Page): Locator {
  return page.getByRole('region', { name: t('common.transactionListLabel') })
}

function row(page: Page, name: RegExp): Locator {
  return list(page).locator('[data-fingerprint]').filter({ hasText: name })
}

function detail(page: Page): Locator {
  return isPhone(page) ? page.locator('[data-mobile-detail]') : page.getByRole('complementary')
}

/** Turns on the pending filter (with its count): in the search row on a desktop, over the list
 * among the quick chips on a phone (never inside the filters sheet). */
async function onlyProvisional(page: Page, count: number): Promise<void> {
  const toggle = page.getByRole('search').getByRole('button', { name: t('vouchers.filter.count', { count }) })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
}

test('provisional rows carry the badge and the filter leaves only them', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}`)
  for (const name of [COLMADO, BOOKSTORE, SHOES, ICE]) {
    await expect(row(page, name)).toContainText(PENDING)
  }
  const statementRow = row(page, /SUPERMERCADO FICTICIO/i)
  await expect(statementRow).toHaveCount(1)
  await expect(statementRow).not.toContainText(PENDING)

  await onlyProvisional(page, 6)
  await expect(page).toHaveURL(/provisional=1/)
  await expect(list(page).locator('[data-fingerprint]')).toHaveCount(6)
})

test('a provisional can be categorized and its detail says it is pending', async ({ page }) => {
  await page.goto(`/transactions?month=${MONTH}`)
  await row(page, BOOKSTORE).click()
  const panel = detail(page)
  await expect(panel.getByTestId('provisional-note')).toContainText(
    t('transactions.provisional.title'),
  )
  if (isPhone(page)) {
    const change = escapeRegExp(t('transactions.detail.changeCategory', { category: '@' }))
    await panel.getByRole('button', { name: new RegExp(change.replace('@', '.*')) }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByLabel(t('transactions.filters.category')).selectOption(HEALTH)
    await sheet.getByLabel(t('transactions.detail.onlyThis')).check()
    await sheet.getByRole('button', { name: t('transactions.save') }).click()
    await expect(sheet).toHaveCount(0)
    await panel.getByRole('button', { name: t('transactions.detail.back') }).click()
  } else {
    await panel.getByLabel(t('transactions.filters.category')).selectOption(HEALTH)
    await panel.getByLabel(t('transactions.detail.onlyThis')).check()
    await panel.getByRole('button', { name: t('transactions.save') }).click()
    await expect(page.getByRole('status').filter({ hasText: t('transactions.saved') })).toBeVisible()
  }
  await expect(row(page, BOOKSTORE)).toContainText(HEALTH)
  await expect(row(page, BOOKSTORE)).toContainText(PENDING)
})

test('a statement confirms one; the one it lacks is to review and can be reversed', async ({
  page,
  request,
}) => {
  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, COLMADO)).toContainText(PENDING)
  const before = await row(page, COLMADO).getAttribute('data-fingerprint')
  const stored = await request.post('/e2e/live/statement', { headers: WRITE })
  expect(await stored.json()).toEqual({ status: 'parsed' })

  await page.reload()
  await expect(row(page, COLMADO)).toHaveCount(1) // the same row, now confirmed
  await expect(row(page, COLMADO)).toHaveAttribute('data-fingerprint', before!)
  await expect(row(page, COLMADO)).not.toContainText(PENDING)
  await expect(row(page, BOOKSTORE)).toContainText(PENDING)
  const shoesDay = await dayTotal(page, SHOES)
  const spentBefore = await spent(request)

  await page.goto(`/review?month=${MONTH}`)
  const review = page.locator('section[aria-labelledby="review-title"]')
  const item = review.getByRole('listitem').filter({ hasText: SHOES })
  await expect(item).toContainText(t('review.kind.unconfirmed'))
  const merchant = 'ZAPATERIA FICTICIA'
  await expect(item.getByRole('button', { name: t('review.row.keepLabel', { merchant }) })).toBeVisible()
  await item.getByRole('button', { name: t('review.row.reverseLabel', { merchant }) }).click()
  await expect(review.getByRole('listitem').filter({ hasText: SHOES })).toHaveCount(0)

  // Still listed, struck through, and counted nowhere: not in its day nor in the month.
  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, BOOKSTORE)).toHaveCount(1)
  await expect(row(page, SHOES)).toHaveCount(1)
  await expect(row(page, SHOES).getByTestId(REVERSED)).toHaveText(t('transactions.badge.reversed'))
  await expect(row(page, SHOES)).not.toContainText(PENDING)
  await expect.poll(() => dayTotal(page, SHOES)).toBe(shoesDay - 990_00)
  expect(await spent(request)).toBe(spentBefore - 990_00)
})

test('the Summary says how much of the month is still without a statement', async ({ page }) => {
  await page.goto(`/?month=${MONTH}`)
  // RD$ 845 + RD$ 1,230 + RD$ 990 + RD$ 900 + RD$ 1,900 + RD$ 1,520, on the freshness line.
  await expect(page.getByTestId('coverage-pill')).toContainText(
    t('home.calm.fresh.provisional', { amount: 'RD$ 7,385' }),
  )
})

/** The total over the day card that lists the row (RD$ cents; a day of only income is positive
 * too, it is only read to compare). */
async function dayTotal(page: Page, name: RegExp): Promise<number> {
  // `has` looks inside each day card: the row's locator from there, not from the list.
  const day = list(page).getByRole('group').filter({ has: page.locator('[data-fingerprint]', { hasText: name }) })
  const text = await day.locator('[data-day-header] > span').nth(1).textContent()
  return Math.round(Number((text ?? '').replace(/[^\d.]/g, '')) * 100)
}

/** The month's expenses as the Summary counts them (RD$ cents). */
async function spent(request: APIRequestContext): Promise<number> {
  const summary = await request.get(`/api/summary?month=${MONTH}`)
  expect(summary.ok()).toBe(true)
  return ((await summary.json()) as { total_cents: number }).total_cents
}

// What the statement adds to February while the ice cream shop is undecided: its RD$ 250 more
// (the row's RD$ 1,150 instead of the alert's RD$ 900, never both). Its other new row is in January.
const STATEMENT_ADDS = 250_00

test('Review offers the near statement row under its alert and "it is this one" links them', async ({
  page,
  request,
}) => {
  const before = await spent(request)
  expect((await request.post('/e2e/live/statement', { headers: WRITE })).ok()).toBe(true)
  expect(await spent(request)).toBe(before + STATEMENT_ADDS)

  await page.goto(`/review?month=${MONTH}`)
  const review = page.locator('section[aria-labelledby="review-title"]')
  const item = review.locator('[data-review-item="unconfirmed"]').filter({ hasText: ICE })
  await expect(item).toHaveCount(1)
  const near = item.getByTestId('near-row')
  await expect(near).toHaveCount(1)
  await expect(near).toContainText(ICE_ROW)
  await expect(near).toContainText('RD$ 1,150.00')
  await expect(near).toContainText(ICE_DIFFERENCE)
  // Reversed and Keep are still there, as second choices.
  const merchant = ICE_ALERT
  await expect(item.getByRole('button', { name: t('review.row.reverseLabel', { merchant }) })).toBeVisible()
  await expect(item.getByRole('button', { name: t('review.row.keepLabel', { merchant }) })).toBeVisible()
  // The shoe store has no near row: nothing is listed under it.
  const shoes = review.locator('[data-review-item="unconfirmed"]').filter({ hasText: SHOES })
  await expect(shoes).toHaveCount(1)
  await expect(shoes.getByTestId('near-row')).toHaveCount(0)

  const label = t('review.near.thisLabel', { description: ICE_ROW, amount: 'RD$ 1,150.00' })
  await near.getByRole('button', { name: label }).click()
  await expect(item).toHaveCount(0)

  await page.goto(`/transactions?month=${MONTH}`)
  const linked = row(page, ICE)
  await expect(linked).toHaveCount(1)
  await expect(linked).toContainText('RD$ 1,150')
  await expect(linked).not.toContainText(ICE_QUESTION)
  await expect(linked).not.toContainText(PENDING)
  expect(await spent(request)).toBe(before + STATEMENT_ADDS) // counted once, at the statement's amount
})

test('the statement row asks about its alert; "keep both" shows the alert again', async ({
  page,
  request,
}) => {
  expect((await request.post('/e2e/live/statement', { headers: WRITE })).ok()).toBe(true)
  await page.goto(`/transactions?month=${MONTH}`)
  const statementRow = row(page, ICE)
  await expect(statementRow).toHaveCount(1) // the alert is hidden while the row stands in for it
  await expect(statementRow).toContainText(ICE_QUESTION)
  await expect(statementRow).not.toContainText(PENDING)
  const fingerprint = await statementRow.getAttribute('data-fingerprint')

  await statementRow.click()
  const section = detail(page).getByTestId('near-alert')
  await expect(section).toContainText(ICE_ALERT)
  await expect(section).toContainText('RD$ 900.00')
  await expect(section).toContainText(t('transactions.near.difference', { amount: '+RD$ 250.00' }))

  await section.getByRole('button', { name: t('transactions.near.keepLabel', { merchant: ICE_ALERT }) }).click()
  await expect(section).toHaveCount(0)
  if (isPhone(page)) await detail(page).getByRole('button', { name: t('transactions.detail.back') }).click()
  // Another charge: the alert shows (and counts) again, and the row asks nothing.
  await expect(row(page, ICE)).toHaveCount(2)
  await expect(list(page).locator(`[data-fingerprint="${fingerprint}"]`)).not.toContainText(ICE_QUESTION)
  await expect(row(page, ICE).filter({ hasText: PENDING })).toHaveCount(1)
})

test('"yes, it is this one" in the detail links the alert to the statement row', async ({ page, request }) => {
  const before = await spent(request)
  expect((await request.post('/e2e/live/statement', { headers: WRITE })).ok()).toBe(true)
  await page.goto(`/transactions?month=${MONTH}`)
  await row(page, ICE).click()
  const section = detail(page).getByTestId('near-alert')
  await section.getByRole('button', { name: t('transactions.near.yesLabel', { merchant: ICE_ALERT }) }).click()

  // The detail closes (the row now carries the alert's identity) and the list keeps one row.
  await expect(section).toHaveCount(0)
  const linked = row(page, ICE)
  await expect(linked).toHaveCount(1)
  await expect(linked).not.toContainText(ICE_QUESTION)
  await expect(linked).not.toContainText(PENDING)
  expect(await spent(request)).toBe(before + STATEMENT_ADDS)
})

test('"keep" in Review makes the alert count again next to its near row', async ({ page, request }) => {
  const before = await spent(request)
  expect((await request.post('/e2e/live/statement', { headers: WRITE })).ok()).toBe(true)
  await page.goto(`/review?month=${MONTH}`)
  const review = page.locator('section[aria-labelledby="review-title"]')
  const item = review.locator('[data-review-item="unconfirmed"]').filter({ hasText: ICE })
  await item.getByRole('button', { name: t('review.row.keepLabel', { merchant: ICE_ALERT }) }).click()
  await expect(item).toHaveCount(0)
  expect(await spent(request)).toBe(before + STATEMENT_ADDS + 900_00) // another charge: both count

  // In the app, without loading the page again: the shoe store's card opens Transactions, where
  // the alert shows again next to the row, which asks nothing now.
  const shoes = review.locator('[data-review-item="unconfirmed"]').filter({ hasText: SHOES })
  await shoes.getByRole('link').first().click()
  await expect(page).toHaveURL(/\/transactions\?/)
  if (isPhone(page)) await detail(page).getByRole('button', { name: t('transactions.detail.back') }).click()
  await expect(row(page, ICE)).toHaveCount(2)
  await expect(row(page, ICE).filter({ hasText: ICE_QUESTION })).toHaveCount(0)
})

function bakery(page: Page, amount: RegExp): Locator {
  return row(page, BAKERY).filter({ hasText: amount })
}

/** On a phone the detail covers the list: "Back" shows the list again. */
async function backToList(page: Page): Promise<void> {
  if (isPhone(page)) await detail(page).getByRole('button', { name: t('transactions.detail.back') }).click()
}

/** Both bakery charges are listed and count, as provisionals. */
async function bothCount(page: Page): Promise<void> {
  for (const amount of [FIRST_CHARGE, SECOND_CHARGE]) {
    await expect(bakery(page, amount)).toHaveCount(1)
    await expect(bakery(page, amount)).toContainText(PENDING)
    await expect(bakery(page, amount).getByTestId(REVERSED)).toHaveCount(0)
  }
  // February 17 has only the two bakery charges.
  await expect.poll(() => dayTotal(page, BAKERY)).toBe(3_420_00)
}

/** The RD$ 1,900 is listed struck through and counted nowhere; the RD$ 1,520 still counts. */
async function firstReversed(page: Page): Promise<void> {
  await expect(bakery(page, FIRST_CHARGE)).toHaveCount(1)
  await expect(bakery(page, FIRST_CHARGE).getByTestId(REVERSED)).toHaveText(t('transactions.badge.reversed'))
  await expect(bakery(page, FIRST_CHARGE)).not.toContainText(PENDING)
  await expect(bakery(page, SECOND_CHARGE)).toContainText(PENDING)
  await expect(bakery(page, SECOND_CHARGE).getByTestId(REVERSED)).toHaveCount(0)
  await expect.poll(() => dayTotal(page, BAKERY)).toBe(1_520_00)
}

function bakeryQuestion(page: Page): Locator {
  return page
    .locator('section[aria-labelledby="review-title"]')
    .locator('[data-review-item="possible_reversal"]')
    .filter({ hasText: BAKERY })
}

/** Whether Review still asks about the bakery's RD$ 1,900 (the month's items still to review). */
async function bakeryAsked(request: APIRequestContext): Promise<boolean> {
  const review = await request.get(`/api/review?month=${MONTH}`)
  expect(review.ok()).toBe(true)
  const items = (await review.json()) as { kind: string; merchant: string }[]
  return items.some((item) => item.kind === 'possible_reversal' && item.merchant === BAKERY_NAME)
}

test('"it was reversed" strikes a provisional out of the totals and "it was not" brings it back', async ({
  page,
  request,
}) => {
  const before = await spent(request)
  await page.goto(`/transactions?month=${MONTH}`)
  await bothCount(page)

  await bakery(page, FIRST_CHARGE).click()
  const reverse = t('transactions.reverse.label', { merchant: BAKERY_NAME })
  await detail(page).getByRole('button', { name: reverse }).click()
  // The detail now says it was reversed, with the way back.
  await expect(detail(page).getByTestId('reversed-note')).toContainText(t('transactions.reversed.pending'))
  await expect(detail(page).getByRole('button', { name: reverse })).toHaveCount(0)
  await backToList(page)
  await firstReversed(page)
  expect(await spent(request)).toBe(before - 1_900_00)

  await bakery(page, FIRST_CHARGE).click()
  await detail(page).getByRole('button', { name: t('transactions.reverse.undo') }).click()
  await expect(detail(page).getByTestId('provisional-note')).toBeVisible()
  await backToList(page)
  await bothCount(page)
  expect(await spent(request)).toBe(before)
})

test('Review asks whether the first charge was reversed; "yes" strikes it out', async ({ page, request }) => {
  const before = await spent(request)
  await page.goto(`/review?month=${MONTH}`)
  const item = bakeryQuestion(page)
  await expect(item).toHaveCount(1)
  await expect(item).toContainText(BAKERY_QUESTION)
  await expect(item).toContainText(t('review.kind.possibleReversal'))
  const merchant = BAKERY_NAME
  await expect(item.getByRole('button', { name: t('review.row.twoPurchasesLabel', { merchant }) })).toBeVisible()
  await item.getByRole('button', { name: t('review.row.reversedLabel', { merchant }) }).click()
  await expect(item).toHaveCount(0)
  expect(await spent(request)).toBe(before - 1_900_00)

  await page.goto(`/transactions?month=${MONTH}`)
  await firstReversed(page)
  expect(await bakeryAsked(request)).toBe(false) // not asked again
})

test('"no, two purchases" in Review leaves both charges counting', async ({ page, request }) => {
  const before = await spent(request)
  await page.goto(`/review?month=${MONTH}`)
  const item = bakeryQuestion(page)
  await expect(item).toHaveCount(1)
  const merchant = BAKERY_NAME
  await item.getByRole('button', { name: t('review.row.twoPurchasesLabel', { merchant }) }).click()
  await expect(item).toHaveCount(0)
  expect(await spent(request)).toBe(before)

  await page.goto(`/transactions?month=${MONTH}`)
  await bothCount(page)
  expect(await bakeryAsked(request)).toBe(false) // not asked again
})
