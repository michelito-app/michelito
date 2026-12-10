// The next pay on the calm Summary and «Es mi salario» in the transaction sheet (desktop and both
// phone projects). Made-up data from tests/e2e_server.py: today 2026-02-20 and two «Salario»
// deposits on the 15th (December and January), too few for Michelito to call them a pay on its own.
// Turning both on through the sheet makes a pay day on the 15th, and February's has not come yet.
// The file starts from a fresh database (fixtures.ts) and every test puts the switches back.
import { expect, test, type Page } from './fixtures'
import type { Tx } from '../src/lib/api'
import { t } from './text'

const WRITE = { 'X-Michelito': '1' }
const MONTHS = ['2025-12', '2026-01']
const NEWEST = '2026-02'

/** The made-up «Salario» deposits, oldest first. */
async function salaryDeposits(page: Page): Promise<Tx[]> {
  const found: Tx[] = []
  for (const month of MONTHS) {
    const response = await page.request.get(`/api/transactions?month=${month}`)
    const items = ((await response.json()) as { items: Tx[] }).items
    found.push(...items.filter((tx) => tx.kind === 'income' && tx.category === 'Salario'))
  }
  return found
}

/** Back to what Michelito detects, whatever the test did. */
async function restore(page: Page, deposits: readonly Tx[]) {
  for (const tx of deposits) {
    await page.request.put(`/api/transactions/${tx.fingerprint}/salary`, { headers: WRITE, data: { is_salary: null } })
  }
}

async function openSheet(page: Page, tx: Tx) {
  await page.goto(`/transactions?month=${tx.day.slice(0, 7)}&tx=${tx.fingerprint}`)
  return page.getByTestId('salary-card')
}

test.beforeEach(async ({ page }) => {
  // «Since…» would mark the Summary's expenses as seen: answered here, the server stays as it is.
  await page.route('**/api/today/seen', (route) => route.fulfill({ json: { marked: 0 } }))
})

test('two deposits are too few: the switches are off and the Summary keeps the month-end line', async ({ page }) => {
  const deposits = await salaryDeposits(page)
  expect(deposits).toHaveLength(2)

  const card = await openSheet(page, deposits[0])
  await expect(card.getByRole('switch', { name: t('transactions.salary.title') })).toHaveAttribute(
    'aria-checked',
    'false',
  )
  await expect(card.getByTestId('salary-text')).toHaveText(t('transactions.salary.off'))

  await page.goto(`/?month=${NEWEST}`)
  await expect(page.getByTestId('room-line')).toBeVisible()
  await expect(page.getByTestId('payday-line')).toHaveCount(0)
})

test('an expense has no salary switch', async ({ page }) => {
  const response = await page.request.get(`/api/transactions?month=${NEWEST}`)
  const expense = ((await response.json()) as { items: Tx[] }).items.find((tx) => tx.kind === 'expense')!
  await page.goto(`/transactions?month=${NEWEST}&tx=${expense.fingerprint}`)
  await expect(page.getByText(expense.description).first()).toBeVisible()
  await expect(page.getByTestId('salary-card')).toHaveCount(0)
})

test('turning both deposits on makes a pay day: the late pay on the Summary, each change in the log', async ({
  page,
}) => {
  const deposits = await salaryDeposits(page)
  try {
    // The first one alone: on, but it takes two to make a pay day.
    let card = await openSheet(page, deposits[0])
    const toggle = card.getByRole('switch', { name: t('transactions.salary.title') })
    const saved = page.waitForResponse((response) => response.url().endsWith('/salary') && response.request().method() === 'PUT')
    await toggle.click()
    expect((await saved).request().headers()['x-michelito']).toBe('1')
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(card.getByTestId('salary-text')).toHaveText(t('transactions.salary.alone'))

    // The second: now there is a pay on the 15th, and the sentence says so.
    card = await openSheet(page, deposits[1])
    await card.getByRole('switch', { name: t('transactions.salary.title') }).click()
    await expect(card.getByTestId('salary-text')).toContainText(/^Lo marcaste como salario: llega cerca del 15 cada mes/) // spanish-ui

    // The first one's sentence follows (one switch can change the others).
    card = await openSheet(page, deposits[0])
    await expect(card.getByTestId('salary-text')).toContainText('llega cerca del 15 cada mes') // spanish-ui

    // The Summary: February's pay (the 15th) has not arrived; no per-day figure.
    await page.goto(`/?month=${NEWEST}`)
    const line = page.getByTestId('payday-line')
    await expect(line).toBeVisible()
    await expect(line).toHaveAttribute('data-late', '')
    await expect(line).toContainText(t('home.calm.payday.late', { day: 15 }))
    await expect(line).toContainText(t('home.calm.payday.lateBy', { count: 5 }))
    await expect(line.getByRole('img', { name: t('home.calm.payday.progress') })).toBeVisible()
    await expect(page.getByTestId('payday-detail')).not.toContainText('por día') // spanish-ui
    await expect(page.getByTestId('room-line')).toHaveCount(0)

    // Both changes are in the log, as kind «Salario».
    const log = (await (await page.request.get('/api/log?kind=salary')).json()) as { items: { kind: string }[] }
    expect(log.items.filter((entry) => entry.kind === 'salary').length).toBeGreaterThanOrEqual(2)
  } finally {
    await restore(page, deposits)
  }
})

test('a pay due ahead: when, how far, the per-day figure and the «Salario» tile', async ({ page }) => {
  // Arrange: `/api/today` with a pay on Wednesday the 25th (the server's own has none yet)
  const payday = {
    next_day: '2026-02-25',
    days_until: 5,
    last_day: '2026-01-26',
    days: [25],
    amount_cents: 7_800_000,
    in_month: true,
    per_day_cents: 123_000,
  }
  await page.route('**/api/today?**', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({
      response,
      json: { ...body, payday, room: { ...body.room, left_cents: 1_845_000, per_day_cents: 230_600 } },
    })
  })

  // Act
  await page.goto(`/?month=${NEWEST}`)

  // Assert
  const line = page.getByTestId('payday-line')
  await expect(line).toContainText(t('home.calm.payday.on', { weekday: 'miércoles', day: 25 })) // spanish-ui: Intl weekday
  await expect(line).toContainText(t('home.upcoming.inDays', { count: 5 }))
  await expect(page.getByTestId('payday-detail')).toHaveText(/RD\$\s1,230 por día hasta el pago · quedan RD\$\s18,450/) // spanish-ui
  const tile = page.locator('[data-card="upcoming"]').getByText('Salario', { exact: true })
  await expect(tile).toBeVisible()
  await expect(page.locator('[data-card="upcoming"]')).toContainText(/~RD\$\s78,000/)
})
