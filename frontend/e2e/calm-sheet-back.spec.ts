// The browser's Back and a bottom sheet (the bottom bar's «More»): Back closes an open sheet and
// stays on the page; once the sheet is closed, Back goes to the previous page and never brings
// the sheet back.
import { expect, test, type Page } from './fixtures'
import { t } from './text'

const sheet = (page: Page) => page.getByRole('dialog', { name: t('shell.nav.moreTitle') })

async function openMore(page: Page) {
  await page.getByRole('button', { name: t('shell.nav.more') }).click()
  await expect(sheet(page)).toBeVisible()
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the bottom bar lives on phones')
  await page.goto('/accounts')
  await expect(page.getByTestId('net-worth-total')).toBeVisible()
  await page.goto('/log')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('Back closes an open sheet and stays on the page', async ({ page }) => {
  await openMore(page)
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/log$/)
})

test('after the sheet is closed, Back goes to the previous page and does not reopen it', async ({ page }) => {
  await openMore(page)
  await sheet(page).getByRole('button', { name: t('common.close') }).click()
  await expect(sheet(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(sheet(page)).toHaveCount(0)
  await page.goForward()
  await expect(page).toHaveURL(/\/log$/)
  await expect(sheet(page)).toHaveCount(0)
})

test('Escape closes the sheet the same way', async ({ page }) => {
  await openMore(page)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(sheet(page)).toHaveCount(0)
})

test('a section chosen in the sheet takes its place in history', async ({ page }) => {
  await openMore(page)
  await sheet(page).getByRole('link', { name: t('shell.nav.accounts') }).click()
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(sheet(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/log$/)
  await expect(sheet(page)).toHaveCount(0)
})
