import { expect, test } from './fixtures'
import { t } from './text'

// The calm Recurring screen on the default e2e server (made-up data): STREAMING FICTICIO
// (US$ 11.99, up from US$ 9.99 in February, next charge 2026-03-05) and GIMNASIO FICTICIO
// (RD$ 2,500, next charge 2026-03-08). No month: no month chip and no swipe.
const STREAMING = 'Streaming Ficticio' // spanish-data: the merchant in title case
const GYM = 'Gimnasio Ficticio' // spanish-data: the merchant in title case
// Tile labels of 2026-03-05 and 2026-03-08 (`tileDate`).
const FIRST_TILE = 'JUE 5' // spanish-data
const SECOND_TILE = 'DOM 8' // spanish-data

/** `text` with whitespace as the page renders it (non-breaking spaces in amounts). */
function normal(text: string): string {
  return text.replace(/\s+/g, ' ')
}

test('the headline says what the fixed charges cost, a year and how many went up', async ({
  page,
}) => {
  await page.goto('/recurring')
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toHaveText(normal(t('recurring.headline', { amount: 'RD$ 3,264' })), {
    useInnerText: true,
  })
  const sub = page.locator('[data-headline] p')
  await expect(sub).toContainText(t('recurring.sub.yearly', { count: 2, amount: 'RD$ 39,168' }))
  await expect(sub).toContainText(t('recurring.sub.rose', { count: 1 }))
  await expect(page.locator('[data-month-chip]')).toHaveCount(0)
})

test('"Coming up" shows the nearest charges from the API, the first one due', async ({ page }) => {
  await page.goto('/recurring')
  const card = page.getByRole('region', { name: t('recurring.comingUp'), exact: true })
  const tiles = card.getByRole('listitem')
  await expect(tiles).toHaveCount(2)
  await expect(tiles.nth(0)).toContainText(FIRST_TILE)
  await expect(tiles.nth(0)).toContainText('Streaming')
  await expect(tiles.nth(0)).toContainText('US$ 11.99')
  await expect(tiles.nth(1)).toContainText(SECOND_TILE)
  await expect(tiles.nth(1)).toContainText('RD$ 2,500')
  await expect(tiles.nth(0).locator('.text-watch-ink')).toHaveCount(1)
  await expect(tiles.nth(1).locator('.text-watch-ink')).toHaveCount(0)
})

test('group cards carry their monthly total; a rise is a watch pill that says what happened', async ({
  page,
}) => {
  await page.goto('/recurring')
  const subscriptions = page.getByRole('region', { name: t('recurring.group.subscriptions') })
  await expect(subscriptions).toContainText(t('recurring.groupTotal', { amount: 'RD$ 764' }))
  const streaming = subscriptions.getByRole('listitem').filter({ hasText: STREAMING })
  await expect(streaming).toContainText(
    t('recurring.pill.rose', { before: 'US$ 9.99', after: 'US$ 11.99' }),
  )
  await expect(streaming).toContainText(t('recurring.cadence.monthly'))
  await expect(streaming).toContainText(t('recurring.next.onDay', { day: '5\u00a0mar' })) // spanish-data
  await expect(page.getByRole('listitem').filter({ hasText: GYM })).toContainText('RD$ 2,500')
  // The row menu still opens the marks.
  await page.getByRole('button', { name: t('recurring.row.markNamed', { name: 'GIMNASIO FICTICIO' }) }).click()
  await expect(
    page.getByRole('group', { name: t('recurring.actions.label', { name: 'GIMNASIO FICTICIO' }) }),
  ).toBeVisible()
})

test('at 390 px nothing scrolls sideways and the menus are 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/recurring')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
  const menuName = new RegExp(`^${t('recurring.row.markNamed', { name: '' })}`)
  for (const menu of await page.getByRole('button', { name: menuName }).all()) {
    expect((await menu.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)
  }
})
