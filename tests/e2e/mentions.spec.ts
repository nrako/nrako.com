import { expect, test, type Page, skipWithoutFixturePosts } from './fixtures'

const POST = '/posts/fixture-reactions-post'
const PAGE = `https://nrako.com${POST}`
const FRIEND = 'did:plc:friend'
const STRANGER = 'did:plc:stranger'
const PDS = 'https://pds.example'
const KEY = '3n3nfd3rkfv2v'
const PASSAGE = 'only exists for the e2e tests'
const CORS = { 'access-control-allow-origin': '*' }

function post(author: string, handle: string, text: string, link: string) {
  return {
    uri: `at://${author}/app.bsky.feed.post/${KEY}`,
    author: { did: author, handle, displayName: handle },
    record: {
      text,
      createdAt: '2026-12-01T10:00:00Z',
      facets: [
        {
          features: [{ $type: 'app.bsky.richtext.facet#link', uri: link }],
        },
      ],
    },
  }
}

/** The services as they answer when two accounts link to a passage */
async function services(page: Page) {
  const link = `${PAGE}#:~:text=${encodeURIComponent(PASSAGE)}`
  await page.route('https://constellation.microcosm.blue/**', (route) => {
    const url = new URL(route.request().url())
    const json = url.pathname.endsWith('/links/all')
      ? {
          links: {
            'app.bsky.feed.post': {
              '.facets[].features[app.bsky.richtext.facet#link].uri': {
                records: 2,
              },
            },
          },
        }
      : {
          records: [FRIEND, STRANGER].map((did) => ({
            did,
            collection: 'app.bsky.feed.post',
            rkey: KEY,
          })),
        }
    return route.fulfill({ json, headers: CORS })
  })
  await page.route('https://api.bsky.app/**', (route) =>
    route.fulfill({
      json: {
        posts: [
          post(FRIEND, 'friend.example', 'Followed words', link),
          post(STRANGER, 'stranger.example', 'Unvalidated words', link),
        ],
      },
      headers: CORS,
    }),
  )
  await page.route('https://plc.directory/**', (route) =>
    route.fulfill({
      json: { service: [{ id: '#atproto_pds', serviceEndpoint: PDS }] },
      headers: CORS,
    }),
  )
  await page.route(`${PDS}/**`, (route) => {
    const collection = new URL(route.request().url()).searchParams.get(
      'collection',
    )
    const records =
      collection === 'app.bsky.graph.follow'
        ? [{ value: { subject: FRIEND } }]
        : []
    return route.fulfill({ json: { records }, headers: CORS })
  })
}

test.describe('Mentions', () => {
  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    // The reactions are not what is tested here
    await page.route('https://public.api.bsky.app/**', (route) =>
      route.fulfill({ status: 404, headers: CORS }),
    )
  })

  test("a followed account's passage shows, and nobody else's", async ({
    page,
  }) => {
    await services(page)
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
    await expect(mentions).not.toContainText('stranger.example')
    await expect(mentions).not.toContainText('Unvalidated words')

    // The passage leads to its words in the post
    await mentions.getByRole('link', { name: PASSAGE }).click()
    await expect(
      page.locator('.post-content p', { hasText: PASSAGE }),
    ).toBeInViewport()
  })

  test('nothing shows, and nothing fails, when no source answers', async ({
    page,
  }) => {
    const errors: Error[] = []
    page.on('pageerror', (error) => errors.push(error))
    for (const host of [
      'https://constellation.microcosm.blue/**',
      'https://api.bsky.app/**',
      'https://plc.directory/**',
    ]) {
      await page.route(host, (route) => route.abort())
    }
    await page.goto(POST)

    await page.waitForLoadState('networkidle')
    // No thread either: the section says nothing
    await expect(page.locator('#reactions')).toHaveText('')
    await expect(page.locator('.post-content')).toBeVisible()
    expect(errors).toEqual([])
  })
})
