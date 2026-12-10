import { expect, test, type APIRequestContext, type Locator, type Page } from './fixtures'
import { t } from './text'
import type { InstallmentCharge, InstallmentPlan, Loan } from '../src/lib/api'

// The calm «Cuotas» screen: one sentence with what is owed and paid a month, "Coming up" with
// the next installments, the loans and the purchases in installments, and the finished ones
// folded at the end. Made-up data: a loan made through the API and two plans from the made-up
// card charges (a dinner, a plan of 6 with one paid; the gym, three equal charges that make a
// finished plan of 3). On a phone, WebKit at an iPhone's size and the installments server.
const WRITE = { 'X-Michelito': '1' }
const LOAN = 'Car loan'
const DINNER = 'Dinner set'
const GYM = 'Gym plan'
const DINNER_CHARGE = 'RESTAURANTE INVENTADO SANTO DOMINGO' // spanish-data
const GYM_CHARGE = 'GIMNASIO FICTICIO' // spanish-data
const WHOLE = new Intl.NumberFormat('es-DO', { maximumFractionDigits: 0 })

/** RD$ as the screen writes it, kept on one line: "RD$ 14,200". */
function dop(cents: number): string {
  return `RD$\u00a0${WHOLE.format(cents / 100)}`
}

test.describe.configure({ mode: 'serial' })

async function clear(request: APIRequestContext): Promise<void> {
  for (const plan of (await (await request.get('/api/installments')).json()) as { id: number }[]) {
    expect((await request.delete(`/api/installments/${plan.id}`, { headers: WRITE })).ok()).toBe(true)
  }
  for (const loan of (await (await request.get('/api/loans')).json()) as { id: number }[]) {
    expect((await request.delete(`/api/loans/${loan.id}`, { headers: WRITE })).ok()).toBe(true)
  }
}

test.beforeEach(async ({ request }) => clear(request))

/** The newest card charge with this description that can start a plan. */
async function chargeOf(request: APIRequestContext, description: string): Promise<InstallmentCharge> {
  const charges = (await (await request.get('/api/installments/charges')).json()) as InstallmentCharge[]
  const found = charges.find((charge) => charge.description.includes(description))
  expect(found, description).toBeDefined()
  return found!
}

async function createPlan(
  request: APIRequestContext,
  description: string,
  name: string,
  count: number,
): Promise<InstallmentPlan> {
  const charge = await chargeOf(request, description)
  const response = await request.post('/api/installments', {
    headers: WRITE,
    data: { fingerprint: charge.fingerprint, name, count },
  })
  expect(response.ok()).toBe(true)
  return (await response.json()) as InstallmentPlan
}

async function createLoan(request: APIRequestContext): Promise<Loan> {
  const response = await request.post('/api/loans', {
    headers: WRITE,
    data: {
      name: LOAN,
      number: '0000000099',
      currency: 'DOP',
      principal_cents: 50_000_000,
      rate_bp: 1200,
      term: 60,
      start_date: '2025-11-10',
    },
  })
  expect(response.ok()).toBe(true)
  return (await response.json()) as Loan
}

const MONTH = new Intl.DateTimeFormat('es-DO', { month: 'long', timeZone: 'UTC' })

/** The months of a plan's missing installments as the warning names them ("enero 2026"). */
function missingMonths(plan: InstallmentPlan): string {
  const names = plan.missing.map((number) => {
    const month = plan.installments.find((one) => one.number === number)!.month
    return `${MONTH.format(new Date(`${month}-01T00:00:00Z`))} ${month.slice(0, 4)}`
  })
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names.join('') // spanish-ui
}

function card(page: Page, title: string): Locator {
  return page.getByRole('region', { name: title })
}

async function expectFits(page: Page, box: Locator): Promise<void> {
  const size = await box.boundingBox()
  expect(size).not.toBeNull()
  expect(size!.x + size!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
}

test('with nothing owed the screen says so and still offers a loan and a plan', async ({ page }) => {
  await page.goto('/installments')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('installments.headline.none'))
  await expect(page.getByText(t('installments.sub.none'))).toBeVisible()
  await expect(card(page, t('installments.comingUp'))).toHaveCount(0)
  await expect(page.getByText(t('loans.section.empty.title'))).toBeVisible()
  await expect(page.getByText(t('installments.page.empty.title'))).toBeVisible()

  await page.getByRole('button', { name: t('installments.page.new') }).click()
  const picker = page.getByRole('dialog', { name: t('installments.picker.title') })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: t('common.close') }).click()
  await expect(picker).toHaveCount(0)

  await page.getByRole('button', { name: t('loans.section.new') }).click()
  await expect(page.getByTestId('loan-form')).toBeVisible()
})

test('the headline, the next installments, the loans, the plans and the finished ones', async ({
  page,
  request,
}) => {
  await createLoan(request)
  const dinner = await createPlan(request, DINNER_CHARGE, DINNER, 6)
  const gym = await createPlan(request, GYM_CHARGE, GYM, 3)
  // The gym's two earlier equal charges come along: the plan is paid in full.
  expect(gym.paid).toBe(3)
  const [loan] = (await (await request.get('/api/loans')).json()) as Loan[]
  expect(loan.next_due).not.toBeNull()

  await page.goto('/installments')
  const payment = loan.next_payment_cents ?? loan.installment_cents ?? 0
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('installments.headline', {
      owed: dop(loan.balance_cents + dinner.remaining_cents),
      monthly: dop(payment + dinner.amount_cents),
    }),
  )
  await expect(page.locator('[data-headline] p')).toContainText(
    t('installments.sub.both', {
      loans: t('installments.sub.loans', { count: 1 }),
      plans: t('installments.sub.plans', { count: 1 }),
    }),
  )

  // "Coming up": the loan's next due day and the plan's `next_day`, the server's estimate on the
  // day of the month its charges come; nothing else is guessed. Nearest first.
  // The dinner's charge has come, so the server knows its day.
  expect(dinner.next_day).not.toBeNull()
  const expected = [
    { name: LOAN, day: loan.next_due!, cents: payment },
    { name: DINNER, day: dinner.next_day!, cents: dinner.amount_cents },
  ].sort((a, b) => a.day.localeCompare(b.day))
  const comingUp = card(page, t('installments.comingUp'))
  const tiles = comingUp.getByRole('listitem')
  await expect(tiles).toHaveCount(expected.length)
  for (const [index, one] of expected.entries()) {
    // The tile shows a short name; the whole one is its title.
    await expect(tiles.nth(index).locator(`[title="${one.name}"]`)).toBeVisible()
    await expect(tiles.nth(index)).toContainText(String(Number(one.day.slice(8, 10))))
    await expect(tiles.nth(index)).toContainText(dop(one.cents))
  }

  const loans = card(page, t('installments.loans.title'))
  const loanRow = loans.getByTestId('loan-summary')
  await expect(loanRow).toHaveCount(1)
  await expect(loanRow).toContainText(LOAN)
  await expect(loanRow).toContainText(t('installments.loan.toGo', { count: loan.installments_left }))

  const plans = card(page, t('installments.plans.card'))
  const plan = plans.getByTestId('installment-plan')
  await expect(plan).toHaveCount(1)
  await expect(plan.getByRole('heading', { name: DINNER })).toBeVisible()
  await expect(plan.getByTestId('installment-progress')).toHaveText(
    `${t('installments.plan.paidOf', { paid: dinner.paid, count: 6 })} ${t('installments.plan.paidWord')}`,
  )
  const missing = plan.getByTestId('installment-missing')
  if (dinner.missing.length > 0) {
    await expect(missing).toHaveText(
      t('installments.plan.missing', { count: dinner.missing.length, months: missingMonths(dinner) }),
    )
  } else {
    await expect(missing).toHaveCount(0)
  }

  // The finished plan waits folded at the end.
  await expect(page.getByRole('heading', { name: GYM })).toHaveCount(0)
  await page.getByRole('button', { name: t('installments.finished', { count: 1 }) }).click()
  const finished = page.getByTestId('debts-finished')
  await expect(finished.getByRole('heading', { name: GYM })).toBeVisible()

  for (const box of [comingUp, loans, plans, finished]) await expectFits(page, box)

  // Edit opens the plan's sheet, which now holds "Add to a tag" too.
  await plan.getByRole('button', { name: t('installments.plan.editLabel', { name: DINNER }) }).click()
  const edit = page.getByRole('dialog', { name: t('installments.edit.title') })
  await expect(edit).toBeVisible()
  await expect(edit.getByRole('button', { name: t('tags.target.add') })).toBeVisible()
  await edit.getByRole('button', { name: t('common.close') }).click()
  await expect(edit).toHaveCount(0)

  // The loan opens its detail in Accounts.
  await loanRow.getByRole('link', { name: t('loans.list.openLabel', { name: LOAN }) }).click()
  await expect(page).toHaveURL(new RegExp(`/accounts\\?account=loan-${loan.id}$`))
})
