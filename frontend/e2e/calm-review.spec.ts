import { expect, test, type Page } from './fixtures'
import { literal, t } from './text'

// The calm Review screen (/review): a sentence, one card per item with its kind pill, a whole
// sentence saying why, the day and account, and buttons that say what they do. The list is
// fixed with page.route (other specs review these items on the same server); the recurring
// series behind the price rise is the e2e server's own.

const FEBRUARY = '2026-02'
const URL = `/review?month=${FEBRUARY}`

const BASE = {
  month: FEBRUARY,
  reviewed: false,
  investment_id: null,
  category_id: null,
  reserve_id: null,
  group_id: null,
  contact_id: null,
  payment_id: null,
  payment_ids: [],
  provisional: false,
  receipt_id: null,
  plan_id: null,
  installment_number: null,
  loan_id: null,
  exchange_with: null,
  exchange_rate: null,
}
// The unusual income's pair: the US$ 1,000 that went out the next day (63.70 per US$).
const PAIR = {
  fingerprint: 'calm-transfer',
  day: '2026-02-13',
  merchant: 'TRANSFERENCIA A PERSONA FICTICIA',
  account_label: 'FICTICIO Cuenta corriente 777-0', // spanish-data
  amount_cents: 100_000,
  currency: 'USD',
}
const ITEMS = [
  {
    ...BASE,
    kind: 'one_off',
    fingerprint: 'calm-one-off',
    day: '2026-02-06',
    merchant: 'AGENCIA FICTICIA',
    description: 'AGENCIA FICTICIA VIAJES',
    account_label: 'VISA DEMO ···4242',
    amount_cents: 4_500_000,
    currency: 'DOP',
    amount_dop_cents: 4_500_000,
    reason: 'categoría poco usada · comercio nuevo', // spanish-data: the backend's reason text
  },
  {
    ...BASE,
    kind: 'large_third_party',
    fingerprint: 'calm-transfer',
    day: '2026-02-13',
    merchant: 'TRANSFERENCIA A PERSONA FICTICIA',
    description: 'TRANSFERENCIA A PERSONA FICTICIA',
    account_label: 'FICTICIO Cuenta corriente 777-0', // spanish-data
    amount_cents: 100_000,
    currency: 'USD',
    amount_dop_cents: 6_370_000,
    reason: 'Transferencia a terceros de RD$ 63,700', // spanish-data: the backend's reason text
  },
  {
    ...BASE,
    kind: 'unusual_income',
    fingerprint: 'calm-income',
    day: '2026-02-12',
    merchant: 'DEPOSITO CAMBIO FICTICIO',
    description: 'DEPOSITO CAMBIO FICTICIO',
    account_label: 'FICTICIO Cuenta corriente 777-0', // spanish-data
    amount_cents: 6_370_000,
    currency: 'DOP',
    amount_dop_cents: 6_370_000,
    reason: 'Ingreso de RD$ 63,700 de una contraparte nueva', // spanish-data: the backend's reason text
    exchange_with: PAIR,
    exchange_rate: '63.7000',
  },
  {
    ...BASE,
    kind: 'price_up',
    fingerprint: 'calm-price',
    day: '2026-02-05',
    merchant: 'STREAMING FICTICIO',
    description: 'STREAMING FICTICIO',
    account_label: 'VISA DEMO ···4242',
    amount_cents: 1199,
    currency: 'USD',
    amount_dop_cents: 76_376,
    reason: 'Subió de US$ 9.99 a US$ 11.99', // spanish-data: the backend's reason text
  },
]

async function fixedList(page: Page, items: unknown[] = ITEMS): Promise<void> {
  await page.route('**/api/review?**', (route) => route.fulfill({ json: items }))
}

const LIST = literal(t('review.cardTitle', { count: 0 }).replace(' (0)', ''))
const list = (page: Page) => page.getByRole('region', { name: LIST })
const card = (page: Page, merchant: string) => list(page).getByRole('listitem').filter({ hasText: merchant })

test('the sentence counts what waits and each item is its own card', async ({ page }) => {
  await fixedList(page)
  await page.goto(URL)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('review.headline.waiting', { count: 4 }),
  )
  await expect(page.locator('[data-headline]')).toContainText(
    t('review.headline.sub', { month: 'febrero' }), // spanish-data
  )
  await expect(list(page).locator('[data-review-item]')).toHaveCount(4)

  const oneOff = card(page, 'AGENCIA FICTICIA')
  await expect(oneOff).toContainText(t('review.kind.oneOff'))
  await expect(oneOff).toContainText('RD$ 45,000')
  await expect(oneOff).toContainText(`Categoría poco usada, comercio nuevo. ${t('review.why.oneOffTail')}`) // spanish-data
  await expect(oneOff).toContainText('6 feb · VISA DEMO ···4242')
  await expect(
    oneOff.getByRole('button', { name: t('review.card.oneOffLabel', { merchant: 'AGENCIA FICTICIA' }) }),
  ).toHaveText(t('review.card.oneOff'))
  await expect(
    oneOff.getByRole('button', { name: t('review.card.normalLabel', { merchant: 'AGENCIA FICTICIA' }) }),
  ).toHaveText(t('review.card.normal'))

  const transfer = card(page, 'TRANSFERENCIA A PERSONA')
  await expect(transfer).toContainText(t('review.card.original', { amount: 'US$ 1,000.00' }))
  await expect(transfer.getByRole('button', { name: /^Está bien/ })).toHaveText(t('review.card.fine')) // spanish-ui
  await expect(transfer.getByRole('link', { name: literal(t('review.card.seeTransaction')) })).toBeVisible()

  // Unusual income: "It is a currency exchange" first, "It is fine", "See transaction", and the
  // sentence that names its pair.
  const income = card(page, 'DEPOSITO CAMBIO')
  await expect(income).toContainText('+RD$ 63,700')
  await expect(income.getByRole('button')).toHaveCount(2)
  const merchant = 'DEPOSITO CAMBIO FICTICIO'
  await expect(income.getByRole('button').first()).toHaveAccessibleName(t('review.card.exchangeLabel', { merchant }))
  await expect(income.getByRole('button').first()).toHaveText(t('review.card.exchange'))
  await expect(income.getByRole('button', { name: t('review.card.fineLabel', { merchant }) })).toBeVisible()
  await expect(income.getByRole('link', { name: literal(t('review.card.seeTransaction')) })).toBeVisible()
  await expect(income.getByTestId('exchange-hint')).toHaveText(
    t('review.why.exchangeHint', {
      day: '13 feb', // spanish-data
      amount: 'US$ 1,000.00',
      account: `${t('accounts.bankType.checking')} ···7770`,
      rate: '63.70',
    }),
  )
  // Without a pair there is no hint, but the answer stays.
  await expect(transfer.getByTestId('exchange-hint')).toHaveCount(0)
})

test('«It is a currency exchange» pairs it, takes it off the list and offers «Undo»', async ({ page }) => {
  const merchant = 'DEPOSITO CAMBIO FICTICIO'
  // Fixed answers: the real ones would change the shared demo data other specs read.
  let marked = false
  const posted: unknown[] = []
  let undone = 0
  await page.route('**/api/review?**', (route) =>
    route.fulfill({ json: marked ? ITEMS.filter((item) => item.kind !== 'unusual_income') : ITEMS }),
  )
  await page.route('**/api/review/unusual_income/*/exchange', async (route) => {
    posted.push(route.request().postDataJSON())
    marked = true
    await route.fulfill({ json: { fingerprint: 'calm-income', exchange_id: 7, log_id: 41 } })
  })
  await page.route('**/api/log/41/undo', async (route) => {
    undone += 1
    marked = false
    await route.fulfill({ json: {} })
  })
  await page.goto(URL)

  await card(page, merchant).getByRole('button', { name: t('review.card.exchangeLabel', { merchant }) }).click()

  expect(posted).toEqual([{ with_fingerprint: 'calm-transfer' }])
  await expect(card(page, merchant)).toHaveCount(0)
  const toast = page.getByRole('status').filter({ hasText: t('review.card.exchangeDone') })
  await expect(toast).toBeVisible()
  await toast.getByRole('button', { name: t('home.calm.toast.undo') }).click()
  await expect.poll(() => undone).toBe(1)
  await expect(card(page, merchant)).toHaveCount(1)
})

test('a price rise says what it costs a year and leads to Recurring', async ({ page }) => {
  await fixedList(page)
  await page.goto(URL)
  const rise = card(page, 'STREAMING FICTICIO')
  await expect(rise).toContainText(
    t('review.why.priceUpMonthly', { before: 'US$ 9.99', after: 'US$ 11.99', yearly: 'RD$ 1,529' }),
  )
  await expect(
    rise.getByRole('button', { name: t('review.card.gotItLabel', { merchant: 'STREAMING FICTICIO' }) }),
  ).toBeVisible()
  await rise.getByRole('link', { name: t('review.card.seeRecurring') }).click()
  await expect(page).toHaveURL(/\/recurring$/)
})

test('«See transaction» opens it in Transactions', async ({ page }) => {
  await page.goto(URL)
  const income = card(page, 'DEPOSITO CAMBIO FICTICIO')
  await income.getByRole('link', { name: t('review.card.seeTransactionLabel', { merchant: 'DEPOSITO CAMBIO FICTICIO' }) }).click()
  await expect(page).toHaveURL(new RegExp(`/transactions\\?month=${FEBRUARY}&tx=`))
})

test('«It is fine» moves it to «Already reviewed this month»; reviewing it again brings it back', async ({
  page,
}) => {
  const merchant = 'DEPOSITO CAMBIO FICTICIO'
  await page.goto(URL)
  await card(page, merchant).getByRole('button', { name: t('review.card.fineLabel', { merchant }) }).click()
  await expect(card(page, merchant)).toHaveCount(0)

  const fold = page.getByRole('button', { name: new RegExp(`^${t('review.reviewedFold', { count: 0 }).split(' (')[0]}`) })
  await fold.click()
  await page.getByRole('button', { name: t('review.row.reviewAgainLabel', { merchant }) }).click()
  await expect(card(page, merchant)).toHaveCount(1)
})

test('nothing to review: the sentence says so', async ({ page }) => {
  await fixedList(page, [])
  await page.goto(URL)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('review.headline.empty', { month: 'febrero' }), // spanish-data
  )
})

test('at 390 px nothing scrolls sideways and the buttons are 44 px tall', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await fixedList(page)
  await page.goto(URL)
  await expect(list(page).locator('[data-review-item]')).toHaveCount(4)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  for (const button of await list(page).getByRole('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})

test('the menu has a Review link with how many things wait, and it opens Review', async ({ page }) => {
  await fixedList(page)
  await page.route('**/api/proposals', (route) => route.fulfill({ json: [] }))
  await page.goto('/')
  // On a phone it lives in the «More» sheet, and «More» carries a dot while something waits.
  const phone = (page.viewportSize()?.width ?? 1280) < 768
  if (phone) {
    const more = page.locator('[data-bottom-bar]').getByRole('button', { name: literal(t('shell.nav.more')) })
    await expect(more.locator('[data-more-dot]')).toBeVisible()
    await more.click()
  }
  const menu = phone ? page.getByRole('dialog') : page.locator('nav[aria-label]').first()
  const link = menu.getByRole('link', { name: literal(t('shell.nav.review')) })
  const count = link.locator('[data-nav-count]')
  await expect(count).toHaveText('4')
  await expect(link).toHaveAccessibleName(`${t('shell.nav.review')} ${t('shell.nav.reviewCount', { count: 4 })}`)
  await link.click()
  await expect(page).toHaveURL(/\/review/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('Review has the Summary row of filters: «‹ month ›» without the year', async ({ page }) => {
  await fixedList(page)
  await page.goto(URL)
  const header = page.getByTestId('review-header')
  await expect(header.locator('[data-month-chip]')).toHaveText(/^febrero$/i) // spanish-data
  await expect(page.locator('[data-header-controls] [data-month-chip]')).toHaveCount(0)
  await header.getByRole('button', { name: t('months.steps.older') }).click()
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(header.locator('[data-month-chip]')).toHaveText(/^enero$/i) // spanish-data
})
