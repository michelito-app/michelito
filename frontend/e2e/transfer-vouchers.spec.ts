import { expect, test, type Page } from './fixtures'
import { t } from './text'

// Transfer vouchers from the header's «+» on the made-up data of tests/e2e_server.py (its
// "today" is 2026-02-20; the browser clock is set to the same day). An own transfer writes two
// linked provisional legs, listed as one row; a sent transfer with a reference already used is
// refused with a «Ver» link; the detail edits and deletes a voucher. The last test undoes the
// writes through the change log, so the other specs see the data as it was.

const TODAY = '2026-02-20'
const MONTH = TODAY.slice(0, 7)
const WRITE = { 'X-Michelito': '1' }
const REFERENCE = 'E2E-TRF-0001'
const EDITED = 'E2E-TRF-0002'
let firstLogId = 0

interface Account {
  key: string
  label: string
  currencies: string[]
}

test.describe.configure({ mode: 'serial' })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`))
})

async function openTransfer(page: Page) {
  await page.goto(`/transactions?month=${MONTH}`)
  await page.getByRole('button', { name: t('vouchers.add.label'), exact: true }).click()
  await page
    .getByRole('dialog', { name: t('vouchers.add.title') })
    .getByRole('button', { name: t('vouchers.add.transfer') })
    .click()
  return page.getByRole('dialog', { name: t('vouchers.add.transfer') })
}

async function pendingCount(page: Page): Promise<number> {
  const list = await (await page.request.get(`/api/transactions?month=${MONTH}`)).json()
  return list.provisional_count
}

async function vouchersOfMonth(page: Page) {
  const list = await (await page.request.get(`/api/transactions?month=${MONTH}`)).json()
  return (
    list.items as {
      fingerprint: string
      amount_cents: number
      voucher: { mode: string; pair: string | null; counterparty: string } | null
    }[]
  ).filter(
    (tx) => tx.voucher,
  )
}

test('an own transfer writes two linked legs', async ({ page }) => {
  const log = await (await page.request.get('/api/log')).json()
  firstLogId = log.items.length ? log.items[0].id : 0
  const accounts: Account[] = await (await page.request.get('/api/vouchers/accounts')).json()
  test.skip(accounts.length < 2, 'needs two bank accounts')
  const from = accounts[0]
  const to = accounts.find((a) => a.key !== from.key && a.currencies.includes(from.currencies[0]))!

  const pendingBefore = await pendingCount(page)
  const dialog = await openTransfer(page)
  await dialog.getByRole('radio', { name: t('vouchers.mode.own') }).click()
  await expect(dialog.getByLabel(t('vouchers.form.day'))).toHaveValue(TODAY)
  await dialog.getByLabel(t('vouchers.form.amount')).fill('1,234.50')
  await dialog.getByLabel(t('vouchers.form.from')).selectOption(from.key)
  await dialog.getByLabel(t('vouchers.form.to')).selectOption(to.key)
  // No person nor category between the user's own accounts.
  await expect(dialog.getByLabel(t('vouchers.form.category'))).toHaveCount(0)
  await expect(dialog.getByLabel(t('vouchers.form.note'))).toHaveCount(0)
  await expect(dialog).toContainText(
    t('vouchers.form.ownFooter', { from: from.label, to: to.label }),
  )
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(dialog).toHaveCount(0)

  const legs = (await vouchersOfMonth(page)).filter((tx) => tx.voucher!.mode === 'own')
  expect(legs).toHaveLength(2)
  expect(legs[0].voucher!.pair).toBe(legs[1].fingerprint)

  // Both legs are in the month's list: one row, from one account to the other, pending.
  const rows = page.locator('[data-pair]')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(t('vouchers.row.own', { from: from.label, to: to.label }))
  await expect(rows).toContainText(t('transactions.badge.provisional'))
  // The out leg stands for the pair; the in leg is not a row of its own.
  const [out, into] = legs[0].amount_cents > 0 ? legs : [legs[1], legs[0]]
  await expect(rows).toHaveAttribute('data-fingerprint', out.fingerprint)
  await expect(page.locator(`[data-fingerprint="${into.fingerprint}"]`)).toHaveCount(0)
  // The pair counts once in the filter, as it shows once in the list; the chip is in view.
  expect(await pendingCount(page)).toBe(pendingBefore + 1)
  await expect(
    page
      .getByRole('search')
      .getByRole('button', { name: t('vouchers.filter.count', { count: pendingBefore + 1 }) }),
  ).toBeVisible()
})

test('a reference already used is refused with a link to the row in its month', async ({ page }) => {
  // The first one is in January: «Ver» still lands on its own month from February.
  let dialog = await openTransfer(page)
  await dialog.getByLabel(t('vouchers.form.amount')).fill('600')
  await dialog.getByLabel(t('vouchers.form.day')).fill('2026-01-25')
  await dialog.getByLabel(t('vouchers.form.reference')).fill(REFERENCE)
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(dialog).toHaveCount(0)

  // A page before, to tell a clean history from one with the sheet's entry left behind.
  await page.goto('/accounts')
  dialog = await openTransfer(page)
  await dialog.getByLabel(t('vouchers.form.amount')).fill('700')
  await dialog.getByLabel(t('vouchers.form.reference')).fill(REFERENCE)
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  const see = dialog.getByRole('alert').getByRole('link', { name: t('vouchers.form.see') })
  await expect(see).toBeVisible()
  await see.click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/transactions\?month=2026-01&tx=alert-/)
  // One Back returns to the page the form was opened from, and the next one to the page before
  // it: the sheet left no dead entry behind (it would hold a second Back on the same page).
  await page.goBack()
  await expect(page).toHaveURL(`/transactions?month=${MONTH}`)
  await page.goBack()
  await expect(page).toHaveURL('/accounts')
})

test('a person who owes in a group ticks the group line; unticking it brings back the category', async ({
  page,
}) => {
  const accounts: Account[] = await (await page.request.get('/api/vouchers/accounts')).json()
  const currency = accounts[0].currencies[0]
  const { contacts } = await (await page.request.get('/api/shared/contacts')).json()
  let found: { name: string; group: string; owed: number } | null = null
  for (const contact of contacts as { id: number; name: string; is_me: boolean }[]) {
    if (contact.is_me) continue
    const query = new URLSearchParams({ contact_id: String(contact.id), mode: 'in', currency })
    const hint = await (await page.request.get(`/api/vouchers/group-hint?${query}`)).json()
    if (hint) {
      found = { name: contact.name, group: hint.name, owed: hint.owed_cents }
      break
    }
  }
  expect(found, 'the made-up data has someone who owes in a group').not.toBeNull()

  const dialog = await openTransfer(page)
  await dialog.getByRole('radio', { name: t('vouchers.mode.in') }).click()
  await expect(dialog.getByLabel(t('vouchers.form.category'))).toBeVisible()
  await dialog.getByLabel(t('vouchers.form.personIn')).selectOption({ label: found!.name })
  const groupLine = dialog.getByRole('checkbox', { name: `«${found!.group}»` })
  await expect(groupLine).toBeChecked()
  await expect(dialog.getByLabel(t('vouchers.form.category'))).toHaveCount(0)
  await groupLine.uncheck()
  await expect(dialog.getByLabel(t('vouchers.form.category'))).toBeVisible()
  // Saved without the group, the person is still who the bank will name.
  await dialog.getByLabel(t('vouchers.form.amount')).fill('450')
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(dialog).toHaveCount(0)
  const received = (await vouchersOfMonth(page)).filter((tx) => tx.voucher!.mode === 'in')
  expect(received.map((tx) => tx.voucher!.counterparty)).toEqual([found!.name])
})

/** The detail of one voucher, opened from the list by its fingerprint. */
async function openVoucher(page: Page, fingerprint: string) {
  await page.goto(`/transactions?month=${MONTH}`)
  await page.locator(`[data-fingerprint="${fingerprint}"]`).click()
  const actions = page.getByTestId('voucher-actions')
  await expect(actions).toBeVisible()
  return actions
}

async function sentWith(page: Page, reference: string) {
  const list = await (await page.request.get(`/api/transactions?month=${MONTH}`)).json()
  return (
    list.items as { fingerprint: string; amount_cents: number; voucher: { reference: string | null } | null }[]
  ).find((tx) => tx.voucher?.reference === reference)
}

test('the detail edits a voucher’s amount', async ({ page }) => {
  const dialog = await openTransfer(page)
  await dialog.getByLabel(t('vouchers.form.amount')).fill('600')
  await dialog.getByLabel(t('vouchers.form.reference')).fill(EDITED)
  await dialog.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(dialog).toHaveCount(0)
  const sent = (await sentWith(page, EDITED))!

  const actions = await openVoucher(page, sent.fingerprint)
  await actions.getByRole('button', { name: t('vouchers.actions.edit') }).click()
  const form = page.getByRole('dialog', { name: t('vouchers.form.editTitle') })
  await expect(form.getByLabel(t('vouchers.form.amount'))).toHaveValue('600.00')
  await form.getByLabel(t('vouchers.form.amount')).fill('650')
  await form.getByRole('button', { name: t('vouchers.form.save') }).click()
  await expect(form).toHaveCount(0)
  await expect.poll(async () => (await sentWith(page, EDITED))?.amount_cents).toBe(65_000)
  // The detail stays open on the same voucher.
  await expect(page.getByTestId('voucher-actions')).toBeVisible()
})

test('the detail deletes a voucher after asking', async ({ page }) => {
  const sent = (await sentWith(page, EDITED))!
  const actions = await openVoucher(page, sent.fingerprint)
  await actions.getByRole('button', { name: t('vouchers.actions.delete') }).click()
  const ask = page.getByRole('alertdialog', { name: t('vouchers.actions.deleteLabel') })
  await expect(ask).toContainText(t('vouchers.actions.deleteWarning'))
  await ask.getByRole('button', { name: t('vouchers.actions.deleteConfirm') }).click()
  await expect(page.getByTestId('voucher-actions')).toHaveCount(0)
  await expect(page).not.toHaveURL(/tx=/)
  await expect(page.locator(`[data-fingerprint="${sent.fingerprint}"]`)).toHaveCount(0)
  expect(await sentWith(page, EDITED)).toBeUndefined()
})

test('the writes are undone', async ({ page }) => {
  const log = await (await page.request.get('/api/log')).json()
  // Newest first: the deletion and the edit are undone before the voucher they touched.
  const mine = log.items.filter(
    (item: { id: number; kind: string }) => item.id > firstLogId && item.kind.startsWith('voucher_'),
  )
  for (const item of mine) {
    const undone = await page.request.post(`/api/log/${item.id}/undo`, { headers: WRITE })
    expect(undone.status()).toBe(200)
  }
  expect(await vouchersOfMonth(page)).toEqual([])
})
