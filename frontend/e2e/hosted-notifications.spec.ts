import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { codeIn, emailsTo, invite, runDigest, syntheticPdfs } from './hostedServer'
import { t } from './text'

// Hosted mode, notifications: the "Avisos" switches in Settings, the daily digest run as the
// host's cron runs it (emails land in the outbox folder: nothing is sent) and the link in the
// email that stops a kind. A synthetic account with the made-up card statement of
// tests/samples.py (cut on 13/01/2026, due on 07/02/2026). Desktop and phone.
const PDFS = syntheticPdfs()
const FIVE_DAYS_BEFORE = '2026-02-02'

async function signInPastTheGate(page: Page, info: TestInfo): Promise<string> {
  const email = `${info.project.name}-notify-${Date.now()}@example.com`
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

const TITLES = {
  card_due: t('notifications.kind.card_due.title'),
  statement: t('notifications.kind.statement.title'),
  review: t('notifications.kind.review.title'),
  upcoming: t('notifications.kind.upcoming.title'),
}

function kindSwitch(page: Page, kind: keyof typeof TITLES) {
  return page.getByRole('switch', { name: TITLES[kind] })
}

test('Settings shows the four notification switches with their defaults and keeps a change', async ({ page }, info) => {
  await signInPastTheGate(page, info)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: t('notifications.title'), exact: true })).toBeVisible()
  await expect(kindSwitch(page, 'card_due')).toBeChecked()
  for (const kind of ['statement', 'review', 'upcoming'] as const) {
    await expect(kindSwitch(page, kind)).not.toBeChecked()
  }

  await kindSwitch(page, 'review').check()
  await expect(page.getByText(t('notifications.saved'))).toBeVisible()
  await page.reload()
  await expect(kindSwitch(page, 'review')).toBeChecked()
  await expect(kindSwitch(page, 'card_due')).toBeChecked()
})

test('the digest email has no amounts and its link stops the kind only after confirming', async ({ page, browser }, info) => {
  const email = await signInPastTheGate(page, info)
  runDigest(FIVE_DAYS_BEFORE)
  // Another project's run on the same day may have claimed this account first (one email a day,
  // whoever sends it): it lands in the outbox once that run gets to it.
  const sentToday = () => emailsTo(email).find((sent) => sent.text.includes('#notice='))
  await expect.poll(sentToday, { message: 'the digest reached the outbox', timeout: 30_000 }).toBeTruthy()
  const digest = sentToday()
  expect(digest!.subject).toContain('1234')
  // Links left out: a signed token can hold something like "0.47" by chance.
  const prose = digest!.text.replace(/https?:\/\/\S+/g, '')
  expect(prose).not.toMatch(/RD\$|US\$|\d[\d,]*\.\d{2}/)
  // A card reminder alone carries two links: "I already paid", then the one that stops the kind.
  const links = digest!.text.match(/http:\/\/127\.0\.0\.1:\d+\/#notice=[A-Za-z0-9._-]+/g) ?? []
  expect(links).toHaveLength(2)
  const link = links[1]
  expect(link, 'the link that stops card reminders').toBeTruthy()

  // Someone without a session (a mail client's preview, another device) opens the link.
  const stranger = await browser.newContext()
  const outside = await stranger.newPage()
  await outside.goto(link!)
  await expect(outside.getByRole('heading', { name: t('notifications.notice.title') })).toBeVisible()
  await expect(outside).not.toHaveURL(/notice=/) // the token left the address bar
  await expect(outside.getByRole('button', { name: t('notifications.notice.offConfirm') })).toBeVisible()

  // Only opened: nothing changed.
  await page.goto('/settings')
  await expect(kindSwitch(page, 'card_due')).toBeChecked()

  await outside.getByRole('button', { name: t('notifications.notice.offConfirm') }).click()
  await expect(outside.getByRole('status')).toContainText(TITLES.card_due)
  await stranger.close()
  await page.reload()
  await expect(kindSwitch(page, 'card_due')).not.toBeChecked()
})

test('a made-up link says it is not valid and changes nothing', async ({ page }) => {
  await page.goto(`/#notice=v1.${'a'.repeat(40)}.${'b'.repeat(43)}`)
  await expect(page.getByRole('alert')).toContainText(t('notifications.notice.invalid'))
  await page.getByRole('button', { name: t('notifications.notice.continue') }).click()
  await expect(page.getByRole('button', { name: t('auth.landing.enter') })).toBeVisible()
})
