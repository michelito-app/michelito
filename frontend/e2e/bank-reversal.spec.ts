import { expect, test } from './fixtures'
import { t } from './text'

// Made-up data from tests/e2e_server.py (`_savings_dollars`): a US$ 50 card payment on
// 12 December 2025 that the bank gave back the same day with a "DEV LBTR" credit.
// These tests only read: they do not change the data the other specs expect.
// The list shows the cleaned-up merchant names.
const SENT = /^LBTR Pago Tarjeta/i // spanish-data
const BACK = /^Dev LBTR/i
const LIST = t('transactions.list.label')

test('a payment given back and its return name each other and lead to each other', async ({
  page,
}) => {
  await page.goto('/transactions?month=2025-12')
  const list = page.getByRole('region', { name: LIST })
  const sent = list.locator('[data-fingerprint]').filter({ hasText: SENT })
  const back = list.locator('[data-fingerprint]').filter({ hasText: BACK })
  await expect(sent.getByTestId('bank-reversal-badge')).toHaveText(t('transactions.badge.returned'))
  await expect(back.getByTestId('bank-reversal-badge')).toHaveText(t('transactions.badge.returnOf'))

  await sent.click()
  const section = page.getByTestId('bank-reversal')
  await expect(section).toContainText(t('transactions.bankReversal.returnedTitle'))
  await expect(section).toContainText('12 de diciembre') // spanish-ui
  await section.getByRole('link', { name: t('transactions.bankReversal.seeReturn') }).click()

  const backFp = await back.getAttribute('data-fingerprint')
  await expect(page).toHaveURL(new RegExp(`tx=${encodeURIComponent(backFp ?? '')}`))
  await expect(page.getByTestId('bank-reversal')).toContainText(
    t('transactions.bankReversal.returnOfTitle'),
  )
  await page
    .getByTestId('bank-reversal')
    .getByRole('link', { name: t('transactions.bankReversal.seeOriginal') })
    .click()
  const sentFp = await sent.getAttribute('data-fingerprint')
  await expect(page).toHaveURL(new RegExp(`tx=${encodeURIComponent(sentFp ?? '')}`))
})

test('a row that is not half of a pair has no such section', async ({ page }) => {
  await page.goto('/transactions?month=2025-12')
  const list = page.getByRole('region', { name: LIST })
  await list.locator('[data-fingerprint]').filter({ hasText: /^Envio Primo Ficticio/i }).click()
  await expect(page.getByTestId('bank-reversal')).toHaveCount(0)
})
