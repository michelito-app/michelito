import { expect, test } from '@playwright/test'
import { t } from './text'

// A screen that throws while rendering must not blank the whole app: the shell stays, the screen
// says what happened, and going to another screen works. The Log is made to throw by answering its
// request with a shape it cannot render (`kinds` is not a list).
test('a screen that breaks shows the error screen and the rest keeps working', async ({ page }) => {
  await page.route('**/api/log?*', (route) => route.fulfill({ json: { entries: [], kinds: 7 } }))
  await page.goto('/log')

  const crash = page.getByRole('alert').filter({ hasText: t('shell.crash.title') })
  await expect(crash).toBeVisible()
  await expect(crash.getByRole('button', { name: t('shell.crash.reload') })).toBeVisible()
  const nav = page.getByRole('navigation', { name: t('shell.nav.label') })
  await expect(nav).toBeVisible()

  await nav.getByRole('link', { name: t('shell.nav.accounts') }).click()
  await expect(page).toHaveURL(/\/accounts/)
  await expect(crash).toBeHidden()
  await expect(page.getByRole('main').getByRole('heading', { level: 1 }).first()).toBeVisible()
})

test('reloading after a broken screen brings it back', async ({ page }) => {
  await page.route('**/api/log?*', (route) => route.fulfill({ json: { entries: [], kinds: 7 } }))
  await page.goto('/log')
  const crash = page.getByRole('alert').filter({ hasText: t('shell.crash.title') })
  await expect(crash).toBeVisible()

  await page.unroute('**/api/log?*')
  await crash.getByRole('button', { name: t('shell.crash.reload') }).click()
  await expect(page.getByRole('heading', { level: 1, name: t('log.title') })).toBeVisible()
  await expect(crash).toBeHidden()
})
