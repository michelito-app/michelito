// The calm Shared home (made-up data from tests/e2e_server.py: Luis owes RD$ 4,000 for a gift,
// Marta and Rosa are settled). Nothing here writes: "Paid me" only opens the payment sheet.
import { expect, test } from './fixtures'
import { t } from './text'

/** Today in this machine's time zone (the browser's), as the sheet fills it in. */
function localToday(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

test('the headline names both sides and the add button sits in the header, with no floating one', async ({
  page,
}) => {
  await page.goto('/shared')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('shared.headline.owedOnly', { owed: 'RD$ 4,000' }),
  )
  await expect(page.locator('[data-headline] p')).toContainText('Luis')
  await expect(page.locator('[data-header-controls] [data-add-button]')).toHaveCount(1)
  await expect(page.locator('[data-add-expense]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: t('shared.addExpense') })).toHaveCount(1)
})

test('a person row: the pill, the group with its age, and «Paid me» opens today’s payment filled in', async ({
  page,
}) => {
  await page.goto('/shared')
  const row = page
    .getByRole('list', { name: t('shared.people.label') })
    .getByRole('listitem')
    .filter({ hasText: 'Luis' })
  await expect(row).toContainText(t('shared.balance.owesYou', { amount: 'RD$ 4,000' }))
  await expect(row).toContainText(/ · /)
  const paid = row.getByRole('button', { name: t('shared.people.paidMeLabel', { name: 'Luis' }) })
  await expect(paid).toHaveText(t('shared.people.paidMe'))
  const box = (await paid.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)

  await paid.click()
  // It opens the sheet and records nothing: still on the home, the sheet waits for one more tap.
  await expect(page).toHaveURL(/\/shared$/)
  const sheet = page.getByRole('dialog', { name: t('shared.pay.title') })
  await expect(sheet.getByTestId('payment-direction')).toHaveText(t('shared.pay.paidYou', { name: 'Luis' }))
  await expect(sheet.getByLabel(t('shared.pay.amount'))).toHaveValue('4000.00')
  await expect(sheet.getByLabel(t('shared.add.day'))).toHaveValue(localToday())
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('shared.headline.owedOnly', { owed: 'RD$ 4,000' }),
  )

  // The rest of the row still opens the person.
  await row.getByRole('link', { name: /Luis/ }).click()
  await expect(page).toHaveURL(/\/shared\/people\/\d+$/)
})

test('settled people fold at the end, without a payment button', async ({ page }) => {
  await page.goto('/shared')
  const fold = page.getByRole('button', { name: t('shared.people.settled', { count: 2 }) })
  await fold.click()
  const settled = page.getByRole('list', { name: t('shared.people.settledLabel') })
  await expect(settled).toContainText(t('shared.balance.settled'))
  await expect(settled.getByRole('button')).toHaveCount(0)
})

test('Groups: the same row with the members and a balance pill', async ({ page }) => {
  await page.goto('/shared?view=groups')
  const groups = page.getByRole('list', { name: t('shared.groups.label') })
  const marta = groups.getByRole('button', { name: /Ropa de Marta/ }) // spanish-data
  await expect(marta).toContainText('Marta')
  await expect(marta).toContainText(t('shared.balance.settled'))
  await expect(groups.getByRole('button').filter({ hasText: 'Luis' })).toContainText(
    t('shared.balance.owedToYou', { amount: 'RD$ 4,000' }),
  )
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('a person row and the headline say how old the oldest unsettled part is', async ({ page }) => {
  // Luis's gift is from December 20, 2025 and nothing paid it: 62 days on the e2e server's today.
  await page.clock.setFixedTime(new Date('2026-02-20T12:00:00'))
  await page.goto('/shared')
  const age = t('shared.age.months', { count: 2 })
  const luis = await (await page.request.get('/api/shared')).json()
  const person = luis.people.find((p: { name: string }) => p.name === 'Luis')
  expect(person.debt_since).toBe('2025-12-20')
  const row = page
    .getByRole('list', { name: t('shared.people.label') })
    .getByRole('listitem')
    .filter({ hasText: 'Luis' })
  await expect(row).toContainText(`${person.debt_group} · ${age}`)
  await expect(page.locator('[data-headline] p')).toHaveText(t('shared.headline.oldestOwed', { name: 'Luis', age }))
})

test('«To confirm» asks whether a deposit is Luis’s payment; «Yes» records it through the payment route', async ({
  page,
}) => {
  // The deposit is made up in the browser and the write is answered there: nothing is stored.
  const seen: { luis?: { id: number; debt_group_id: number; debt_group: string }; recorded?: unknown } = {}
  await page.route('**/api/shared', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    const luis = body.people.find((p: { name: string }) => p.name === 'Luis')
    seen.luis = luis
    const deposit = {
      fingerprint: 'made-up-deposit',
      day: '2026-02-12',
      merchant: 'DEPOSITO FICTICIO',
      account_label: 'Cuenta ficticia ···0000', // spanish-data
      amount_cents: -400_000,
      currency: 'DOP',
      description: 'DEPOSITO FICTICIO',
      contact_id: luis.id,
      contact_name: 'Luis',
      group_id: luis.debt_group_id,
      group_name: luis.debt_group,
      payment_id: null,
    }
    await route.fulfill({ response, json: { ...body, payments: [deposit] } })
  })
  await page.route(/\/api\/shared\/groups\/\d+\/payments$/, async (route) => {
    seen.recorded = route.request().postDataJSON()
    const group = await route.fetch({ method: 'GET', url: route.request().url().replace(/\/payments$/, '') })
    await route.fulfill({ status: 201, json: await group.json() })
  })
  await page.goto('/shared')
  const confirm = page.getByRole('region', { name: t('shared.confirm.title') })
  const row = confirm.getByTestId('payment-suggestion')
  await expect(row).toContainText(t('shared.confirm.payment', { name: 'Luis' }))
  await expect(row).toContainText('RD$ 4,000')
  await expect(row).toContainText('···0000')
  const yes = row.getByRole('button', { name: t('shared.confirm.paymentYesLabel', { amount: 'RD$ 4,000', name: 'Luis' }) })
  await expect(yes).toHaveText(t('shared.confirm.paymentYes', { name: 'Luis' }))
  expect((await yes.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await yes.click()
  await expect.poll(() => seen.recorded).toBeTruthy()
  expect(seen.recorded).toMatchObject({
    from_contact: seen.luis?.id,
    amount_cents: 400_000,
    currency: 'DOP',
    day: '2026-02-12',
    fingerprint: 'made-up-deposit',
  })
  expect(page.url()).toMatch(/\/shared$/)
  // The writes refetch the home: let what is still in flight go.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('«No» on a deposit marks it as not a payment in To review', async ({ page }) => {
  await page.route('**/api/shared', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    const luis = body.people.find((p: { name: string }) => p.name === 'Luis')
    const deposit = {
      fingerprint: 'made-up-deposit',
      day: '2026-02-12',
      merchant: 'DEPOSITO FICTICIO',
      account_label: 'Cuenta ficticia ···0000', // spanish-data
      amount_cents: -400_000,
      currency: 'DOP',
      contact_id: luis.id,
      contact_name: 'Luis',
      group_id: luis.debt_group_id,
      group_name: luis.debt_group,
      payment_id: null,
    }
    await route.fulfill({ response, json: { ...body, payments: [deposit] } })
  })
  const seen: { marked?: { url: string; body: unknown } } = {}
  await page.route('**/api/review/possible_payment/*', async (route) => {
    seen.marked = { url: route.request().url(), body: route.request().postDataJSON() }
    await route.fulfill({ json: { kind: 'possible_payment', fingerprint: 'made-up-deposit', reviewed: true } })
  })
  await page.goto('/shared')
  const row = page.getByTestId('payment-suggestion')
  await row.getByRole('button', { name: t('shared.confirm.paymentNoLabel', { amount: 'RD$ 4,000', name: 'Luis' }) }).click()
  await expect.poll(() => seen.marked).toEqual({
    url: expect.stringMatching(/\/api\/review\/possible_payment\/made-up-deposit$/),
    body: { reviewed: true },
  })
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
