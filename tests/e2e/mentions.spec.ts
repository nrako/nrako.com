import type { MentionsAnswer } from '../../src/lib/mentions'
import { expect, test, skipWithoutFixturePosts } from './fixtures'

const SLUG = 'fixture-reactions-post'
const POST = `/posts/${SLUG}`
const PAGE = `https://nrako.com${POST}`
const FRIEND = 'did:plc:friend'
const PASSAGE = 'only exists for the e2e tests'
const CORS = { 'access-control-allow-origin': '*' }

/**
 * The site's answer for the post when a followed account links to a
 * passage: whose passages show is the endpoint's rule, tested with it
 */
const answer: MentionsAnswer = {
  mentions: 2,
  shown: [
    {
      uri: `at://${FRIEND}/app.bsky.feed.post/3n3nfd3rkfv2v`,
      source: 'Bluesky',
      author: FRIEND,
      handle: 'friend.example',
      displayName: 'friend.example',
      createdAt: '2026-12-01T10:00:00Z',
      passages: [{ start: PASSAGE }],
      text: 'Followed words',
      url: `https://bsky.app/profile/${FRIEND}/post/3n3nfd3rkfv2v`,
    },
  ],
  readAt: '2026-12-02T12:00:00.000Z',
}

test.describe('Mentions', () => {
  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    // The reactions are not what is tested here
    await page.route('https://public.api.bsky.app/**', (route) =>
      route.fulfill({ status: 404, headers: CORS }),
    )
  })

  test("the site's answer shows, asked of the site alone", async ({
    page,
    baseURL,
  }) => {
    const asked: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.origin !== new URL(baseURL!).origin) asked.push(url.origin)
    })
    await page.route(`**/api/mentions/${SLUG}`, (route) =>
      route.fulfill({ json: answer }),
    )
    await page.goto(POST)

    // Counted with the reactions, and leading to all of it; an unlisted post
    // has no document to recommend
    const reactions = page.locator('#reactions')
    await expect(
      reactions.getByRole('link', { name: '2 mentions' }),
    ).toHaveAttribute('href', `https://read.skyreader.app/${PAGE}`)
    await expect(reactions).not.toContainText('recommendation')

    // The passages are folded under the replies
    const mentions = reactions.locator('details')
    await mentions.getByText('1 passage picked out').click()
    await expect(mentions.getByText('Followed words')).toBeVisible()

    // The passage leads to its words in the post
    await mentions.getByRole('link', { name: PASSAGE }).click()
    await expect(
      page.locator('.post-content p', { hasText: PASSAGE }),
    ).toBeInViewport()

    // Bluesky's thread, routed above, is the only other request
    expect([...new Set(asked)]).toEqual(['https://public.api.bsky.app'])
  })

  for (const [what, respond] of [
    ['does not answer', 'abort'],
    ['answers with its 404 page', 404],
  ] as const) {
    test(`nothing shows, and nothing fails, when the endpoint ${what}`, async ({
      page,
    }) => {
      const errors: Error[] = []
      page.on('pageerror', (error) => errors.push(error))
      await page.route(`**/api/mentions/${SLUG}`, (route) =>
        respond === 'abort'
          ? route.abort()
          : route.fulfill({
              status: respond,
              contentType: 'text/html',
              body: '<!doctype html><title>Not found</title>',
            }),
      )
      await page.goto(POST)

      await page.waitForLoadState('networkidle')
      // No thread either: the section says nothing
      await expect(page.locator('#reactions')).toHaveText('')
      await expect(page.locator('.post-content')).toBeVisible()
      expect(errors).toEqual([])
    })
  }
})
