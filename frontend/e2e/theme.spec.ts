// Day or night on this device: the switch at the foot of the sidebar wins over the computer's own
// setting, survives a reload without flashing the other theme, and the automatic choice hands it back.
import { expect, test } from '@playwright/test'
import { t } from './text'

test.use({ colorScheme: 'dark' })

test('the theme switch overrides the system and is kept on this device', async ({ page }) => {
  await page.goto('/')
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')
  const theme = page.getByRole('group', { name: t('shell.theme.label') })

  await theme.getByText(t('shell.theme.light'), { exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 245, 246)')
  await expect(theme.getByRole('radio', { name: t('shell.theme.light') })).toBeChecked()

  // Painted before the interface starts: the boot script, a same-origin file the CSP allows,
  // reads the choice first, even with the interface's own scripts held back.
  const boot = await page.request.get('/theme.js')
  expect(boot.headers()['content-type']).toContain('javascript')
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort())
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.unrouteAll()
  await page.reload()
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#f3f5f6')

  await theme.getByText(t('shell.theme.system'), { exact: true }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveAttribute('data-theme', 'light')
})
