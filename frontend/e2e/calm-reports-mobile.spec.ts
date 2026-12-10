import { expect, test, type Locator, type Page } from './fixtures'
import { swipe } from './swipe'
import { t } from './text'

// The calm Reports on a phone: the account filter in the header, the segmented tabs, the month in
// its chip (Compare, Trends and Breakdown) and the month swipe on those three tabs. Net worth has
// no month. The made-up data's newest month is 2026-02, with statements still missing.

const TABS = ['compare', 'trends', 'breakdown'] as const
const FEBRUARY = 'Febrero 2026' // spanish-data: backend month label
const JANUARY = 'Enero 2026' // spanish-data: backend month label

function chip(page: Page, month: string): Locator {
  return page.getByRole('button', { name: t('months.chipLabel', { month }) })
}


test('the header holds the account filter and the tabs are one 44 px segmented control', async ({ page }) => {
  await page.goto('/reports')
  const header = page.locator('[data-header-controls]')
  await expect(header.getByRole('button', { name: new RegExp(t('shell.accounts.buttonAll')) })).toBeVisible()
  const tabs = page.getByRole('tablist', { name: t('reports.tabs.label') })
  for (const tab of await tabs.getByRole('tab').all()) {
    const box = (await tab.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await expect(chip(page, FEBRUARY)).toBeVisible()
  // One sentence leads the screen.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})

for (const tab of [...TABS, 'worth'] as const) {
  test(`${tab}: the page does not scroll sideways at the phone's width`, async ({ page }) => {
    await page.goto(`/reports?tab=${tab}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width)
  })
}

test('net worth has no month and no account filter', async ({ page }) => {
  await page.goto('/reports?tab=worth')
  await expect(page.getByRole('heading', { level: 1, name: t('reports.worth.title') })).toBeVisible()
  await expect(page.locator('[data-month-chip]')).toHaveCount(0)
  await expect(page.locator('[data-header-controls]').getByRole('button')).toHaveCount(0)
})

test('the breakdown of a month still missing statements shows its figures and says so', async ({ page }) => {
  await page.goto('/reports?tab=breakdown&month=2026-02')
  await expect(page.getByTestId('breakdown-missing')).toBeVisible()
  await expect(page.locator('[data-flow="income"]')).toContainText('RD$')
  await expect(page.getByTestId('breakdown-categories').getByRole('link').first()).toBeVisible()
})

for (const tab of TABS) {
  test(`${tab}: a sideways swipe changes the month shown in the chip`, async ({ page }) => {
    await page.goto(`/reports?tab=${tab}&month=2026-02`)
    await expect(chip(page, FEBRUARY)).toBeVisible()
    const body = page.getByRole('heading', { level: 1 })
    await swipe(body, 100, 300)
    await expect(page).toHaveURL(/month=2026-01/)
    await expect(chip(page, JANUARY)).toBeVisible()
    if (tab !== 'compare') await expect(page).toHaveURL(new RegExp(`tab=${tab}`))
    await swipe(page.getByRole('heading', { level: 1 }), 300, 100)
    await expect(page).toHaveURL(/month=2026-02/)
  })
}
