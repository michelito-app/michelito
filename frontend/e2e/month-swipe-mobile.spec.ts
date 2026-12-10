import { expect, test, type Locator, type Page } from './fixtures'

// A sideways swipe anywhere on a screen with a month header changes the month (src/lib/monthSwipe):
// to the right the previous month, to the left the next one. The demo's newest month is 2026-02.
// Playwright's WebKit cannot synthesize touches: the iOS simulator walk covers it there.

test.beforeEach(({ browserName }) => {
  test.skip(browserName === 'webkit', "Playwright's WebKit cannot synthesize touches")
})

/** A finger from `fromX` to `toX` on `where` (in the middle of it, vertically), moving on the way. */
async function swipe(where: Locator, fromX: number, toX: number): Promise<void> {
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

async function openList(page: Page, url: string): Promise<Locator> {
  await page.goto(url)
  const list = page.locator('main').getByRole('heading').first()
  await expect(list).toBeVisible()
  // Transactions: its rows, so the last group is a day of the list (not the quick chips, which
  // keep the finger to themselves).
  if (url.startsWith('/transactions')) await expect(page.locator('[data-fingerprint]').first()).toBeVisible()
  return page.locator('main [role="group"], main section').last()
}

test('swiping the list of transactions moves between months', async ({ page }) => {
  const body = await openList(page, '/transactions?month=2026-02')
  await swipe(body, 100, 300)
  await expect(page).toHaveURL(/month=2026-01/)
  await swipe(page.locator('main section').last(), 300, 100)
  await expect(page).toHaveURL(/month=2026-02/)
})

test('the budget changes month with the same gesture', async ({ page }) => {
  const body = await openList(page, '/budget?month=2026-02')
  await swipe(body, 100, 300)
  await expect(page).toHaveURL(/month=2026-01/)
})

test('a swipe from the screen edge, a short one and one past the newest month change nothing', async ({ page }) => {
  const body = await openList(page, '/transactions?month=2026-02')
  await swipe(body, 5, 250) // the system's back gesture
  await swipe(body, 150, 190) // too short
  await swipe(body, 300, 100) // no month after the newest
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/month=2026-02/)
})

test('the page follows the finger and settles back when the swipe falls short', async ({ page }) => {
  const body = await openList(page, '/transactions?month=2026-02')
  const content = page.locator('main > div').last()
  const box = (await body.boundingBox())!
  await body.evaluate((el, y) => {
    const touch = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y })
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(100)], changedTouches: [touch(100)] }))
    el.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [touch(150)], changedTouches: [touch(150)] }))
  }, box.y + 20)
  await expect(content).toHaveCSS('transform', /matrix\(1, 0, 0, 1, 25, 0\)/)
  await body.evaluate((el, y) => {
    const touch = new Touch({ identifier: 1, target: el, clientX: 150, clientY: y })
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch] }))
  }, box.y + 20)
  await expect(content).toHaveCSS('transform', 'none')
  await expect(page).toHaveURL(/month=2026-02/)
})

test('a second finger puts the page back and changes nothing', async ({ page }) => {
  const body = await openList(page, '/transactions?month=2026-02')
  const content = page.locator('main > div').last()
  const box = (await body.boundingBox())!
  await body.evaluate((el, y) => {
    const touch = (id: number, x: number) => new Touch({ identifier: id, target: el, clientX: x, clientY: y })
    const send = (type: string, touches: Touch[], changed: Touch[]) =>
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches, changedTouches: changed }))
    send('touchstart', [touch(1, 100)], [touch(1, 100)])
    send('touchmove', [touch(1, 200)], [touch(1, 200)])
    send('touchstart', [touch(1, 200), touch(2, 150)], [touch(2, 150)])
    send('touchend', [touch(2, 150)], [touch(1, 300)])
    send('touchend', [], [touch(2, 150)])
  }, box.y + 20)
  await expect(content).toHaveCSS('transform', 'none')
  await expect(page).toHaveURL(/month=2026-02/)
})

test('swiping inside the open month grid does not change the month behind it', async ({ page }) => {
  await openList(page, '/transactions?month=2026-02')
  await page.locator('[data-month-chip] button').click()
  const grid = page.getByRole('dialog')
  await expect(grid).toBeVisible()
  await swipe(grid, 100, 300)
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/month=2026-02/)
})
