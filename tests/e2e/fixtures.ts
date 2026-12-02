import { test as base } from '@playwright/test'

import {
  BLUESKY_SEARCH,
  CONSTELLATION,
  PLC_DIRECTORY,
} from '../../src/lib/mentions'

export { expect, type Locator, type Page } from '@playwright/test'

// `pnpm run test:e2e:fixtures` builds the site from tests/fixtures/posts
// instead of posts/. The tests that name a fixture post only apply to that run.
export const usesFixturePosts = Boolean(process.env.POSTS_DIR)

/** The sources a post's page reads what points at it from */
export const MENTION_SOURCES = [CONSTELLATION, BLUESKY_SEARCH, PLC_DIRECTORY]

/**
 * Every test, with the sources of a post's mentions unreachable: a test
 * does not reach services that are not the site's, nor waits for them. A test that routes them itself is answered by its routes,
 * which come after.
 */
export const test = base.extend<{ withoutMentions: void }>({
  withoutMentions: [
    async ({ page }, use) => {
      await page.route(
        (url) => MENTION_SOURCES.includes(url.origin),
        (route) => route.abort(),
      )
      await use()
    },
    { auto: true },
  ],
})

export function skipWithoutFixturePosts() {
  test.skip(!usesFixturePosts, 'the site is not built from the fixture posts')
}
