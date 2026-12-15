// The calm Summary's new behaviour (desktop and both phone projects, like summary-cards): the
// order under the sentence, the desktop layout, the header's add button, «Since…» and when it
// tells the server what was seen, «Already paid» with its undo, and the month swipe. What would
// write on the server is answered by a route, so the shared made-up database stays as it is.
import { expect, test, type Page, type Request } from './fixtures'
import { LOCALE } from '../src/i18n'
import { t } from './text'

const NEWEST = '2026-02'
const MONTH_WORD = new Intl.DateTimeFormat(LOCALE, { month: 'long', timeZone: 'UTC' })

function monthSubject(month: string): string {
  const name = MONTH_WORD.format(new Date(`${month}-01T00:00:00Z`))
  return name.charAt(0).toUpperCase() + name.slice(1)
}

function card(page: Page, id: string) {
  return page.locator(`[data-testid="summary-cards"] [data-card="${id}"]`)
}

async function ready(page: Page) {
  await expect(page.getByTestId('summary-lead')).toHaveAttribute('data-verdict', /./)
}

const SINCE = {
  visited_at: '2026-02-19T13:05:00+00:00',
  count: 3,
  total_cents: 245_000,
  largest: { fingerprint: 'made-up-a', day: '2026-02-19', merchant: 'MADE-UP GRILL', amount_cents: 180_000 },
  fingerprints: ['made-up-a', 'made-up-b', 'made-up-c'],
}

/** `/api/today` with this `since` (other specs may have marked the real ones seen already), and
 * every `POST /api/today/seen` recorded and answered here. */
async function withSince(page: Page, since: object): Promise<Request[]> {
  const posts: Request[] = []
  await page.route('**/api/today?**', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), since } })
  })
  await page.route('**/api/today/seen', async (route) => {
    posts.push(route.request())
    await route.fulfill({ json: { marked: 3 } })
  })
  return posts
}

test('phone and desktop: the order under the sentence is the brief\'s', async ({ page }) => {
  await withSince(page, SINCE)
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  const ids = ['upcoming', 'since', 'review', 'categories', 'latest']
  for (const id of ids) await expect(card(page, id)).toBeVisible()
  const tops = await Promise.all(ids.map(async (id) => (await card(page, id).boundingBox())!))
  const lead = (await page.getByTestId('summary-lead').boundingBox())!
  const wide = page.viewportSize()!.width >= 1024
  if (wide) {
    // The lead sits beside «What is coming» instead of stretching across.
    expect(Math.abs(tops[0].y - lead.y)).toBeLessThan(24)
    expect(tops[0].x).toBeGreaterThan(lead.x + lead.width)
  } else {
    expect(tops[0].y).toBeGreaterThan(lead.y + lead.height)
    for (let n = 1; n < tops.length; n++) expect(tops[n].y).toBeGreaterThan(tops[n - 1].y)
  }
  // No floating «+ Cash» on the page any more.
  await expect(page.locator('[data-quick-cash]')).toHaveCount(0)
})

test('the header\'s add button asks transfer or cash, and opens the cash sheet', async ({ page }) => {
  await page.goto(`/?month=${NEWEST}`)
  // In the header on phones, at the end of the filter row on desktop: one shows at a time.
  const add = page.locator('[data-add-button]:visible')
  await expect(add).toHaveCount(1)
  await expect(add).toHaveAccessibleName(t('vouchers.add.label'))
  const box = (await add.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  await add.click()
  const chooser = page.getByRole('dialog', { name: t('vouchers.add.title') })
  await expect(chooser.getByRole('button', { name: t('vouchers.add.transfer') })).toBeVisible()
  await expect(chooser).toContainText(t('vouchers.add.imageHint'))
  await chooser.getByRole('button', { name: t('vouchers.add.cash') }).click()
  await expect(page.getByRole('dialog', { name: t('cashBox.quick.title') })).toBeVisible()
})

test('«Since…» survives a glance; «See all» marks what it showed', async ({ page }) => {
  const posts = await withSince(page, SINCE)
  await page.goto(`/?month=${NEWEST}`)
  const since = card(page, 'since')
  await expect(since).toContainText(t('home.calm.since.yesterday'))
  await expect(since).toContainText(t('home.calm.since.count', { count: 3, amount: 'RD$ 2,450' }))
  await page.waitForTimeout(500)
  expect(posts).toHaveLength(0)
  await since.getByRole('link', { name: t('home.calm.since.all', { count: 3 }) }).click()
  await expect(page).toHaveURL(`/transactions?month=${NEWEST}&kind=expense`)
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0].postDataJSON()).toEqual({ fingerprints: SINCE.fingerprints })
})

test('leaving the Summary after «Since…» was on screen marks it', async ({ page }) => {
  const posts = await withSince(page, SINCE)
  await page.goto(`/?month=${NEWEST}`)
  await card(page, 'since').scrollIntoViewIfNeeded()
  await expect(card(page, 'since')).toBeInViewport()
  await page.waitForTimeout(300)
  expect(posts).toHaveLength(0)
  await page
    .getByRole('navigation', { name: t('shell.nav.label') })
    .getByRole('link', { name: t('shell.nav.transactions') })
    .click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0].postDataJSON()).toEqual({ fingerprints: SINCE.fingerprints })
})

test('the first visit starts the record at once and shows nothing new', async ({ page }) => {
  const posts = await withSince(page, { ...SINCE, visited_at: null })
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect.poll(() => posts.length).toBeGreaterThanOrEqual(1)
  expect(posts[0].postDataJSON()).toEqual({ fingerprints: null })
  await expect(card(page, 'since')).toHaveCount(0)
})

test('«Already paid» marks the card and the toast undoes it', async ({ page }) => {
  const puts: { url: string; body: { due_date: string; paid: boolean } }[] = []
  await page.route('**/api/today/cards/*/paid', async (route) => {
    const body = route.request().postDataJSON()
    puts.push({ url: route.request().url(), body })
    await route.fulfill({ json: { key: 'made-up', due_date: body.due_date, paid: body.paid } })
  })
  await page.goto(`/?month=${NEWEST}`)
  const row = card(page, 'review').getByTestId('turn-card').first()
  await expect(row).toBeVisible()
  await row.getByRole('button').click()
  const toast = page.getByTestId('undo-toast')
  await expect(toast).toBeVisible()
  await toast.getByRole('button', { name: t('common.toast.undo') }).click()
  await expect.poll(() => puts.map((put) => put.body.paid)).toEqual([true, false])
  expect(puts[0].url).toBe(puts[1].url)
  expect(puts[0].body.due_date).toBe(puts[1].body.due_date)
  await expect(toast).toHaveCount(0)
})

test('the «Already paid» toast closes from its own button, and a failure stays as an alert', async ({ page }) => {
  let fail = false
  await page.route('**/api/today/cards/*/paid', async (route) => {
    const body = route.request().postDataJSON()
    if (fail) return route.fulfill({ status: 500, json: { detail: 'made-up failure' } })
    await route.fulfill({ json: { key: 'made-up', due_date: body.due_date, paid: body.paid } })
  })
  await page.goto(`/?month=${NEWEST}`)
  const row = card(page, 'review').getByTestId('turn-card').first()
  await row.getByRole('button').click()
  const toast = page.getByTestId('undo-toast')
  await expect(toast).toHaveAttribute('role', 'status')
  await toast.getByRole('button', { name: t('common.toast.dismiss') }).click()
  await expect(toast).toHaveCount(0)

  fail = true
  await row.getByRole('button').click()
  await expect(toast).toHaveAttribute('role', 'alert')
  await expect(toast.getByRole('button', { name: t('common.toast.undo') })).toHaveCount(0)
  await toast.getByRole('button', { name: t('common.toast.dismiss') }).click()
  await expect(toast).toHaveCount(0)
})

test('phone: a sideways swipe moves the month chip to the neighbour month', async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile, 'touch gesture')
  test.skip(browserName === 'webkit', "Playwright's WebKit cannot synthesize touches; the iOS simulator walk covers it")
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  const where = page.getByTestId('summary-lead')
  const swipe = async (fromX: number, toX: number) => {
    const box = (await where.boundingBox())!
    const y = box.y + Math.min(box.height / 2, 40)
    await where.evaluate(
      (el, { fromX, toX, y }) => {
        const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y })
        const send = (type: string, x: number, down: boolean) =>
          el.dispatchEvent(
            new TouchEvent(type, { bubbles: true, touches: down ? [touch(x)] : [], changedTouches: [touch(x)] }),
          )
        send('touchstart', fromX, true)
        send('touchmove', (fromX + toX) / 2, true)
        send('touchmove', toX, true)
        send('touchend', toX, false)
      },
      { fromX, toX, y },
    )
  }
  const chip = (month: string) => page.getByRole('button', { name: t('months.chipLabel', { month: monthSubject(month) }) })
  await expect(chip(NEWEST)).toBeVisible()
  await swipe(100, 300)
  await expect(page).toHaveURL('/?month=2026-01')
  await expect(chip('2026-01')).toBeVisible()
  await swipe(300, 100)
  await expect(page).toHaveURL(/\/(\?month=2026-02)?$/)
  await expect(chip(NEWEST)).toBeVisible()
})

test("the month chip takes this year from the server's today, not the browser's", async ({ page }) => {
  // The made-up server's today is 2026-02-20; the browser already lives in 2027.
  await page.clock.setFixedTime(new Date('2027-01-15T12:00:00'))
  await page.goto(`/?month=${NEWEST}`)
  await ready(page)
  await expect(page.getByRole('button', { name: t('months.chipLabel', { month: monthSubject(NEWEST) }) })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
