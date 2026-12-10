import { expect, test, type Page } from './fixtures'
import { literal, t } from './text'

// Made-up data from tests/e2e_server.py: three months (December 2025 to February 2026). The gym
// charges every month; the supermarket appears in December and February but not in January.
// These tests only read: they do not change the data the other specs expect.
const GYM = 'GIMNASIO FICTICIO'
const SUPERMARKET = 'SUPERMERCADO FICTICIO'
const LIST = t('transactions.list.label')

// Month names are written by Intl (es-DO), not by the catalog.
const FEBRUARY_2026 = 'Febrero 2026' // spanish-ui
const JANUARY_2026 = 'Enero 2026' // spanish-ui
const DECEMBER_2025 = 'Diciembre 2025' // spanish-ui

function scopeButton(page: Page, label: string) {
  return page
    .getByRole('search')
    .getByRole('group', { name: t('transactions.filters.scope') })
    .getByRole('button', { name: label, exact: true })
}

test.describe('all-time search', () => {
  test('«All» searches every month, with a divider per month and the year on each day', async ({
    page,
  }) => {
    await page.goto('/transactions?month=2026-01')
    const month = scopeButton(page, t('transactions.filters.scopeMonth'))
    const all = scopeButton(page, t('transactions.filters.scopeAll'))
    await expect(month).toHaveAttribute('aria-pressed', 'true')

    // Without text there is nothing to list: the list asks what to search.
    await all.click()
    await expect(page).toHaveURL(/scope=all/)
    await expect(all).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(t('transactions.all.hint'))).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      literal(t('transactions.all.title')),
    )
    // No month chip while the whole history is on.
    await expect(page.locator('[data-month-chip]')).toHaveCount(0)

    await page.getByRole('searchbox').fill(GYM)
    const list = page.getByRole('region', { name: LIST })
    const dividers = list.locator('[data-month-divider]')
    await expect(dividers).toHaveText([FEBRUARY_2026, JANUARY_2026, DECEMBER_2025], {
      ignoreCase: true,
    })
    const rows = list.locator('[data-fingerprint]')
    await expect(rows).toHaveCount(3)
    // The rows show the name in title case (search keeps the stored text).
    for (const row of await rows.all()) await expect(row).toContainText(GYM, { ignoreCase: true })
    // The day headers carry the year.
    await expect(list.locator('[data-day-header]').last()).toContainText('2025')

    // The line on top: results, and from which month to which one it looked.
    const totals = page.locator('header [aria-live="polite"]')
    await expect(totals).toContainText(t('transactions.all.results', { count: 3 }))
    await expect(totals).toContainText(
      t('transactions.all.span', { from: 'diciembre 2025', to: 'febrero 2026' }), // spanish-ui
    )

    // Going back to the month keeps the search.
    await page
      .getByRole('button', { name: t('months.backTo', { month: JANUARY_2026 }) })
      .click()
    await expect(page).not.toHaveURL(/scope=all/)
    await expect(month).toHaveAttribute('aria-pressed', 'true')
    await expect(rows).toHaveCount(1)
    await expect(page.getByRole('searchbox')).toHaveValue(GYM)
  })

  test('a month with no match offers the whole history; «See in its month» opens the row there', async ({
    page,
  }) => {
    await page.goto(`/transactions?month=2026-01&q=${encodeURIComponent(SUPERMARKET)}`)
    await expect(page.getByText(t('transactions.empty'))).toBeVisible()
    await page.getByRole('button', { name: t('transactions.all.searchAll') }).click()

    await expect(page).toHaveURL(/scope=all/)
    const list = page.getByRole('region', { name: LIST })
    await expect(list.locator('[data-month-divider]')).toHaveText(
      [FEBRUARY_2026, DECEMBER_2025],
      { ignoreCase: true },
    )

    // A December row: its detail offers its month.
    const december = list.getByRole('group', { name: DECEMBER_2025 })
    const row = december.locator('[data-fingerprint]').first()
    const fingerprint = await row.getAttribute('data-fingerprint')
    await row.click()
    const detail = page.getByRole('complementary')
    await detail.getByRole('button', { name: t('transactions.detail.showMonth') }).click()

    // December, the same search, the row still chosen; the month chip is back.
    await expect(page).toHaveURL(/month=2025-12/)
    await expect(page).not.toHaveURL(/scope=all/)
    expect(new URL(page.url()).searchParams.get('q')).toBe(SUPERMARKET)
    expect(new URL(page.url()).searchParams.get('tx')).toBe(fingerprint)
    await expect(page.getByRole('button', { name: t('months.chipLabel', { month: DECEMBER_2025 }) })).toBeVisible()
    const chosen = list.locator(`[data-fingerprint="${fingerprint}"]`)
    await expect(chosen).toHaveAttribute('aria-pressed', 'true')
    await expect(list.locator('[data-month-divider]')).toHaveCount(0)
    // Only in the whole history.
    await expect(
      detail.getByRole('button', { name: t('transactions.detail.showMonth') }),
    ).toHaveCount(0)
  })
})
