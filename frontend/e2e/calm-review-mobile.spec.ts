import { expect, test } from './fixtures'
import { swipe } from './swipe'

// Review follows the month like the other screens: a sideways swipe moves to the neighbour
// month and the header's month chip shows it (src/lib/monthSwipe, components/calm/MonthSteps).


test('swiping Review moves to the previous month and the month chip shows it', async ({ page }) => {
  await page.goto('/review?month=2026-02')
  const chip = page.locator('[data-month-chip]')
  await expect(chip).toContainText(/febrero/i) // spanish-data
  const body = page.locator('main [data-review-item]').first()
  await expect(body).toBeVisible()
  await swipe(body, 100, 300)
  await expect(page).toHaveURL(/month=2026-01/)
  await expect(chip).toContainText(/enero/i) // spanish-data
})
