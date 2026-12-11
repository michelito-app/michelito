// Feature discovery against a made-up newcomer whose data fires all seven cards
// (tests/discovery_data.py, the discovery projects of playwright.config.ts): the Summary's
// Discover card, where each card leads, and the section intros with their «?».
import { type APIRequestContext, expect, type Page, test } from './fixtures'

const WRITE = { 'X-Michelito': '1' }
const CARDS = ['installments', 'recurring', 'shared', 'one_off', 'investments', 'reserves', 'budget']
const SECTIONS: Record<string, string> = {
  summary: '/',
  transactions: '/transactions',
  accounts: '/accounts',
  budget: '/budget',
  categories: '/categories',
  installments: '/installments',
  investments: '/investments',
  log: '/log',
  pending: '/pending',
  recurring: '/recurring',
  reports: '/reports',
  shared: '/shared',
  tags: '/tags',
}
// The newcomer has no investments and nobody owes anything: those sections show only their empty
// state, which says what fills them.
const EMPTY_SECTIONS = new Set(['investments', 'pending'])
const IDS = [...CARDS, ...Object.keys(SECTIONS).map((section) => `intro:${section}`)]

/** Every card and intro back to new (the tests of this file share one database). */
async function forgetAll(request: APIRequestContext) {
  for (const id of IDS) {
    const response = await request.delete(`/api/discovery/${encodeURIComponent(id)}`, { headers: WRITE })
    expect(response.ok()).toBe(true)
  }
}

/** These cards and intros as already dealt with, so the one under test comes first. */
async function markGone(request: APIRequestContext, ids: readonly string[], state = 'dismissed') {
  for (const id of ids) {
    const response = await request.put(`/api/discovery/${encodeURIComponent(id)}`, {
      headers: WRITE,
      data: { state },
    })
    expect(response.ok()).toBe(true)
  }
}

async function states(request: APIRequestContext): Promise<Record<string, string>> {
  const response = await request.get('/api/discovery')
  return ((await response.json()) as { states: Record<string, string> }).states
}

/** The Discover card for `id`, with every card before it out of the way. */
async function openCard(page: Page, request: APIRequestContext, id: string) {
  await markGone(request, [...CARDS.slice(0, CARDS.indexOf(id)), 'intro:summary'])
  await page.goto('/')
  const card = page.getByTestId('discover-card')
  await expect(card).toHaveAttribute('data-card', id)
  // The Summary settled: nothing still loading above the card moves it under a tap.
  await expect(page.locator('[aria-busy="true"], [data-slot="skeleton"]')).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  return card
}

test.beforeEach(async ({ request }) => {
  await forgetAll(request)
})

test('the Summary shows the first card, records it as seen and «No me interesa» brings the next', async ({
  page,
  request,
}) => {
  const writes: { url: string; header: string | null; body: unknown }[] = []
  page.on('request', (req) => {
    if (req.method() === 'PUT' && req.url().includes('/api/discovery/')) {
      writes.push({ url: req.url(), header: req.headers()['x-michelito'] ?? null, body: req.postDataJSON() })
    }
  })
  await page.goto('/')

  const card = page.getByTestId('discover-card')
  await expect(card).toHaveAttribute('data-card', 'installments')
  await expect(card).toContainText('Descubre · Cuotas') // spanish-ui
  await expect(card).toContainText('3 cargos de tu tarjeta parecen cuotas: RD$ 7,500 en total.') // spanish-ui
  await expect(card.getByRole('link', { name: 'Ver el cargo' })).toBeVisible() // spanish-ui
  await expect.poll(async () => (await states(request)).installments).toBe('seen')

  await card.getByRole('button', { name: 'No me interesa' }).click() // spanish-ui

  await expect(card).toHaveAttribute('data-card', 'recurring')
  await expect(card).toContainText('Tienes 4 pagos que se repiten: RD$ 14,400 al mes.') // spanish-ui
  await expect.poll(async () => (await states(request)).installments).toBe('dismissed')
  expect(writes.length).toBeGreaterThan(0)
  for (const write of writes) expect(write.header).toBe('1')
  expect(writes.map((write) => write.body)).toContainEqual({ state: 'dismissed' })

  // Dismissed for good: back on the Summary, the queue goes on from the next one.
  await page.reload()
  await expect(page.getByTestId('discover-card')).toHaveAttribute('data-card', 'recurring')
})

test('the card waits at the end of the Summary, after what comes next and what is due', async ({ page }) => {
  await page.goto('/')
  const card = page.getByTestId('discover-card')
  await expect(card).toBeVisible()

  const isLast = await card.evaluate((element) => {
    const cards = document.querySelector('[data-testid="summary-cards"]')
    const sections = [...(cards?.querySelectorAll('section') ?? [])].filter((s) => s.parentElement?.closest('section') === null)
    return sections.at(-1) === element
  })
  expect(isLast).toBe(true)
})

test('a section\'s intro shows once and then waits behind its «?»', async ({ page, request, isMobile }) => {
  // Discovery is loaded before the visit starts, as when arriving from another screen.
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/discovery'))
  await page.goto('/tags')
  await loaded
  await visit(page, '/installments')

  const intro = page.locator('[data-testid="section-intro"][data-section="installments"]')
  await expect(intro).toContainText('lo que te falta por pagar de cada compra a plazos') // spanish-ui
  await expect(page.getByTestId('intro-help')).toHaveCount(0)

  await intro.getByRole('button', { name: 'Entendido' }).click() // spanish-ui

  await expect(intro).toHaveCount(0)
  await expect.poll(async () => (await states(request))['intro:installments']).toBe('opened')
  await page.reload()
  await expect(intro).toHaveCount(0)
  const help = page.getByRole('button', { name: 'Qué es Deudas' }) // spanish-ui
  await help.click()

  if (isMobile) {
    const sheet = page.getByRole('dialog', { name: 'Deudas' }) // spanish-ui
    await expect(sheet).toContainText('una nevera en 12 cuotas') // spanish-ui
    await sheet.getByRole('button', { name: 'Cerrar' }).last().click() // spanish-ui
    await expect(sheet).toHaveCount(0)
  } else {
    await expect(help).toHaveAttribute('aria-expanded', 'true')
    await expect(help).toHaveAttribute('aria-controls', (await intro.getAttribute('id')) ?? 'none')
    await expect(intro).toContainText('una nevera en 12 cuotas') // spanish-ui
    await intro.getByRole('button', { name: 'Cerrar' }).click() // spanish-ui
    await expect(intro).toHaveCount(0)
    await expect(help).toBeFocused()
    // Escape closes it in place too, back on the «?».
    await help.click()
    await expect(intro).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(intro).toHaveCount(0)
    await expect(help).toBeFocused()
    await expect(help).not.toHaveAttribute('aria-controls')
  }
  // Reopening it changes nothing: it stays read.
  expect((await states(request))['intro:installments']).toBe('opened')
})

test('the recurring card highlights the charge that fired it', async ({ page, request }) => {
  const card = await openCard(page, request, 'recurring')

  await card.getByRole('link', { name: 'Ver mis fijos' }).click() // spanish-ui

  const row = page.locator('li[data-highlighted]')
  await expect(row).toHaveCount(1)
  await expect(row).toBeInViewport()
  // The address drops it (replaced, not a new step back): a later render does not scroll again,
  // while the row stays tinted.
  await expect(page).toHaveURL(/\/recurring$/)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(row).toHaveCount(1)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
})

for (const [id, go] of [
  ['installments', 'Ver el cargo'], // spanish-ui
  ['shared', 'Ver el gasto'], // spanish-ui
  ['one_off', 'Ver el gasto'], // spanish-ui
  ['investments', 'Ver la transferencia'],
] as const) {
  test(`the ${id} card opens the movement that fired it`, async ({ page, request }) => {
    const target = (await (await request.get('/api/discovery')).json()).cards.find(
      (c: { id: string }) => c.id === id,
    ).target as string
    const movement = (await (await request.get(`/api/transactions/${target}`)).json()) as {
      day: string
      merchant: string
    }
    const card = await openCard(page, request, id)
    const link = card.getByRole('link', { name: go })
    // Once the movement's month is known, the link opens it in that month's list.
    await expect(link).toHaveAttribute('href', `/transactions?month=${movement.day.slice(0, 7)}&tx=${target}`)

    await link.click()

    await expect(page).toHaveURL(new RegExp(`/transactions\\?month=\\d{4}-\\d{2}&tx=${target}$`))
    // The movement's detail is open on it.
    await expect(page.getByRole('heading', { level: 2, name: movement.merchant, exact: true })).toBeVisible()
    await expect.poll(async () => (await states(request))[id]).toBe('opened')
  })
}

test('until the movement\'s month is known, or if asking for it fails, the card opens its own screen', async ({
  page,
  request,
}) => {
  const target = (await (await request.get('/api/discovery')).json()).cards.find(
    (c: { id: string }) => c.id === 'one_off',
  ).target as string
  const merchant = ((await (await request.get(`/api/transactions/${target}`)).json()) as { merchant: string })
    .merchant
  // The Summary's question for the month fails; the movement's own screen asks again.
  let fails = true
  await page.route(`**/api/transactions/${target}`, (route) =>
    fails ? route.fulfill({ status: 500, body: 'down' }) : route.fallback(),
  )
  const card = await openCard(page, request, 'one_off')
  const link = card.getByRole('link', { name: 'Ver el gasto' }) // spanish-ui
  await expect(link).toHaveAttribute('href', `/transactions/${target}`)

  fails = false
  await link.click()

  await expect(page).toHaveURL(new RegExp(`/transactions/${target}$`))
  await expect(page.getByText(merchant, { exact: true }).first()).toBeVisible()
})

test('the reserves card lands on the budget page with Reserves in view; Back and Forward keep their place', async ({
  page,
  request,
}) => {
  const card = await openCard(page, request, 'reserves')
  await expect(card).toContainText('Un pago de RD$ 15,000 llega una vez al año.') // spanish-ui

  await card.getByRole('link', { name: 'Ver reservas' }).click() // spanish-ui

  await expect(page).toHaveURL(/\/budget#reserves$/)
  const reserves = page.locator('#reserves')
  await expect(reserves).toBeInViewport()
  // Its title clears the top of the screen.
  expect((await reserves.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0)

  // Read further up, leave, come back: the page returns to where it was, not to Reserves.
  await page.evaluate(() => window.scrollTo(0, 150))
  await page.waitForTimeout(300)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await page.goForward()
  await expect(page).toHaveURL(/\/budget#reserves$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(500)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - 150)).toBeLessThan(3)
})

test('a «seen» that fails is not sent again when the card shows again in the same session', async ({ page }) => {
  let seenWrites = 0
  await page.route('**/api/discovery/installments', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    seenWrites += 1
    return route.fulfill({ status: 500, body: 'down' })
  })
  await page.goto('/')
  await expect(page.getByTestId('discover-card')).toHaveAttribute('data-card', 'installments')
  await expect.poll(() => seenWrites).toBe(1)

  // Away and back inside the app: the card mounts again, still new to the server.
  await page.getByRole('link', { name: 'Movimientos' }).first().click() // spanish-ui
  await expect(page).toHaveURL(/\/transactions/)
  await page.getByRole('link', { name: 'Resumen' }).first().click() // spanish-ui
  await expect(page.getByTestId('discover-card')).toHaveAttribute('data-card', 'installments')
  await page.waitForTimeout(500)
  expect(seenWrites).toBe(1)
})

test('without signal, an intro shown for the first time says nothing, and is marked once the signal is back', async ({
  page,
  context,
  request,
}) => {
  // Discovery loaded with the signal on (a cold load shows no first-visit panel).
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/discovery'))
  await page.goto('/accounts')
  await loaded

  await context.setOffline(true)
  await visit(page, '/log')
  await expect(page.locator('[data-testid="section-intro"][data-section="log"]')).toBeVisible()
  await page.waitForTimeout(500)
  // Nobody changed anything: no «not saved» note, nothing to retry.
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect((await states(request))['intro:log']).toBeUndefined()

  await context.setOffline(false)
  await expect.poll(async () => (await states(request))['intro:log']).toBe('seen')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the budget card is the last one, and the slot is empty once all seven are gone', async ({ page, request }) => {
  const card = await openCard(page, request, 'budget')
  await expect(card).toContainText('Ya tienes 25 meses de datos.') // spanish-ui

  await card.getByRole('button', { name: 'No me interesa' }).click() // spanish-ui

  await expect(page.getByTestId('discover-card')).toHaveCount(0)
})

/** Moves inside the app, as a link would (discovery already loaded at start stays loaded). */
async function visit(page: Page, path: string) {
  await page.evaluate((to) => {
    // A visit of its own, as the router makes one (its state carries the entry's key).
    window.history.pushState({ usr: null, key: Math.random().toString(36).slice(2), idx: window.history.length }, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
  await expect(page).toHaveURL(new RegExp(`${path.replace('/', '\\/')}$`))
}

test('every section with data shows its intro on the first visit; an empty one only its empty state', async ({
  page,
}) => {
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/discovery'))
  await page.goto('/tags')
  await loaded
  for (const [section, path] of Object.entries(SECTIONS)) {
    await visit(page, path)
    const intro = page.locator(`[data-testid="section-intro"][data-section="${section}"]`)
    if (EMPTY_SECTIONS.has(section)) {
      await expect(page.locator('main')).toBeVisible()
      await expect(intro, section).toHaveCount(0)
    } else {
      await expect(intro, section).toBeVisible()
    }
  }
})

test('an intro never lands on a section already drawn: it waits for the next visit', async ({ page }) => {
  // Discovery answers late, after the log has drawn its title.
  await page.route('**/api/discovery', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    await route.fallback()
  })
  await page.goto('/log')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForResponse((response) => response.url().endsWith('/api/discovery'))
  const intro = page.locator('[data-testid="section-intro"][data-section="log"]')
  await expect(intro).toHaveCount(0)

  // A change of query on the same screen (a filter, the month) is the same visit: still none.
  await page.evaluate(() => {
    window.history.pushState({ usr: null, key: 'same-path', idx: window.history.length }, '', '/log?q=x')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page).toHaveURL(/\/log\?q=x$/)
  await page.waitForTimeout(300)
  await expect(intro).toHaveCount(0)

  // Coming back to it, discovery is there from the start: the intro shows.
  await visit(page, '/tags')
  await visit(page, '/log')
  await expect(intro).toBeVisible()
})
