import { expect, test, type Page } from './fixtures'
import { LOCALE } from '../src/i18n'
import { escapeRegExp, literal, t } from './text'

/** "2026-01" → the month name as the app writes it in phrases (Intl, lowercase). */
function monthName(month: string): string {
  return new Intl.DateTimeFormat(LOCALE, { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  )
}

/** "2026-01" → the month title the app shows (capitalized name and year). */
function monthTitle(month: string): string {
  const name = monthName(month)
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`
}

// Made-up data from tests/e2e_server.py: there are December 2025, January and February 2026.
// January and February are in progress, so the default month is December 2025.
const title = (page: Page) => page.getByRole('heading', { level: 1 }).getByRole('button')
const grid = (page: Page) => page.getByRole('dialog', { name: t('months.pick') })
const nav = (page: Page) => page.getByRole('navigation', { name: t('shell.nav.label') })
// The Summary leads with a sentence, not the month: its month is the chip in the header.
const chip = (page: Page) =>
  page.getByRole('button', { name: new RegExp(`${escapeRegExp(t('months.chipLabel', { month: '' }))}$`) })
const picker = (page: Page, route: string) => (route === '/' ? chip(page) : title(page))

/** The screen at `route` shows `month`: the Summary's chip names it, the others' title does. */
async function showsMonth(page: Page, route: string, month: string) {
  if (route !== '/') {
    await expect(page.getByRole('heading', { level: 1, name: monthTitle(month) })).toBeVisible()
    return
  }
  const name = monthName(month)
  await expect(chip(page)).toHaveAccessibleName(new RegExp(`^${name.charAt(0).toUpperCase()}${name.slice(1)}`))
}

/** The calm Transactions headline for a month: the "in progress" sentence for the month of today (the
 * test server's today is 2026-02-20), else the month's name (with the year outside 2026). */
function txHeadline(month: string): string {
  const name = monthTitle(month).replace(' 2026', '')
  return month === '2026-02' ? t('transactions.headline.inProgress', { month: name }) : name
}
const monthChip = (page: Page, month: string) =>
  page.getByRole('button', { name: t('months.chipLabel', { month: monthTitle(month).replace(' 2026', '') }) })

test('transactions: the month chip changes the month and keeps the search and the filters', async ({
  page,
}) => {
  await page.goto('/transactions?month=2026-01&q=DEPOSITO&kind=income&group=category')
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-01') })).toBeVisible()
  // There is no month field in the filters any more (the old label, which has no key now).
  await expect(page.getByRole('search').getByLabel('Mes')).toHaveCount(0) // spanish-ui

  await monthChip(page, '2026-01').click()
  await grid(page).getByRole('button', { name: t('months.previousYear') }).click()
  await grid(page).getByRole('button', { name: literal(monthTitle('2025-12'), { start: true }) }).click()

  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2025-12') })).toBeVisible()
  const url = new URL(page.url())
  expect(url.searchParams.get('month')).toBe('2025-12')
  expect(url.searchParams.get('q')).toBe('DEPOSITO')
  expect(url.searchParams.get('kind')).toBe('income')
  expect(url.searchParams.get('group')).toBe('category')
  await expect(page.getByRole('searchbox')).toHaveValue('DEPOSITO')
  await expect(page.getByRole('search').getByLabel(t('transactions.filters.kind'))).toHaveValue('income')
})

test('transactions: the header arrows step between months, keep the filters and stop at the ends', async ({
  page,
}) => {
  await page.goto('/transactions?month=2026-01&q=DEPOSITO&kind=income')
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-01') })).toBeVisible()
  const header = page.locator('[data-app-header]')
  const older = header.getByRole('button', { name: t('months.steps.older') })
  const newer = header.getByRole('button', { name: t('months.steps.newer') })

  await older.click()
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2025-12') })).toBeVisible()
  await expect(monthChip(page, '2025-12')).toBeVisible()
  const url = new URL(page.url())
  expect(url.searchParams.get('month')).toBe('2025-12')
  expect(url.searchParams.get('q')).toBe('DEPOSITO')
  expect(url.searchParams.get('kind')).toBe('income')
  await expect(older).toBeDisabled() // December 2025 is the oldest month with data

  await newer.click()
  await expect(monthChip(page, '2026-01')).toBeVisible()
  await newer.click()
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-02') })).toBeVisible()
  await expect(newer).toBeDisabled()
  expect(new URL(page.url()).searchParams.get('q')).toBe('DEPOSITO')
})

test('transactions: the grid opens under the header month from its right edge, inside the window', async ({
  page,
}) => {
  await page.goto('/transactions?month=2026-01')
  await monthChip(page, '2026-01').click()
  // Measured once its zoom-in has finished.
  await grid(page).evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
  const box = (await grid(page).boundingBox())!
  const anchor = (await page.locator('[data-app-header] [data-month-chip]').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(Math.abs(box.x + box.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(1)
})

test('transactions: «Back to …» returns to the default (current) month and keeps the search', async ({
  page,
}) => {
  await page.goto('/transactions?month=2025-12&q=FICTICIO')
  await page.getByRole('button', { name: t('months.backTo', { month: monthTitle('2026-02') }) }).click()

  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-02') })).toBeVisible()
  await expect(page).not.toHaveURL(/month=/)
  await expect(page).toHaveURL(/q=FICTICIO/)
  await expect(page.getByRole('button', { name: literal(t('months.backTo', { month: '' }).trim()) })).toHaveCount(0)
})

// Transactions' month chip opens the same grid: e2e/calm-transactions-mobile.spec.ts.
for (const route of ['/']) {
  test(`grid (${route}): jumps to a month of another year`, async ({ page }) => {
    await page.goto(`${route}?month=2026-02${route === '/' ? '' : '&q=FICTICIO'}`)
    await expect(picker(page, route)).toHaveAttribute('aria-expanded', 'false')
    await picker(page, route).click()

    await expect(picker(page, route)).toHaveAttribute('aria-expanded', 'true')
    await expect(grid(page)).toContainText('2026')
    // Months without data cannot be picked.
    await expect(grid(page).getByRole('button', { name: literal(monthTitle('2026-03'), { start: true }) })).toBeDisabled()
    await expect(grid(page).getByRole('button', { name: literal(monthTitle('2026-02'), { start: true }) })).toHaveAttribute(
      'aria-current',
      'date',
    )
    // Only years with data exist: there is none after 2026.
    await expect(grid(page).getByRole('button', { name: t('months.nextYear') })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await grid(page).getByRole('button', { name: t('months.previousYear') }).click()
    await expect(grid(page)).toContainText('2025')
    await grid(page).getByRole('button', { name: literal(monthTitle('2025-12'), { start: true }) }).click()

    await expect(grid(page)).toHaveCount(0)
    await showsMonth(page, route, '2025-12')
    await expect(picker(page, route)).toBeFocused()
    await expect(page).toHaveURL(/month=2025-12/)
    if (route !== '/') await expect(page).toHaveURL(/q=FICTICIO/)
  })
}

test('grid: works with the keyboard', async ({ page }) => {
  await page.goto('/?month=2026-02')
  await chip(page).focus()
  await page.keyboard.press('Enter')

  // On opening, focus is on the chosen month.
  const february = grid(page).getByRole('button', { name: literal(monthTitle('2026-02'), { start: true }) })
  await expect(february).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(grid(page).getByRole('button', { name: literal(monthTitle('2026-01'), { start: true }) })).toBeFocused()
  // There are no months with data right of February: focus stays.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(february).toBeFocused()

  // Escape closes it and returns focus to the title.
  await page.keyboard.press('Escape')
  await expect(grid(page)).toHaveCount(0)
  await expect(chip(page)).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await showsMonth(page, '/', '2026-01')
  await expect(page).toHaveURL(/month=2026-01/)
})

test('grid: a click outside closes it', async ({ page }) => {
  await page.goto('/?month=2026-02')
  await chip(page).click()
  await expect(grid(page)).toBeVisible()
  // An empty corner of the page, far from the panel.
  await page.getByRole('main').click({ position: { x: 4, y: 4 } })
  await expect(grid(page)).toHaveCount(0)
  await expect(page).toHaveURL(/month=2026-02/)
})

test('the menu carries the month between Summary and Transactions', async ({ page }) => {
  // Every month screen opens the month in progress: on it the links carry no month, and
  // Transactions opens on the same month as the Summary.
  await page.goto('/')
  await showsMonth(page, '/', '2026-02')
  await expect(nav(page).getByRole('link', { name: t('shell.nav.transactions') })).toHaveAttribute(
    'href',
    '/transactions',
  )
  await nav(page).getByRole('link', { name: t('shell.nav.transactions') }).click()
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-02') })).toBeVisible()

  await page.goto('/?month=2026-01')
  await showsMonth(page, '/', '2026-01')
  await nav(page).getByRole('link', { name: t('shell.nav.transactions') }).click()
  await expect(page).toHaveURL(/\/transactions\?month=2026-01$/)
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2026-01') })).toBeVisible()

  // From Transactions only the month travels: neither the search nor the filters.
  await monthChip(page, '2026-01').click()
  await grid(page).getByRole('button', { name: t('months.previousYear') }).click()
  await grid(page).getByRole('button', { name: literal(monthTitle('2025-12'), { start: true }) }).click()
  await expect(page.getByRole('heading', { level: 1, name: txHeadline('2025-12') })).toBeVisible()
  await page.getByRole('searchbox').fill('FICTICIO')
  await expect(page).toHaveURL(/q=FICTICIO/)
  await expect(nav(page).getByRole('link', { name: t('shell.nav.summary') })).toHaveAttribute(
    'href',
    '/?month=2025-12',
  )
  // The other screens carry no month.
  await expect(nav(page).getByRole('link', { name: t('shell.nav.pending') })).toHaveAttribute(
    'href',
    '/pending',
  )
  await nav(page).getByRole('link', { name: t('shell.nav.summary') }).click()
  await showsMonth(page, '/', '2025-12')
  await expect(page).toHaveURL(/\/\?month=2025-12$/)

  // Back on the current month, the link carries no month again.
  await chip(page).click()
  await grid(page).getByRole('button', { name: t('months.nextYear') }).click()
  await grid(page).getByRole('button', { name: literal(monthTitle('2026-02'), { start: true }) }).click()
  await expect(nav(page).getByRole('link', { name: t('shell.nav.transactions') })).toHaveAttribute(
    'href',
    '/transactions',
  )
})

test('Budget and Reports receive the month too and pass it on', async ({ page }) => {
  await page.goto('/?month=2026-01')
  await nav(page).getByRole('link', { name: t('shell.nav.reports') }).click()
  await expect(page).toHaveURL(/\/reports\?month=2026-01$/)
  // Reports shows the month in its chip (the h1 is the comparison's sentence).
  await expect(page.getByRole('button', { name: t('months.chipLabel', { month: monthTitle('2026-01') }) })).toBeVisible()
  await nav(page).getByRole('link', { name: t('shell.nav.budget') }).click()
  await expect(page).toHaveURL(/\/budget\?month=2026-01$/)
  // Budget shows its month in the header's chip (its h1 is the sentence).
  await expect(
    page.getByRole('button', { name: t('months.chipLabel', { month: monthTitle('2026-01') }) }),
  ).toBeVisible()
  await expect(nav(page).getByRole('link', { name: t('shell.nav.summary') })).toHaveAttribute('href', '/?month=2026-01')
})

for (const route of ['/reports', '/budget']) {
  test(`${route}: arrows beside the month show that it moves and step between months`, async ({ page }) => {
    await page.goto(`${route}?month=2026-01`)
    const monthButton = (month: string) =>
      page.getByRole('button', { name: t('months.chipLabel', { month: monthTitle(month) }) })
    const older = page.getByRole('button', { name: t('months.steps.older') })
    const newer = page.getByRole('button', { name: t('months.steps.newer') })
    await expect(monthButton('2026-01')).toBeVisible()
    for (const button of [older, newer]) {
      expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(44)
    }

    await older.click()
    await expect(page).toHaveURL(new RegExp(`${route}\\?month=2025-12$`))
    await expect(monthButton('2025-12')).toBeVisible()
    await expect(older).toBeDisabled() // December 2025 is the oldest month with data
    await newer.click()
    await expect(monthButton('2026-01')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}

test('at 390 px: no sideways scroll and the grid as a bottom sheet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const route of ['/?month=2026-02']) {
    const screen = route.split('?')[0]
    await page.goto(route)
    await showsMonth(page, screen, '2026-02')
    await picker(page, screen).click()
    await expect(grid(page)).toBeVisible()
    // Stuck to the bottom and edge to edge (once it has slid in).
    await expect
      .poll(async () => {
        const box = (await grid(page).boundingBox())!
        return [box.x, box.width, box.y + box.height].map(Math.round)
      }, { message: route })
      .toEqual([0, 390, 844])
    // Touch targets of at least 44 px.
    for (const height of await grid(page)
      .getByRole('button')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))
      expect(height, route).toBeGreaterThanOrEqual(44)
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(width, route).toBeLessThanOrEqual(390)

    await grid(page).getByRole('button', { name: literal(monthTitle('2026-01'), { start: true }) }).click()
    await showsMonth(page, screen, '2026-01')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    )
  }
})

test('at 390 px: the sheet is modal; tapping the backdrop closes it and focus returns to the chip', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?month=2026-02')
  await chip(page).click()
  await expect(grid(page)).toHaveAttribute('aria-modal', 'true')

  // Tab cycles inside the sheet (previous year and the chosen month; next year has nowhere to
  // go but stays focusable).
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    expect(await grid(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
  }

  // The dimmed backdrop, above the sheet.
  await page.mouse.click(195, 100)
  await expect(grid(page)).toHaveCount(0)
  await expect(chip(page)).toBeFocused()
  await expect(page).toHaveURL(/month=2026-02/)
})
