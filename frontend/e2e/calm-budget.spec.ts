import { expect, test, type Page } from './fixtures'
import { swipe } from './swipe'
import { t } from './text'

// The calm Budget screen. The main server (tests/e2e_server.py, made-up data) has no budget
// activated, so the active layout is driven with a made-up `/api/budget` and `/api/reserves`
// answered in the browser (nothing is written to the server). "Today" is February 20, 2026.
const TODAY = '2026-02-20'
const NBSP = ' '

function line(id: number, category: string, cap: number | null, spent: number, extra = {}) {
  return {
    category_id: id,
    category,
    cap_cents: cap,
    manual: false,
    spent_cents: spent,
    one_offs_cents: 0,
    covered_cents: 0,
    without_rate: 0,
    over_cents: cap !== null && spent > cap ? spent - cap : 0,
    passed: false,
    refunds_cents: 0,
    habitual_cents: null,
    warning: null,
    active: true,
    per_day_cents: null,
    charges_to_go: 0,
    ...extra,
  }
}

const LINES = [
  line(1, 'Groceries', 900_000, 510_000, { per_day_cents: 49_000 }),
  line(2, 'Dining', 600_000, 820_000, { passed: true }),
  line(3, 'Transport', 350_000, 265_000),
  line(4, 'Streaming', 150_000, 75_000, { charges_to_go: 1 }),
  line(5, 'Pets', 200_000, 20_000),
  line(6, 'Books', null, 120_000),
  line(7, 'Garden', null, 0, { active: false }),
]

function budget(spent: number) {
  return {
    active: true,
    month: '2026-02',
    lines: LINES,
    cap_cents: 2_800_000,
    spent_cents: spent,
    over_count: 1,
    over_cents: 220_000,
    reference_months: [],
    filtered: false,
    missing: [],
  }
}

const RESERVES = {
  items: [
    {
      id: 1,
      name: 'Car insurance',
      amount_cents: 2_400_000,
      category_id: 5,
      category: 'Pets',
      due_month: '2025-05',
      every_months: 12,
      multiple: false,
      next_due: '2026-05',
      monthly_cents: 200_000,
      year_spent_cents: 0,
      year_estimated_cents: 2_400_000,
      year_without_rate: 0,
      paid: false,
      members: [],
    },
  ],
  suggestions: [],
  monthly_cents: 200_000,
}

async function fakeBudget(page: Page, spent = 1_670_000) {
  await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`))
  await page.route(/\/api\/budget\?/, (route) => route.fulfill({ json: budget(spent) }))
  await page.route(/\/api\/reserves(\?|$)/, (route) => route.fulfill({ json: RESERVES }))
}

const money = (amount: string) => `RD$${NBSP}${amount}`
const categories = (page: Page) => page.getByRole('region', { name: t('budget.categories.title') })

test('without a budget: the sentence says so and the card offers to activate it', async ({ page }) => {
  await page.goto('/budget?month=2026-02')
  await expect(page.getByRole('heading', { level: 1, name: t('budget.head.inactive') })).toBeVisible()
  await expect(categories(page).getByRole('button', { name: t('budget.activate.button') })).toBeVisible()
  // The month lives in the header's chip, not in a month header.
  await expect(page.getByRole('button', { name: t('months.chipLabel', { month: 'Febrero 2026' }) })).toBeVisible()
})

test('within budget: the sentence, the whole bar and what is left for the days to come', async ({ page }) => {
  await fakeBudget(page)
  await page.goto('/budget?month=2026-02')
  await expect(page.getByRole('heading', { level: 1, name: t('budget.head.within') })).toBeVisible()
  const lead = page.locator('[data-headline]')
  await expect(lead).toContainText(
    t('budget.sub.within', { left: money('11,300'), cap: money('28,000'), count: 8 }),
  )
  await expect(lead).toContainText(t('budget.sub.overCount', { count: 1 }))
  await expect(lead).toContainText(t('budget.bar.day', { day: 20, days: 28 }))
  await expect(
    page.getByRole('img', { name: t('budget.bar.label', { spent: money('16,700'), cap: money('28,000') }) }),
  ).toBeVisible()
})

test('categories: at most four, the passed one first with its pill, then "see all"', async ({ page }) => {
  await fakeBudget(page)
  await page.goto('/budget?month=2026-02')
  const rows = categories(page).getByTestId('budget-line')
  await expect(rows).toHaveCount(4)
  await expect(rows.first()).toHaveAccessibleName('Dining')
  await expect(rows.first()).toContainText(t('budget.pill.over', { amount: money('2,200') }))
  await expect(rows.nth(1)).toHaveAccessibleName('Transport')
  await expect(rows.nth(1)).toContainText(t('budget.pill.left', { amount: money('850') }))
  // At the right of "RD$ 5,100 of RD$ 9,000": what is left a day, or the charges still to come.
  const groceries = rows.filter({ has: page.getByRole('link', { name: 'Groceries' }) })
  await expect(groceries.getByTestId('budget-line-ahead')).toHaveText(
    t('budget.line.perDay', { amount: money('490') }),
  )
  const streaming = rows.filter({ has: page.getByRole('link', { name: 'Streaming' }) })
  await expect(streaming.getByTestId('budget-line-ahead')).toHaveText(t('budget.line.chargesToGo', { count: 1 }))
  // Over its cap (and so without a per-day amount from the server): nothing there.
  await expect(rows.first().getByTestId('budget-line-ahead')).toHaveCount(0)
  await categories(page).getByRole('button', { name: t('budget.categories.all', { count: 6 }) }).click()
  await expect(rows).toHaveCount(6)
  // "Edit caps" shows every category, the idle ones too, each with its editor.
  await categories(page).getByRole('button', { name: t('budget.categories.edit') }).click()
  await expect(rows).toHaveCount(7)
  await expect(
    categories(page).getByRole('button', { name: t('budget.line.editLabel', { category: 'Garden' }) }),
  ).toBeVisible()
})

test('over budget: the sentence says by how much', async ({ page }) => {
  await fakeBudget(page, 3_020_000)
  await page.goto('/budget?month=2026-02')
  await expect(
    page.getByRole('heading', { level: 1, name: t('budget.head.over', { amount: money('2,200') }) }),
  ).toBeVisible()
})

test('reserves: a ring with the plan so far and the due month; a tap opens the rest', async ({ page }) => {
  await fakeBudget(page)
  await page.goto('/budget?month=2026-02')
  const reserves = page.getByRole('region', { name: t('budget.reserves.title') })
  const row = reserves.getByRole('listitem', { name: 'Car insurance' })
  await expect(row.getByRole('img', { name: t('budget.reserve.ring', { share: 75 }) })).toBeVisible()
  await expect(row).toContainText(
    t('budget.reserve.progress', {
      saved: money('18,000'),
      amount: money('24,000'),
      due: t('budget.reserve.dueIn', { month: 'mayo' }), // spanish-ui: month name built with Intl
    }),
  )
  await row.getByRole('button', { name: t('budget.reserve.details', { name: 'Car insurance' }) }).click()
  await expect(row.getByRole('button', { name: t('budget.form.editLabel', { name: 'Car insurance' }) })).toBeVisible()
  await reserves.getByRole('button', { name: t('budget.reserves.new') }).click()
  await expect(page.getByRole('form', { name: t('budget.form.newLabel') })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })


  test('a sideways swipe moves to the neighbour month and the chip shows it', async ({ page }) => {
    await page.goto('/budget?month=2026-02')
    const lead = page.locator('[data-headline]')
    await expect(lead).toBeVisible()
    await swipe(lead, 100, 300)
    await expect(page).toHaveURL(/month=2026-01/)
    await expect(page.getByRole('button', { name: t('months.chipLabel', { month: 'Enero 2026' }) })).toBeVisible()
  })

  test('no sideways scroll and 44 px targets, light and dark', async ({ page }) => {
    await fakeBudget(page)
    await page.goto('/budget?month=2026-02')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBeLessThanOrEqual(0)
    }
    const buttons = page.getByRole('main').getByRole('button')
    const count = await buttons.count()
    for (let i = 0; i < count; i++) {
      const box = await buttons.nth(i).boundingBox()
      if (box) expect(box.height, await buttons.nth(i).innerText()).toBeGreaterThanOrEqual(44)
    }
  })
})
