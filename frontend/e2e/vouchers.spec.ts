import { expect, test, type Locator, type Page } from './fixtures'
import { t } from './text'

// Transfer vouchers in Review and against a statement, on the made-up data of tests/e2e_server.py
// (its "today" is 2026-02-20; the browser clock is set to the same day) and its test-only routes
// (tests/e2e_vouchers.py): a voucher the connector proposed from an image, recorded from Review;
// a sent voucher its statement never showed, reversed from Review; and a voucher a statement
// confirmed, matched by mistake and undone. The form, the own pair, the duplicate reference, the
// group line, editing and deleting are in transfer-vouchers.spec.ts. Desktop and both phones; each
// test starts from the same database (reset route).

const TODAY = '2026-02-20'
const MONTH = TODAY.slice(0, 7)
const WRITE = { 'X-Michelito': '1' }
const CHECKING = 'ficticio:checking:777-0'
const PENDING = t('transactions.badge.provisional')
const LUIS = 'Luis' // spanish-data: the made-up person who owes the user
// spanish-data: begin (the backend's reason text, and a made-up person)
const NOT_IN_STATEMENT = 'No hay ningún cargo parecido en tu estado de febrero: probablemente no se cobró.'
const PEDRO = 'Pedro Ficticio'
const STATEMENT_ROW = /TRANSFERENCIA A PEDRO FICTICIO/i
// spanish-data: end

test.describe.configure({ mode: 'serial' })

test.beforeEach(async ({ page, request }) => {
  expect((await request.post('/e2e/reset', { headers: WRITE })).ok()).toBe(true)
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`))
})

function list(page: Page): Locator {
  return page.getByRole('region', { name: t('common.transactionListLabel') })
}

function row(page: Page, fingerprint: string): Locator {
  return list(page).locator(`[data-fingerprint="${fingerprint}"]`)
}

/** The total over the day card that lists the row (RD$ cents, only read to compare). */
async function dayTotal(page: Page, fingerprint: string): Promise<number> {
  // `has` looks inside each day card: the row's locator from there, not from the list.
  const day = list(page).getByRole('group').filter({ has: page.locator(`[data-fingerprint="${fingerprint}"]`) })
  const text = await day.locator('[data-day-header] > span').nth(1).textContent()
  return Math.round(Number((text ?? '').replace(/[^\d.]/g, '')) * 100)
}

async function openTransfer(page: Page) {
  await page.goto(`/transactions?month=${MONTH}`)
  await page.getByRole('button', { name: t('vouchers.add.label'), exact: true }).click()
  await page
    .getByRole('dialog', { name: t('vouchers.add.title') })
    .getByRole('button', { name: t('vouchers.add.transfer') })
    .click()
  return page.getByRole('dialog', { name: t('vouchers.add.transfer') })
}

test('a voucher proposed from an image is recorded from Review and waits to be confirmed', async ({
  page,
}) => {
  const proposed = await page.request.post('/e2e/vouchers/proposal', { headers: WRITE })
  expect(proposed.ok()).toBe(true)
  const { proposal_id: id } = await proposed.json()

  await page.goto(`/review?proposal=${id}`)
  const card = page.getByTestId('proposal').filter({ has: page.locator(`#proposal-${id}`) })
  const item = card.getByTestId('proposal-voucher')
  await expect(item).toContainText(t('vouchers.proposal.in', { amount: 'RD$ 2,500.00', name: LUIS }))
  await expect(item).toContainText('TRF-5821')
  await expect(item.getByRole('checkbox')).toBeChecked()
  await card.getByRole('button', { name: t('vouchers.proposal.apply', { count: 1 }) }).click()
  await expect(page.getByTestId('proposal')).toHaveCount(0)

  const [answered] = await (await page.request.get('/api/proposals')).json()
  const fingerprint: string = answered.vouchers[0].fingerprint
  expect(fingerprint).not.toBe('')
  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, fingerprint)).toContainText(PENDING)
})

test('a sent voucher its statement never showed is to review; reversed, it stays listed out of the totals', async ({
  page,
}) => {
  // February 5 is inside the checking statement that closed on February 15.
  const dialog = await openTransfer(page)
  await dialog.getByRole('radio', { name: t('vouchers.mode.out') }).click()
  await dialog.getByLabel(t('vouchers.form.amount')).fill('6,000')
  await dialog.getByLabel(t('vouchers.form.accountOut')).selectOption(CHECKING)
  await dialog.getByLabel(t('vouchers.form.day')).fill('2026-02-05')
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(dialog).toHaveCount(0)

  const listed = await (await page.request.get(`/api/transactions?month=${MONTH}`)).json()
  const sent = (listed.items as { fingerprint: string; voucher: { mode: string } | null }[]).find(
    (tx) => tx.voucher?.mode === 'out',
  )!
  const review = await (await page.request.get(`/api/review?month=${MONTH}`)).json()
  const unconfirmed = (review as { kind: string; fingerprint: string; merchant: string }[]).find(
    (entry) => entry.kind === 'unconfirmed' && entry.fingerprint === sent.fingerprint,
  )!

  // It counts in its day (a transfer out) while it waits for its statement.
  await page.goto(`/transactions?month=${MONTH}`)
  const dayWith = await dayTotal(page, sent.fingerprint)

  await page.goto(`/review?month=${MONTH}`)
  const section = page.locator('section[aria-labelledby="review-title"]')
  const card = section.getByRole('listitem').filter({ hasText: NOT_IN_STATEMENT })
  await expect(card).toHaveCount(1)
  const merchant = unconfirmed.merchant
  await expect(card.getByRole('button', { name: t('review.row.keepLabel', { merchant }) })).toBeVisible()
  await card.getByRole('button', { name: t('review.row.reverseLabel', { merchant }) }).click()
  await expect(section.getByRole('listitem').filter({ hasText: NOT_IN_STATEMENT })).toHaveCount(0)

  // Listed, struck through, and out of its day's total.
  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, sent.fingerprint)).toHaveCount(1)
  await expect(row(page, sent.fingerprint).getByTestId('reversed-badge')).toHaveText(t('transactions.badge.reversed'))
  await expect(row(page, sent.fingerprint)).not.toContainText(PENDING)
  await expect.poll(() => dayTotal(page, sent.fingerprint)).toBe(dayWith - 6_000_00)
})

test('a voucher its statement confirmed by mistake goes back to waiting for confirmation', async ({ page }) => {
  const recorded = await page.request.post('/api/vouchers', {
    headers: WRITE,
    data: {
      mode: 'out',
      account: CHECKING,
      day: '2026-02-17',
      amount_cents: 300_000,
      currency: 'DOP',
      counterparty: PEDRO,
    },
  })
  expect(recorded.status()).toBe(201)
  const [fingerprint] = (await recorded.json()).fingerprints as string[]
  const stored = await page.request.post('/e2e/vouchers/statement', { headers: WRITE })
  expect(await stored.json()).toEqual({ status: 'parsed' })

  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, fingerprint)).not.toContainText(PENDING)
  await row(page, fingerprint).click()
  const actions = page.getByTestId('voucher-actions')
  await expect(actions).toContainText(t('vouchers.actions.unconfirmHint'))
  await expect(actions.getByRole('button', { name: t('vouchers.actions.edit') })).toHaveCount(0)
  await actions.getByRole('button', { name: t('vouchers.actions.unconfirm') }).click()
  // Open again: it can be edited or deleted, and the statement's row stands apart.
  await expect(actions.getByRole('button', { name: t('vouchers.actions.edit') })).toBeVisible()

  await page.goto(`/transactions?month=${MONTH}`)
  await expect(row(page, fingerprint)).toContainText(PENDING)
  const statementRow = list(page).locator('[data-fingerprint]').filter({ hasText: STATEMENT_ROW })
  await expect(statementRow).toHaveCount(1)
  await expect(statementRow).not.toContainText(PENDING)
})
