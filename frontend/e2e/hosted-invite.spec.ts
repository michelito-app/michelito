import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { codeIn, emailsTo, invite, markOwner, syntheticPdfs } from './hostedServer'
import { literal, t } from './text'

// Invitation links (tests/e2e_hosted_server.py): the owner (`michelito owner`) creates a link in
// Settings, whoever opens it types an email and gets the invitation code from the outbox. A used
// or revoked link says so. Desktop, phone and WebKit at an iPhone's size; each test uses its own
// made-up addresses.
const NAV = t('shell.nav.label')
const GATE = t('onboarding.gate.title')
const INVITATIONS = t('auth.invitations.title')

function address(name: string, info: TestInfo): string {
  return `${info.project.name}-${name}-${Date.now()}@example.com`
}

async function nextEmail(to: string, before: number) {
  await expect.poll(() => emailsTo(to).length, { timeout: 10_000 }).toBeGreaterThan(before)
  return emailsTo(to).at(-1)!
}

async function typeCode(page: Page, code: string) {
  await page.getByLabel(t('auth.signIn.code')).fill(code)
  await page.getByRole('button', { name: t('auth.signIn.verify'), exact: true }).click()
}

/** Upload one synthetic statement through the API so the gate opens; then reload. */
async function openGate(page: Page) {
  const pdf = readFileSync(syntheticPdfs()['popular-card']).toString('base64')
  const started = await page.request.post('/api/uploads', {
    data: { files: [{ name: 'card.pdf', data: pdf }] },
    headers: { 'X-Michelito': '1' },
  })
  expect(started.status()).toBe(202)
  const { id } = (await started.json()) as { id: string }
  await expect
    .poll(async () => ((await (await page.request.get(`/api/uploads/${id}`)).json()) as { done: boolean }).done)
    .toBe(true)
  await page.reload()
  await expect(page.getByRole('navigation', { name: NAV }).first()).toBeAttached()
}

/** Invite by CLI, sign in and get past the gate; `owner` marks the email first. */
async function signIn(page: Page, email: string, owner = false) {
  if (owner) markOwner(email)
  invite(email)
  await page.goto('/')
  await page.getByRole('button', { name: t('auth.landing.enter') }).click()
  await page.getByLabel(t('auth.signIn.email')).fill(email)
  await page.getByRole('button', { name: t('auth.signIn.sendCode') }).click()
  await typeCode(page, codeIn(await nextEmail(email, 0)))
  await expect(page.getByRole('heading', { name: GATE })).toBeVisible()
  await openGate(page)
}

async function openSettings(page: Page) {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: t('auth.settings.title') })).toBeVisible()
}

async function createLink(page: Page): Promise<string> {
  const section = page.getByRole('region', { name: INVITATIONS })
  await section.getByRole('button', { name: t('auth.invitations.create') }).click()
  const shown = section.getByTestId('invite-link')
  await expect(shown).toContainText('#invite=')
  await expect(section.getByRole('button', { name: t('auth.invitations.share') })).toBeVisible()
  await expect(section.getByRole('button', { name: t('auth.invitations.copy') })).toBeVisible()
  return (await shown.textContent())!.trim()
}

/** A fresh browser (nobody signed in) opening `url`. */
async function stranger(browser: Browser, info: TestInfo): Promise<Page> {
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = info.project.use
  const context = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor })
  return context.newPage()
}

async function expectDead(page: Page) {
  await expect(page.getByRole('alert')).toHaveText(t('auth.invite.dead'))
  await expect(page.getByRole('heading', { name: t('auth.landing.title') })).toBeVisible()
}

test('a link makes one account for whoever opens it', async ({ page, browser }, info) => {
  await signIn(page, address('owner', info), true)
  await openSettings(page)
  await expect(page.getByRole('heading', { name: INVITATIONS })).toBeVisible()
  const url = await createLink(page)
  const pending = page.getByTestId('pending-invitations')
  await expect(pending.getByText(t('auth.invitations.unclaimed'))).toBeVisible()

  const guest = await stranger(browser, info)
  await guest.goto(url)
  await expect(guest.getByRole('heading', { name: t('auth.invite.title') })).toBeVisible()
  expect(new URL(guest.url()).hash).toBe('') // the token does not stay in the address
  const email = address('guest', info)
  await guest.getByLabel(t('auth.signIn.email')).fill(email)
  await guest.getByRole('button', { name: t('auth.invite.send') }).click()
  await expect(guest.getByText(literal(t('auth.invite.sent', { email })))).toBeVisible()
  await typeCode(guest, codeIn(await nextEmail(email, 0)))
  await expect(guest.getByRole('heading', { name: GATE })).toBeVisible()

  // Spent: gone from the pending list, and the next person who opens it is told so.
  await page.reload()
  await expect(page.getByRole('heading', { name: INVITATIONS })).toBeVisible()
  await expect(page.getByText(t('auth.invitations.none'))).toBeVisible()
  const late = await stranger(browser, info)
  await late.goto(url)
  await expectDead(late)
  await guest.context().close()
  await late.context().close()
})

test('a revoked link is dead', async ({ page, browser }, info) => {
  await signIn(page, address('revoker', info), true)
  await openSettings(page)
  const url = await createLink(page)
  const row = page.getByTestId('pending-invitations').getByRole('listitem')
  await expect(row).toHaveCount(1)
  await row.getByRole('button', { name: t('auth.invitations.revoke') }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: t('auth.invitations.revokeYes') }).click()
  await expect(page.getByRole('status').filter({ hasText: t('auth.invitations.revoked') })).toBeVisible()
  await expect(page.getByText(t('auth.invitations.none'))).toBeVisible()

  const guest = await stranger(browser, info)
  await guest.goto(url)
  await expectDead(guest)
  await guest.context().close()
})

test('someone else sees no invitations, and a link opened while signed in is dropped', async ({
  page,
}, info) => {
  await signIn(page, address('member', info))
  await openSettings(page)
  await expect(page.getByRole('heading', { name: t('auth.devices.title') })).toBeVisible()
  await expect(page.getByRole('heading', { name: INVITATIONS })).toHaveCount(0)
  await page.goto(`/#invite=${'a'.repeat(43)}`)
  await expect(page.getByRole('navigation', { name: NAV }).first()).toBeAttached()
  expect(new URL(page.url()).hash).toBe('')
})
