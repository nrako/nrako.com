import type { MentionsAnswer } from '../../src/lib/mentions'
import fixture from '../fixtures/mentions/fixture-post.json' with { type: 'json' }
import { expect, test, skipWithoutFixturePosts } from './fixtures'

const SLUG = 'fixture-reactions-post'
const POST = `/posts/${SLUG}`
const FRIEND = 'did:plc:friend'
const PASSAGE = 'only exists for the e2e tests'
const CORS = { 'access-control-allow-origin': '*' }

/**
 * The site's answer for the post when a followed account links to a
 * passage: whose passages show is the endpoint's rule, tested with it
 */
const answer: MentionsAnswer = {
  mentions: 2,
  listed: [],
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

    // Counted with the reactions, and leading to the site's list of them;
    // an unlisted post has no document to recommend
    const reactions = page.locator('#reactions')
    await expect(
      reactions.getByRole('link', { name: '2 mentions' }),
    ).toHaveAttribute('href', `${POST}/mentions`)
    await expect(reactions).not.toContainText('recommendation')

    // The passages are folded under the replies
    const mentions = reactions.locator('details')
    await mentions.getByText('1 reader annotation').click()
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

const listing = fixture as MentionsAnswer

test.describe('The mentions page', () => {
  const LIST = '/posts/fixture-post/mentions'

  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    await page.route('**/api/mentions/fixture-post', (route) =>
      route.fulfill({ json: listing }),
    )
  })

  test('lists every mention, each as far as its level goes', async ({
    page,
  }) => {
    await page.goto(LIST)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex',
    )
    const items = page.locator('.mentions-list > li')
    await expect(items).toHaveCount(listing.listed.length)
    await expect(page.getByText('15 mentions')).toBeVisible()

    const item = (uri: string) =>
      items.filter({
        has: page.locator(`a[href$="${uri.split('/').at(-1)}"]`),
      })

    // Whole: who, and what they wrote
    const followed = items.filter({ hasText: 'Words of friend on followed' })
    await expect(followed).toContainText('friend')
    // Identity: who, never what
    const known = item('at://did:plc:known/app.bsky.feed.post/3n3nfd3rkfv2a')
    await expect(known).toContainText('Known Reader')
    await expect(known.locator('p')).toHaveCount(0)
    // A link: the app and the date alone
    const unknown = item(
      'at://did:plc:unknown/app.bsky.feed.post/3n3nfd3rkfv2b',
    )
    await expect(unknown).toHaveText(/^Bluesky·\s*December 2, 2026$/)
    await expect(unknown.locator('img')).toHaveCount(0)
    // Not public: said so, and nothing of who
    await expect(
      item('at://did:plc:private/app.bsky.feed.post/3n3nfd3rkfv2c'),
    ).toContainText('An account that is not public')
    // An app the site has no address for: named, without a link
    const bookmark = items.filter({ hasText: 'com.example.bookmark' })
    await expect(bookmark.getByRole('link')).toHaveCount(0)
    await expect(
      items.filter({ hasText: 'Semble' }).getByRole('link'),
    ).toHaveCount(0)

    // Every link to what others wrote is theirs, not the site's
    const links = page.locator('.mentions-list a[target="_blank"]')
    expect(await links.count()).toBeGreaterThan(0)
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('rel', /\bnofollow ugc\b/)
    }
    await expect(page.locator('.mentions-status')).toHaveCount(0)
  })

  test('says when the list may be incomplete', async ({ page }) => {
    await page.route('**/api/mentions/fixture-post', (route) =>
      route.fulfill({ json: { ...listing, incomplete: true } }),
    )
    await page.goto(LIST)
    await expect(page.getByRole('status')).toHaveText(
      'A source did not answer: the list may be incomplete.',
    )
  })

  test('says when the mentions cannot be read', async ({ page }) => {
    await page.route('**/api/mentions/fixture-post', (route) => route.abort())
    await page.goto(LIST)
    await expect(page.getByRole('status')).toContainText(
      'The mentions could not be read.',
    )
  })
})
