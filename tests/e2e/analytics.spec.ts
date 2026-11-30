import { expect, test } from '@playwright/test'

// Only the deployed site reports its views to Cloudflare Web Analytics
// (`lib/analytics.ts`): the build under test is not that one.
for (const path of ['/', '/posts']) {
  test(`${path} reports no view`, async ({ page }) => {
    await page.goto(path)

    await expect(page.locator('script[data-cf-beacon]')).toHaveCount(0)
  })
}
