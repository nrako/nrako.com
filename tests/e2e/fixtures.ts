import { test as base } from '@playwright/test'

export { expect, type Locator, type Page } from '@playwright/test'

// `pnpm run test:e2e:fixtures` builds the site from tests/fixtures/posts
// instead of posts/. The tests that name a fixture post only apply to that run.
export const usesFixturePosts = Boolean(process.env.POSTS_DIR)

/**
 * Every test, with the site's mentions endpoint unreachable: its Worker is
 * not part of the build the tests run against, and a test does not wait
 * for it. A test that routes it itself is answered by its routes, which
 * come after.
 */
export const test = base.extend<{ withoutMentions: void }>({
  withoutMentions: [
    async ({ page }, use) => {
      await page.route('**/api/mentions/**', (route) => route.abort())
      await use()
    },
    { auto: true },
  ],
})

export function skipWithoutFixturePosts() {
  test.skip(!usesFixturePosts, 'the site is not built from the fixture posts')
}
