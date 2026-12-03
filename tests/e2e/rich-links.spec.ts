import { expect, skipWithoutFixturePosts, test, type Page } from './fixtures'

const POST = '/posts/fixture-short-post'
const STORY = 'https://news.example.com/a-story'
const IMAGE = 'https://news.example.com/cards/a-story.png'

/**
 * Rich links as `lib/richLinks.ts` writes them (its unit tests hold that
 * markup), set in the post as it is served: the build reads no page of
 * another site, and the fixture posts link to none.
 */
const RICH_LINK = `<span class="rich-link" data-source="open-graph"><a href="${STORY}" rel="noopener">the e2e tests</a><template class="rich-link-card-template"><img class="rich-link-card-image" src="${IMAGE}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="rich-link-card-title">A story</div><div class="rich-link-card-description">What happened</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>news.example.com</span></span></div></template></span>`

const DID = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'
const ACCOUNT = 'https://bsky.app/profile/someone.example.com'
const PROFILE = `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(DID)}`
const BANNER = `https://cdn.bsky.app/img/banner/plain/${DID}/bafkreiaaaa`
const PROFILE_LINK = `<span class="rich-link" data-source="bluesky-profile" data-did="${DID}"><a href="${ACCOUNT}" rel="noopener">a few lines</a><template class="rich-link-card-template"><div class="rich-link-card-banner"></div><img class="rich-link-card-avatar" src="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="rich-link-card-title">Some One</div><div class="rich-link-card-handle">@someone.example.com</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>Bluesky</span></span></div></template></span>`

const POST_URI = `at://${DID}/app.bsky.feed.post/3mcccccccccc2`
const POST_PAGE = `${ACCOUNT}/post/3mcccccccccc2`
const POST_COUNTS = `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(POST_URI)}`
const POST_LINK = `<span class="rich-link" data-source="bluesky-post" data-post="${POST_URI}"><a href="${POST_PAGE}" rel="noopener">only exists</a><template class="rich-link-card-template"><div class="rich-link-card-author"><img class="rich-link-card-author-avatar" src="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="rich-link-card-author-name">Some One</span><span class="rich-link-card-author-handle">@someone.example.com</span></div><div class="rich-link-card-text">One line
Two lines
Three lines
Four lines
Five lines</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>Bluesky</span><time datetime="2026-12-02T22:25:00.000Z">December 2, 2026</time></span></div></template></span>`

const DOCUMENT = `at://${DID}/site.standard.document/3maaaaaaaaaa2`
const ARTICLE = 'https://blog.example.com/an-article'
const RECOMMENDATIONS = `https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinksCount?subject=${encodeURIComponent(DOCUMENT)}&source=site.standard.graph.recommend%3Adocument`
const DOCUMENT_LINK = `<span class="rich-link" data-source="standard-site" data-document="${DOCUMENT}"><a href="${ARTICLE}" rel="noopener">a document</a><template class="rich-link-card-template"><div class="rich-link-card-title">An article</div><div class="rich-link-card-source"><img class="rich-link-card-icon" src="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E" alt=""><span class="rich-link-card-where"><span>Acme Notes</span><time datetime="2026-11-24T21:25:57.000Z">November 24, 2026</time></span></div></template></span>`

/**
 * The post with rich links, and the addresses asked of other sites: the
 * card's image, the profile, the post's counts and the recommendations
 */
async function withRichLink(page: Page) {
  await page.route(`**${POST}`, async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    let body = html
    for (const [words, link] of [
      ['the e2e tests', RICH_LINK],
      ['a few lines', PROFILE_LINK],
      ['only exists', POST_LINK],
    ]) {
      const replaced = body.replace(words, link)
      if (replaced === body) throw new Error(`the post has no "${words}"`)
      body = replaced
    }
    // And a link to a document, after the first paragraph
    body = body.replace(
      /(<div class="post-content[^>]*>[^]*?<p>)/,
      `$1Read ${DOCUMENT_LINK}. `,
    )
    await route.fulfill({ response, body })
  })
  const asked: string[] = []
  await page.route('https://news.example.com/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  await page.route('https://public.api.bsky.app/**', (route) => {
    asked.push(route.request().url())
    if (route.request().url() === POST_COUNTS) {
      return route.fulfill({
        json: {
          posts: [
            {
              uri: POST_URI,
              author: { did: DID, labels: [] },
              likeCount: 62,
              replyCount: 1,
              repostCount: 6,
            },
          ],
        },
      })
    }
    return route.fulfill({
      json: {
        did: DID,
        handle: 'someone.example.com',
        description: 'Writes things',
        banner: BANNER,
        followersCount: 30531,
        followsCount: 1167,
        postsCount: 1,
      },
    })
  })
  await page.route('https://cdn.bsky.app/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill({ status: 404 })
  })
  await page.route('https://constellation.microcosm.blue/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill({ json: { total: 30 } })
  })
  await page.goto(POST)
  return asked
}

const link = (page: Page) =>
  page.locator('.post-content .rich-link[data-source="open-graph"] > a')
const card = (page: Page) =>
  page.locator('.rich-link-card[data-source="open-graph"]')

test.describe('Rich links', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  test('the card opens under the link on hover, and its image is asked for then', async ({
    page,
  }) => {
    const asked = await withRichLink(page)

    await expect(card(page)).toBeHidden()
    expect(asked).toEqual([])
    // What the card says is no text of the post
    await expect(page.locator('.post-content')).not.toContainText('A story')

    await link(page).hover()
    await expect(card(page)).toBeVisible()
    await expect(card(page)).toContainText('A story')
    await expect(card(page)).toContainText('news.example.com')
    await expect.poll(() => asked).toEqual([IMAGE])
    // Nor are the profile and the recommendations of the other links
    // An image that fails is taken out of the card
    await expect(card(page).locator('img')).toHaveCount(0)

    const linkBox = await link(page).boundingBox()
    const cardBox = await card(page).boundingBox()
    expect(cardBox?.y).toBeGreaterThan(
      (linkBox?.y ?? 0) + (linkBox?.height ?? 0),
    )

    await page.mouse.move(0, 0)
    await expect(card(page)).toBeHidden()
  })

  test('the card opens on the keyboard’s focus, describes the link and closes with Escape', async ({
    page,
    browserName,
  }) => {
    await withRichLink(page)

    const id = await card(page).getAttribute('id')
    expect(id).toMatch(/^rich-link-card-\d+$/)
    await expect(link(page)).toHaveAttribute('aria-describedby', id ?? '')

    for (let tab = 0; tab < 40; tab++) {
      // WebKit, as Safari, reaches a link with Option-Tab
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
      if (await link(page).evaluate((a) => a === document.activeElement)) break
    }
    await expect(link(page)).toBeFocused()
    await expect(card(page)).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(card(page)).toBeHidden()
  })

  test('a touch opens no card, nor the events of a mouse that follow it, and closes the one open', async ({
    page,
  }) => {
    await withRichLink(page)

    // Safari on iOS follows a long press on a link with the events of a mouse
    await link(page).dispatchEvent('pointerdown', { pointerType: 'touch' })
    await link(page).dispatchEvent('pointerenter', { pointerType: 'mouse' })
    await expect(card(page)).toBeHidden()

    // A mouse that has moved since hovers
    await page.mouse.move(1, 1)
    await link(page).hover()
    await expect(card(page)).toBeVisible()

    await page
      .locator('body')
      .dispatchEvent('pointerdown', { pointerType: 'touch' })
    await expect(card(page)).toBeHidden()
  })

  test('the card of a Bluesky account reads its banner, its counts and its description as it opens', async ({
    page,
  }) => {
    const asked = await withRichLink(page)
    const profile = page.locator(
      '.rich-link-card[data-source="bluesky-profile"]',
    )

    await page.locator(`.post-content a[href="${ACCOUNT}"]`).hover()
    await expect(profile).toBeVisible()
    await expect(profile.locator('.rich-link-card-counts')).toHaveText(
      '30.5K followers1.1K following1 post',
    )
    await expect(profile.locator('.rich-link-card-description')).toHaveText(
      'Writes things',
    )
    expect(asked).toContain(PROFILE)
    // Its banner is asked for, and taken out when it fails
    await expect.poll(() => asked).toContain(BANNER)
    await expect(profile.locator('.rich-link-card-banner img')).toHaveCount(0)

    // Read once: opened again, the card asks for nothing more
    await page.mouse.move(0, 0)
    await expect(profile).toBeHidden()
    await page.locator(`.post-content a[href="${ACCOUNT}"]`).hover()
    await expect(profile).toBeVisible()
    expect(asked.filter((address) => address === PROFILE)).toHaveLength(1)
    await expect(profile.locator('.rich-link-card-counts')).toHaveCount(1)
  })

  test('the card of a Bluesky post reads its counts as it opens', async ({
    page,
  }) => {
    const asked = await withRichLink(page)
    const post = page.locator('.rich-link-card[data-source="bluesky-post"]')

    await page.locator(`.post-content a[href="${POST_PAGE}"]`).hover()
    await expect(post).toBeVisible()
    await expect(post.locator('.rich-link-card-counts')).toHaveText(
      '62 likes1 reply6 reposts',
    )
    expect(asked.filter((address) => address === POST_COUNTS)).toHaveLength(1)
  })

  test('the card of a document reads its recommendations as it opens', async ({
    page,
  }) => {
    const asked = await withRichLink(page)
    const document = page.locator(
      '.rich-link-card[data-source="standard-site"]',
    )

    await page.locator(`.post-content a[href="${ARTICLE}"]`).hover()
    await expect(document).toBeVisible()
    await expect(document.locator('.rich-link-card-recommends')).toHaveText(
      '♡ 30 recommendations',
    )
    expect(asked).toEqual([RECOMMENDATIONS])
  })

  test('a card whose details do not answer stays as the build wrote it', async ({
    page,
  }) => {
    await withRichLink(page)
    await page.route('https://public.api.bsky.app/**', (route) =>
      route.fulfill({ status: 502 }),
    )
    const profile = page.locator(
      '.rich-link-card[data-source="bluesky-profile"]',
    )

    await page.locator(`.post-content a[href="${ACCOUNT}"]`).hover()
    await expect(profile).toBeVisible()
    await expect(profile.locator('.rich-link-card-title')).toHaveText(
      'Some One',
    )
    await page.waitForTimeout(200)
    await expect(profile.locator('.rich-link-card-counts')).toHaveCount(0)
  })
})
