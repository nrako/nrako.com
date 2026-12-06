import { expect, skipWithoutFixturePosts, test } from './fixtures'

const POST = '/posts/fixture-short-post'
const IMAGE = /\/samples\/from-source-to-page\.svg$/

test.describe('An image marked :zoom:', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  test('opens in full size over the page, and Escape closes it, the focus back on its link', async ({
    page,
  }) => {
    await page.goto(POST)
    const link = page.locator('.post-content a.image-zoom')
    await expect(link).toHaveAttribute('href', IMAGE)

    await link.click()
    const dialog = page.getByRole('dialog', { name: 'Image in full size' })
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('img')).toHaveAttribute('src', IMAGE)
    await expect(dialog.locator('img')).toHaveAttribute(
      'alt',
      'A post goes from Markdown to a tree, then to HTML',
    )
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(link).toBeFocused()
    await expect(page).toHaveURL(POST)
  })

  test('a press on the image or on the close button closes it', async ({
    page,
  }) => {
    await page.goto(POST)
    const link = page.locator('.post-content a.image-zoom')
    const dialog = page.getByRole('dialog', { name: 'Image in full size' })

    await link.click()
    await dialog.locator('img').click()
    await expect(dialog).toBeHidden()

    await link.click()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()
  })
})
