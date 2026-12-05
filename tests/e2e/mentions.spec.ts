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
  listed: [
    {
      uri: `at://${FRIEND}/app.bsky.feed.post/3n3nfd3rkfv2v`,
      kind: 'app.bsky.feed.post',
      app: 'Bluesky',
      url: `https://bsky.app/profile/${FRIEND}/post/3n3nfd3rkfv2v`,
      createdAt: '2026-12-01T10:00:00Z',
      level: 'whole',
      author: FRIEND,
      handle: 'friend.example',
      displayName: 'friend.example',
      text: 'Followed words',
      passages: [{ start: PASSAGE }],
      annotation: true,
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

    // The passages are folded under the counts of the post
    const mentions = reactions.locator('.post-mention-passages')
    await expect(mentions).toBeHidden()
    await reactions.getByRole('button', { name: '1 annotation' }).click()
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
    await expect(page.getByText('18 mentions')).toBeVisible()

    // The line of who wrote a mention, where and when
    const byline = (mention: ReturnType<typeof items.filter>) =>
      mention.locator('> div').first()
    const item = (uri: string) =>
      items.filter({
        has: page.locator(`a[href$="${uri.split('/').at(-1)}"]`),
      })

    // Whole: who, and what they wrote
    const followed = items.filter({ hasText: 'Math in a blog post' })
    await expect(followed).toContainText('friend')
    // Identity: who and what they wrote, a link to another site as the
    // start of its host, which leads nowhere
    const known = item('at://did:plc:known/app.bsky.feed.post/3n3nfd3rkfv2a')
    await expect(known).toContainText('Known Reader')
    await expect(known.locator('.record-text')).toHaveText(
      'A post worth reading, with more at www.examp…',
    )
    await expect(known.locator('.record-text a')).toHaveCount(0)
    // What Bluesky counted of a post, each said by its noun, its quotes
    // with its reposts
    await expect(known.locator('.record-counts')).toHaveText(
      /2 replies.*1 repost, 1 quote.*14 likes/,
    )
    // A post counted nothing: its counts all the same, its zeros said
    await expect(
      item('at://did:plc:private/app.bsky.feed.post/3n3nfd3rkfv2c').locator(
        '.record-counts',
      ),
    ).toHaveText(/no replies.*no reposts.*no likes/)
    // A link: the start of a handle, the app and the date, and in place
    // of what was written, that it is quarantined
    const unknown = item(
      'at://did:plc:unknown/app.bsky.feed.post/3n3nfd3rkfv2b',
    )
    await expect(byline(unknown)).toHaveText('unk…·Bluesky·December 2, 2026')
    // Why, at length, is under the pointer
    await expect(unknown.locator('.record-quarantined')).toHaveAttribute(
      'title',
      /^From a new account/,
    )
    await expect(unknown.locator('img')).toHaveCount(0)
    // Labelled by its author: who wrote it as for any other of theirs, and
    // in place of what was written, that it is not shown, the labels as
    // Bluesky names them under the pointer
    const labelled = item('at://did:plc:known/app.bsky.feed.post/3n3nfd3rkfv2f')
    await expect(byline(labelled)).toContainText(
      'Known Reader·Bluesky·December 2, 2026',
    )
    await expect(labelled.locator('.record-sensitive')).toHaveText(
      'Sexually Suggestive, Non-sexual NudityLabeled by the author.',
    )
    // An account whose age is not known: not said to be new
    const unverified = item(
      'at://did:plc:unverified/app.bsky.feed.post/3n3nfd3rkfv2g',
    )
    await expect(byline(unverified)).toHaveText('unv…·Bluesky·December 2, 2026')
    await expect(unverified.locator('.record-quarantined')).toHaveAttribute(
      'title',
      /^From an unknown account/,
    )
    // Labelled too: quarantined all the same, and what was written said to
    // be hidden
    await expect(unverified.locator('.record-sensitive')).toHaveText(
      'Adult ContentLabeled by the author.',
    )
    // Not public: said so, and nothing of who
    await expect(
      byline(item('at://did:plc:private/app.bsky.feed.post/3n3nfd3rkfv2c')),
    ).toHaveText('Not public·Bluesky·December 2, 2026')
    // An app the site has no address for: named, without a link
    const bookmark = items.filter({ hasText: 'com.example.bookmark' })
    await expect(bookmark.getByRole('link')).toHaveCount(0)
    await expect(
      items.filter({ hasText: 'Semble' }).getByRole('link'),
    ).toHaveCount(0)

    // A link of what was written: whole, to the site where it leads there,
    // and to another site for a mention the site vouches for
    await expect(
      followed.getByRole('link', { name: 'example.com/friend' }),
    ).toHaveAttribute('href', 'https://example.com/friend')
    await expect(
      followed.getByRole('link', { name: 'nrako.com/posts/fixture-post#math' }),
    ).toHaveAttribute('href', '/posts/fixture-post#math')
    // A text fragment, whose words are quoted under the text, is only said
    // to be there
    await expect(
      items
        .filter({ hasText: 'side by side' })
        .getByRole('link', { name: 'nrako.com/posts/fixture-post#…' }),
    ).toHaveAttribute(
      'href',
      '/posts/fixture-post#:~:text=date%20and%20its%20reading',
    )
    const liked = items.filter({ hasText: 'the bit that convinced me' })
    // A mention the site's account likes says so, as under the post
    await expect(liked.locator('.passage-liked')).toContainText('Liked by site')
    await expect(followed.locator('.passage-liked')).toHaveCount(0)
    // Liked: the site stands by it, and its link to another site is whole
    await expect(
      liked.getByRole('link', { name: 'example.com/stranger' }),
    ).toHaveAttribute('href', 'https://example.com/stranger')

    // A note of margin.at for the whole page, a bookmark, has no passage
    const saved = items.filter({ hasText: 'To read again.' })
    await expect(saved.getByText('Bookmarked')).toBeVisible()
    await expect(saved.locator('blockquote')).toHaveCount(0)
    // A Bluesky post: its text, then the passage its link names, as Bluesky
    // shows its card; a note: its passage, then its text
    const across = items.filter({ hasText: 'side by side' })
    await expect(across.locator('p + blockquote')).toHaveCount(1)
    await expect(saved.locator('.record-counts')).toHaveText(/4 likes/)
    // A note of margin.at with no words of its author's is a highlight
    await expect(
      items.filter({ hasText: 'Fixture post' }).getByText('Highlighted'),
    ).toBeVisible()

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
