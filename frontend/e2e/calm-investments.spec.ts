import { expect, test, type Page } from './fixtures'
import { MADE_UP_INVESTMENTS, routeInvestments } from './investmentsData'
import { t } from './text'

// The calm Investments screen. The default e2e server (tests/e2e_server.py) has one investment,
// the loan to Ana, already closed; its "today" is 2026-02-20. The richer screen (an RD$ one, a US$
// one with a rate and one without, a written-off one) uses a made-up `GET /api/investments`
// (e2e/investmentsData.ts) on top of that server, whose `/api/today` stays real.
const ANA_LOAN = 'Préstamo a Ana' // spanish-data: an investment in the e2e data

/** `text` with whitespace as the page renders it (non-breaking spaces in amounts). */
function normal(text: string): string {
  return text.replace(/\s+/g, ' ')
}

function segment(page: Page, label: string) {
  return page
    .getByRole('group', { name: t('investments.chipsLabel') })
    .getByRole('button', { name: label, exact: true })
}

function card(page: Page, title: string) {
  return page.getByRole('region', { name: title, exact: true })
}

function row(page: Page, title: string) {
  return page.getByRole('main').getByRole('button', { name: new RegExp(`^${title}`) })
}

test('with only a closed one: nothing invested, Active is empty and Closed holds it', async ({ page }) => {
  await page.goto('/investments')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('investments.calm.headlineNone'))
  // Ana's payments are from 2025 and nothing is active: no "last payment" sentence.
  const sub = page.locator('[data-headline] p')
  await expect(sub).toHaveText(t('investments.calm.yearNone'))
  await expect(page.locator('[data-month-chip]')).toHaveCount(0)

  const active = segment(page, t('investments.calm.segment', { label: t('investments.chip.active'), count: 0 }))
  await expect(active).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(t('investments.none.active'))).toBeVisible()

  await segment(page, t('investments.calm.segment', { label: t('investments.chip.closed'), count: 1 })).click()
  await expect(page).toHaveURL(/status=closed/)
  const closed = card(page, t('investments.chip.closed'))
  const ana = row(page, ANA_LOAN)
  await expect(closed.getByRole('list', { name: t('investments.calm.list.closed') })).toContainText(ANA_LOAN)
  await expect(ana).toContainText(normal(t('investments.calm.caption.capitalBack', { amount: 'RD$ 50,000' })))
  await expect(ana.getByTestId('investment-stats')).toContainText(
    `${t('investments.calm.figure.returns')}RD$ 2,000`,
  )
  await expect(ana).not.toContainText(t('investments.status.writtenOff'))
})

test('the header keeps the account chip and «Find an investment» opens the search', async ({ page }) => {
  await page.goto('/investments?status=all')
  const header = page.locator('[data-header-controls]')
  await expect(header.getByRole('button', { name: new RegExp(t('shell.accounts.buttonAll')) })).toBeVisible()

  await page.getByRole('button', { name: t('investments.calm.find') }).click()
  const search = page.getByRole('searchbox', { name: t('investments.searchLabel') })
  await expect(search).toBeFocused()
  await expect(page.getByRole('button', { name: t('investments.calm.find') })).toHaveCount(0)
  await search.fill('zzz')
  await expect(page).toHaveURL(/q=zzz/)
  await expect(row(page, ANA_LOAN)).toHaveCount(0)
  await expect(
    page.getByText(t('investments.noneMatching', { none: t('investments.none.all'), query: 'zzz' })),
  ).toBeVisible()
  await search.fill('ana')
  await expect(row(page, ANA_LOAN)).toBeVisible()

  // Coming back with a search in the URL shows it open (without taking the focus).
  await page.reload()
  await expect(page.getByRole('searchbox', { name: t('investments.searchLabel') })).toHaveValue('ana')
  await expect(page.getByRole('searchbox', { name: t('investments.searchLabel') })).not.toBeFocused()
})

test.describe('with made-up investments', () => {
  const candidates: string[] = []

  test.beforeEach(async ({ page }) => {
    candidates.length = 0
    page.on('request', (request) => {
      if (request.url().includes('/candidates')) candidates.push(request.url())
    })
    await routeInvestments(page, MADE_UP_INVESTMENTS)
  })

  test('the headline: what is invested, the year’s returns and the last payment by the server’s day', async ({
    page,
  }) => {
    await page.goto('/investments')
    // The US$ without a rate are said apart, never converted.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      normal(
        t('investments.calm.headline', {
          amount: t('investments.calm.both', { dop: 'RD$ 650,000', usd: 'US$ 800.00' }),
        }),
      ),
    )
    const sub = page.locator('[data-headline] p')
    await expect(sub).toContainText(normal(t('investments.calm.yearReturns', { amount: 'RD$ 48,600' })))
    // The newest active payment is on 2026-02-11 and the server's today is 2026-02-20 (the
    // browser's today is another day): 9 days.
    await expect(sub).toContainText(t('investments.calm.lastDays', { count: 9 }))
  })

  test('the last payment asks the server’s today with the server’s month, not the browser’s', async ({
    page,
  }) => {
    const asked: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname === '/api/today') asked.push(url.searchParams.get('month') ?? '')
    })
    // The browser's clock in a month the server has no data for.
    await page.clock.setSystemTime(new Date('2031-07-15T23:30:00'))
    await page.goto('/investments')
    await expect(page.locator('[data-headline] p')).toContainText(t('investments.calm.lastDays', { count: 9 }))
    const months = (await (await page.request.get('/api/months')).json()) as { month: string }[]
    expect(asked.length).toBeGreaterThan(0)
    expect(new Set(asked)).toEqual(new Set([months[0]?.month]))
  })

  test('a search: the Active total says it is only of the ones shown', async ({ page }) => {
    await page.goto('/investments?q=certificado')
    const active = card(page, t('investments.chip.active'))
    await expect(active).toContainText(normal(t('investments.calm.toComeBackShown', { amount: 'RD$ 400,000' })))
    await expect(active).not.toContainText('RD$ 650,000')
  })

  test('Active: the total at the title, one block per investment with three figures and a caption', async ({
    page,
  }) => {
    await page.goto('/investments')
    await expect(
      segment(page, t('investments.calm.segment', { label: t('investments.chip.active'), count: 4 })),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      segment(page, t('investments.calm.segment', { label: t('investments.chip.closed'), count: 2 })),
    ).toBeVisible()
    await expect(segment(page, t('investments.chip.all'))).toBeVisible()

    const active = card(page, t('investments.chip.active'))
    await expect(active).toContainText(
      normal(
        t('investments.calm.toComeBack', {
          amount: t('investments.calm.both', { dop: 'RD$ 650,000', usd: 'US$ 800.00' }),
        }),
      ),
    )
    const certificate = row(page, 'Certificado Ficticio') // spanish-data
    await expect(certificate).toContainText('RD$ 400,000')
    await expect(certificate).toContainText(t('investments.calm.withWhom', { name: 'Banco Inventado' })) // spanish-data
    const figures = certificate.getByTestId('investment-stats')
    await expect(figures).toContainText(`${t('investments.calm.figure.contributed')}RD$ 400,000`)
    await expect(figures).toContainText(`${t('investments.calm.figure.returns')}RD$ 28,500`)
    await expect(figures).toContainText(`${t('investments.calm.figure.rate')}9.5 %`)
    await expect(certificate.getByTestId('investment-caption')).toHaveText(
      t('investments.calm.caption.lastPayment', { day: '11 feb', since: 'mar 2025' }), // spanish-ui
    )
    // Written-off and closed ones are not in Active.
    await expect(row(page, 'Cripto Ficticia')).toHaveCount(0) // spanish-data
    // The list never asks for every investment's deposit suggestions.
    expect(candidates).toEqual([])
  })

  test('a US$ one: its figures in US$, ≈ RD$ at the month’s rate, or no RD$ at all without a rate', async ({
    page,
  }) => {
    await page.goto('/investments')
    const fund = row(page, 'Fondo en dólares') // spanish-data
    await expect(fund).toContainText('US$ 1,500.00')
    await expect(fund.getByTestId('investment-stats')).toContainText(
      `${t('investments.calm.figure.returns')}US$ 95.00`,
    )
    await expect(fund.getByTestId('investment-caption')).toHaveText(
      normal(t('investments.calm.caption.atRate', { amount: 'RD$ 90,000', month: 'enero' })), // spanish-ui
    )

    const noRate = row(page, 'Fondo sin tasa') // spanish-data
    await expect(noRate).toContainText('US$ 800.00')
    await expect(noRate.getByTestId('investment-caption')).toHaveText(t('investments.calm.caption.noRate'))
    await expect(noRate).not.toContainText('RD$')
  })

  test('Closed holds the closed and the written-off ones, these with a neutral pill', async ({ page }) => {
    await page.goto('/investments?status=closed')
    const closed = card(page, t('investments.chip.closed'))
    const lost = row(page, 'Cripto Ficticia') // spanish-data
    await expect(closed).toContainText('Cripto Ficticia') // spanish-data
    await expect(lost).toContainText(t('investments.status.writtenOff'))
    // What it still lacks is said to be lost, never shown as capital to come back.
    await expect(lost).toContainText(normal(t('investments.calm.lost', { amount: 'RD$ 25,000' })))
    await expect(lost.getByTestId('investment-stats')).toContainText(`${t('investments.calm.figure.rate')}—`)
    await expect(row(page, 'Préstamo a Marta')).not.toContainText(t('investments.status.writtenOff')) // spanish-data
    await expect(card(page, t('investments.chip.active'))).toHaveCount(0)

    await segment(page, t('investments.chip.all')).click()
    await expect(card(page, t('investments.chip.active'))).toBeVisible()
    await expect(card(page, t('investments.chip.closed'))).toBeVisible()
  })

  test('one marked written off whose status is closed still carries the pill, and no amount', async ({
    page,
  }) => {
    const marked = MADE_UP_INVESTMENTS.investments.map((i) =>
      i.id === 5 ? { ...i, written_off: true } : i,
    )
    await routeInvestments(page, { ...MADE_UP_INVESTMENTS, investments: marked })
    await page.goto('/investments?status=closed')
    const marta = row(page, 'Préstamo a Marta') // spanish-data
    await expect(marta).toContainText(t('investments.status.writtenOff'))
    await expect(marta).not.toContainText(t('investments.calm.lost', { amount: '' }).trim())
  })

  test('a block opens its investment’s detail with «Manage…»', async ({ page }) => {
    await page.goto('/investments')
    const certificate = row(page, 'Certificado Ficticio') // spanish-data
    await certificate.click()
    await expect(page).toHaveURL(/investment=1/)
    await expect(
      page.getByRole('region', {
        name: t('investments.row.contributionsLabel', { title: 'Certificado Ficticio' }), // spanish-data
      }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: t('investments.row.manageLabel', { title: 'Certificado Ficticio' }) }), // spanish-data
    ).toHaveAttribute('href', /made-up-certificado-1$/)
  })

  test('at a phone’s width nothing scrolls sideways and targets are 44 px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/investments?status=all')
    await expect(row(page, 'Certificado Ficticio')).toBeVisible() // spanish-data
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    for (const target of await page.getByRole('main').locator('button:visible, a:visible').all()) {
      const box = (await target.boundingBox())!
      expect(box.height, await target.evaluate((el) => el.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44)
    }
  })
})
