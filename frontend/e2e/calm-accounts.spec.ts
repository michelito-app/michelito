import { expect, test, type Page } from './fixtures'
import { t } from './text'

// Made-up data from tests/e2e_server.py (the server's today is 2026-02-20): MC Black is due
// today, Mastercard Ficticia on Sunday 22 and VISA Demo on 5 March; VISA Prestige was due on
// 7 February and its February statement is missing. Luis owes RD$ 4,000.
const NBSP = ' '
const VISA_DEMO = /Visa Demo/

function cardRow(page: Page, name: RegExp) {
  return page.getByTestId('account-groups').getByRole('listitem').filter({ hasText: name })
}

test('accounts: the sentence says what you have and owe, and what needs attention', async ({ page }) => {
  await page.goto('/accounts')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    t('accounts.calm.headline', { have: `RD$${NBSP}935,963`, owe: `RD$${NBSP}91,392` }),
  )
  await expect(page.getByText(t('accounts.calm.dueThisWeek', { count: 2 }))).toBeVisible()
  await expect(page.getByText(t('accounts.calm.behind', { count: 1 }))).toBeVisible()
  const worth = page.getByRole('region', { name: t('accounts.netWorth.title') })
  await expect(worth).toContainText('RD$ 844,571')
  await expect(worth).toContainText(t('accounts.netWorth.in.3M'))
})

test('accounts: no month chip, and the chart lives in Reports', async ({ page }) => {
  await page.goto('/accounts')
  await expect(page.getByTestId('net-worth-total')).toBeVisible()
  await expect(page.locator('[data-month-chip]')).toHaveCount(0)
  await expect(page.getByRole('group', { name: t('accounts.netWorth.periods') })).toHaveCount(0)

  await page.getByRole('link', { name: t('accounts.calm.seeWorth') }).click()
  await expect(page).toHaveURL(/\/reports\?.*tab=worth/)
})

test('accounts: due cards carry a pill; a card behind says which statement is missing', async ({
  page,
}) => {
  await page.goto('/accounts')

  await expect(cardRow(page, /Mastercard Ficticia/)).toContainText(
    t('accounts.calm.due.weekday', { weekday: 'domingo', day: 22 }), // spanish-ui
  )
  await expect(cardRow(page, /MC Black/)).toContainText(t('accounts.calm.due.today'))
  const prestige = cardRow(page, /Visa Prestige/)
  await expect(prestige).toContainText(t('accounts.calm.caption.duePast', { day: '7 feb' }))
  await expect(prestige).toContainText(t('accounts.calm.missing', { month: 'febrero' })) // spanish-ui
  await expect(prestige.getByRole('button', { name: /Visa Prestige/ })).toHaveCount(0)
})

test('accounts: "Already paid" takes the pill away and the toast undoes it', async ({ page }) => {
  // The server keeps one database for every spec: the mark is answered here, and /api/today
  // leaves the card out while it is marked, so nothing changes for the other tests.
  let marked = false
  const sent: boolean[] = []
  await page.route('**/api/today/cards/*/paid', async (route) => {
    const body = route.request().postDataJSON() as { due_date: string; paid: boolean }
    marked = body.paid
    sent.push(body.paid)
    await route.fulfill({ json: { key: 'demo:credit_card', due_date: body.due_date, paid: body.paid } })
  })
  await page.route('**/api/today?*', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (marked) json.cards_due = json.cards_due.filter((c: { key: string }) => c.key !== 'demo:credit_card')
    await route.fulfill({ response, json })
  })
  await page.goto('/accounts')
  const row = cardRow(page, VISA_DEMO)
  await expect(row).toContainText(t('accounts.calm.due.day', { day: '5 mar' }))

  await row.getByRole('button', { name: t('accounts.calm.alreadyPaidNamed', { name: 'Visa Demo ···4242' }) }).click()

  const toast = page.getByTestId('undo-toast')
  await expect(toast).toContainText(t('accounts.calm.paidToast', { name: 'Visa Demo ···4242' }))
  // Off the due list: no pill and no button; the caption gives the due date instead.
  await expect(row.getByRole('button')).toHaveCount(0)
  await expect(row).toContainText(
    `${t('accounts.calm.caption.cut', { day: '10 feb' })} · ${t('accounts.calm.caption.due', { day: '5 mar' })}`,
  )

  await toast.getByRole('button', { name: t('common.toast.undo') }).click()
  await expect(toast).toBeHidden()
  await expect(row.getByRole('button', { name: /Visa Demo/ })).toBeVisible()
  await expect(row.getByRole('link', { name: VISA_DEMO })).toContainText(
    `${t('accounts.calm.caption.cut', { day: '10 feb' })}RD$`,
  )
  expect(sent).toEqual([true, false])
})

test('accounts: a group folds from its title, and "Owed to you" links to Shared', async ({ page }) => {
  await page.goto('/accounts')
  const toggle = page.getByRole('button', { name: new RegExp(t('accounts.group.cards')) })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('link', { name: VISA_DEMO })).toBeHidden()
  await toggle.click()
  await expect(page.getByRole('link', { name: VISA_DEMO })).toBeVisible()

  const owed = page.getByRole('region', { name: t('accounts.group.owed') })
  await expect(owed.getByRole('link', { name: /Luis/ })).toContainText('RD$ 4,000')
  await owed.getByRole('link', { name: t('accounts.calm.seeShared') }).click()
  await expect(page).toHaveURL(/\/shared$/)
})

test("accounts: an account's own page does not ask for the cards due", async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/today') asked.push(request.url())
  })
  await page.goto('/accounts?account=manual%3Acash-box')
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([])

  await page.goto('/accounts')
  await expect(page.getByTestId('net-worth-total')).toBeVisible()
  expect(asked.length).toBeGreaterThan(0)
})
