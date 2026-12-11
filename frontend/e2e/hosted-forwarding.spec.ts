import { expect, test, type Page, type TestInfo } from './fixtures'
import {
  PDF_PASSWORD,
  codeIn,
  deliverEmail,
  emailsTo,
  expireStepUp,
  invite,
  syntheticPdfs,
} from './hostedServer'
import { t } from './text'

/** The part of `/api/forwarding` these tests read. */
interface Forwarding {
  overdue: object[]
  by_hand: object[]
}

// Hosted mode, email forwarding (tests/e2e_hosted_server.py `deliver` plays the Email Worker with
// synthetic emails). Desktop and phone (projects `hosted` and `hosted-mobile`); each test uses its
// own made-up address.
const PDFS = syntheticPdfs()
const GMAIL_CODE = '123456789' // the made-up code of tests/forwarding_helpers.py

async function signInPastTheGate(page: Page, info: TestInfo, name: string): Promise<string> {
  const email = `${info.project.name}-forward-${name}-${Date.now()}@example.com`
  invite(email)
  await page.goto('/')
  await page.getByRole('button', { name: t('auth.landing.enter') }).click()
  await page.getByLabel(t('auth.signIn.email')).fill(email)
  await page.getByRole('button', { name: t('auth.signIn.sendCode') }).click()
  await expect.poll(() => emailsTo(email).length, { timeout: 10_000 }).toBeGreaterThan(0)
  await page.getByLabel(t('auth.signIn.code')).fill(codeIn(emailsTo(email).at(-1)!))
  await page.getByRole('button', { name: t('auth.signIn.verify'), exact: true }).click()
  await page.locator('input[type="file"]').setInputFiles([PDFS['popular-card']])
  await page.getByRole('button', { name: t('onboarding.result.open') }).click()
  await expect(page.getByRole('navigation', { name: t('shell.nav.label') }).first()).toBeAttached()
  return email
}

function automate(page: Page) {
  return page.locator('#automate')
}

async function address(page: Page): Promise<string> {
  const shown = automate(page).locator('[data-forwarding-address]')
  await expect(shown).toContainText('@michelito.app')
  return (await shown.textContent())!.trim()
}

/** Reload Settings until `check` passes (the statements are read in the background). */
async function settingsUntil(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto('/settings')
    await check()
  }).toPass({ timeout: 30_000 })
}

test('see the address, rotate it after a fresh verification and see Gmail’s code', async ({
  page,
}, info) => {
  const email = await signInPastTheGate(page, info, 'address')
  await page.goto('/settings')
  await expect(automate(page).getByRole('heading', { name: t('forwarding.title') })).toBeVisible()
  await automate(page).getByRole('button', { name: t('forwarding.address.create') }).click()
  const first = await address(page)
  expect(first).toMatch(/^[a-z]+\.[a-z2-7]{32}@michelito\.app$/)
  // Rotating needs a fresh verification: an email code, typed in the sheet.
  expireStepUp(email)
  const before = emailsTo(email).length
  await automate(page).getByRole('button', { name: t('forwarding.address.rotate') }).click()
  await page.getByRole('button', { name: t('auth.stepUp.send') }).click()
  await expect.poll(() => emailsTo(email).length, { timeout: 10_000 }).toBeGreaterThan(before)
  await page.getByLabel(t('auth.signIn.code')).fill(codeIn(emailsTo(email).at(-1)!))
  await page.getByRole('button', { name: t('auth.stepUp.confirm') }).click()
  await expect(automate(page).locator('[data-forwarding-address]')).not.toHaveText(first)
  const second = await address(page)
  // Gmail's confirmation arrives at the new address: its code is shown, never used by the app.
  deliverEmail(second, 'confirmation')
  await settingsUntil(page, async () => {
    const panel = page.getByRole('region', { name: t('forwarding.confirmation.title') })
    await expect(panel).toContainText(t('forwarding.confirmation.code', { code: GMAIL_CODE }))
  })
  await expect(page.locator('[data-confirmation-requester]')).toContainText('someone@example.com')
  // The guide: one screen, with the address and the banks' senders.
  await automate(page).getByRole('link', { name: t('forwarding.guide.link') }).click()
  await expect(page.getByRole('heading', { name: t('forwarding.guide.title') })).toBeVisible()
  await expect(page.locator('[data-forwarding-address]')).toHaveText(second)
  await expect(page.getByText('servicios@bhd.com.do')).toBeVisible()
})

test('a waiting statement opens with the typed password; quarantine is approved', async ({
  page,
}, info) => {
  await signInPastTheGate(page, info, 'inbox')
  await page.goto('/settings')
  await automate(page).getByRole('button', { name: t('forwarding.address.create') }).click()
  const to = await address(page)

  deliverEmail(to, 'locked')
  const waiting = page.getByRole('region', { name: t('forwarding.waiting.title') })
  await settingsUntil(page, async () => {
    await expect(waiting.locator('[data-waiting-reason="missing"]')).toHaveCount(1)
  })
  await expect(waiting).toContainText(t('forwarding.waiting.missing'))
  await waiting.getByLabel(t('forwarding.waiting.bank')).selectOption('bhd')
  await waiting.getByLabel(t('forwarding.waiting.password')).fill(PDF_PASSWORD)
  await waiting.getByRole('button', { name: t('forwarding.waiting.submit') }).click()
  await expect(page.getByRole('region', { name: t('forwarding.waiting.title') })).toHaveCount(0)
  // It squares, but it is an account this person does not have yet: it waits for approval,
  // after a second step that says what approving means.
  const held = page.getByRole('region', { name: t('forwarding.held.title') })
  await expect(held.locator('[data-held-item]')).toHaveCount(1)
  await held.getByRole('button', { name: t('forwarding.quarantine.approve') }).click()
  await expect(held.getByRole('alertdialog')).toContainText(t('forwarding.quarantine.otherCard'))
  await held.getByRole('button', { name: t('forwarding.quarantine.confirm') }).click()
  await expect(held).toHaveCount(0)

  deliverEmail(to, 'stranger')
  const quarantine = page.getByRole('region', { name: t('forwarding.quarantine.title') })
  await settingsUntil(page, async () => {
    await expect(quarantine.locator('[data-quarantine-item]')).toHaveCount(1)
  })
  await expect(quarantine).toContainText('unknown-sender.example')
  await expect(quarantine).toContainText(t('forwarding.quarantine.attachments', { count: 1 }))
  await quarantine.getByRole('button', { name: t('forwarding.quarantine.approve') }).click()
  await expect(quarantine.getByRole('alertdialog')).toContainText(
    t('forwarding.quarantine.confirmLead'),
  )
  await quarantine.getByRole('button', { name: t('forwarding.quarantine.confirm') }).click()
  await expect(quarantine).toHaveCount(0)
  // What entered by approval is listed, and can be taken back.
  const approvals = page.getByRole('region', { name: t('forwarding.approvals.title') })
  await expect(approvals.locator('[data-approval-item]')).toHaveCount(2) // the new account's statement and the unverified one
  await expect(approvals).toContainText('unknown-sender.example')

  // The Summary: one line on top, outside the month, that leads to the statements in Settings.
  const status = (await (await page.request.get('/api/forwarding')).json()) as Forwarding
  expect(status.overdue.length).toBeGreaterThan(0) // the synthetic statements are from January
  await page.goto('/')
  const notice = page.locator('[data-statements-notice]')
  await expect(notice).toHaveAttribute('data-statements-notice', 'late')
  await expect(notice).toContainText(
    t('forwarding.notice.late', { count: status.overdue.length + status.by_hand.length }),
  )
  await notice.getByRole('link', { name: t('forwarding.notice.see') }).click()
  await expect(page).toHaveURL('/settings#statements')
  const statements = page.locator('#statements')
  await expect(statements.getByRole('heading', { name: t('forwarding.card.title') })).toBeVisible()
  const late = statements.getByRole('list', { name: t('forwarding.statements.late') })
  await expect(late.getByRole('listitem')).toHaveCount(status.overdue.length)
  // Both forwarded statements arrived: up to date.
  const current = statements.getByRole('list', { name: t('forwarding.statements.current') })
  await expect(current.getByRole('listitem')).toHaveCount(2)
  await expect(current).toContainText('BHD')
  // The statement uploaded by hand: its account never got one by email.
  const byHand = statements.getByRole('list', { name: t('forwarding.statements.byHand') })
  await expect(byHand.getByRole('listitem')).toHaveCount(status.by_hand.length)
  if (status.by_hand.length > 0) {
    await expect(byHand.getByRole('link', { name: t('forwarding.statements.upload') }).first()).toHaveAttribute(
      'href',
      '/import',
    )
  }
})

// Made-up statements, for the notice alone.
const LATE = { bank: 'bhd', kind: 'credit_card', identifier: '1111', expected: '2026-01-28', arrives: '2026-02-03' }
const OTHER_LATE = { ...LATE, identifier: '2222' }
const BY_HAND = { bank: 'popular', kind: 'credit_card', identifier: '3333', closes: '2026-02-14' }

/** The status the server sends, with these late and by-hand statements instead of its own. */
async function withStatements(page: Page, overdue: object[], byHand: object[]) {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.route('**/api/forwarding', async (route) => {
    const response = await route.fetch()
    const body = (await response.json()) as Forwarding
    await route.fulfill({ response, json: { ...body, overdue, by_hand: byHand } })
  })
}

test('the statements notice: «Entendido» hides it until another one is late', async ({ page }, info) => {
  await signInPastTheGate(page, info, 'notice')
  await page.goto('/settings')
  await automate(page).getByRole('button', { name: t('forwarding.address.create') }).click()
  await address(page)

  // Only statements to upload by hand: it says so.
  await withStatements(page, [], [BY_HAND])
  await page.goto('/')
  const notice = page.locator('[data-statements-notice]')
  await expect(notice).toContainText(t('forwarding.notice.byHand', { count: 1 }))

  await withStatements(page, [LATE], [BY_HAND])
  await page.reload()
  await expect(notice).toContainText(t('forwarding.notice.late', { count: 2 }))
  // It sits above the month: changing the month neither asks for it again nor redraws it.
  const months = (await (await page.request.get('/api/months')).json()) as { month: string }[]
  expect(months.length).toBeGreaterThan(1) // the statement spans two months
  let asked = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/forwarding')) asked += 1
  })
  await notice.evaluate((element) => element.setAttribute('data-same-node', ''))
  await page.getByRole('button', { name: t('months.steps.older') }).click()
  await expect(page).toHaveURL(`/?month=${months[1].month}`)
  await expect(page.locator('[data-statements-notice][data-same-node]')).toBeVisible()
  expect(asked).toBe(0)

  // «Entendido» hides it, also after a reload…
  await notice.getByRole('button', { name: new RegExp(`^${t('forwarding.notice.dismiss')}`) }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(notice).toHaveCount(0)
  // …until another statement is late.
  await withStatements(page, [LATE, OTHER_LATE], [BY_HAND])
  await page.reload()
  await expect(notice).toContainText(t('forwarding.notice.late', { count: 3 }))
  // Nothing late and nothing by hand: no notice at all.
  await withStatements(page, [], [])
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(notice).toHaveCount(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
