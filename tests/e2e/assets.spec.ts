import {
  expect,
  MENTION_SOURCES,
  test,
  skipWithoutFixturePosts,
  usesFixturePosts,
} from './fixtures'

test.describe('Assets', () => {
  // A post linked to Bluesky also fetches its replies from Bluesky's API; no
  // fixture post is. Every post reads what points at it, and nothing else
  test('every page loads only from the site itself', async ({
    page,
    baseURL,
  }) => {
    const pages = ['/', '/posts', '/this-page-does-not-exist']
    if (usesFixturePosts) pages.push('/posts/fixture-post')

    // The sources of the mentions are not reached here (`./fixtures`)
    const elsewhere: string[] = []
    page.on('request', (request) => {
      const { origin } = new URL(request.url())
      if (
        origin !== new URL(baseURL!).origin &&
        !MENTION_SOURCES.includes(origin)
      ) {
        elsewhere.push(request.url())
      }
    })

    for (const url of pages) {
      await page.goto(url, { waitUntil: 'networkidle' })
    }

    expect(elsewhere).toEqual([])
  })

  test('only a post with math loads the styles for it', async ({
    page,
    request,
  }) => {
    skipWithoutFixturePosts()

    const katexLink = /<link rel="stylesheet" href="\/_astro\/katex[^"]*\.css"/

    const withMath = await (await request.get('/posts/fixture-post')).text()
    expect(withMath).toMatch(katexLink)

    const withoutMath = await (
      await request.get('/posts/fixture-short-post')
    ).text()
    expect(withoutMath).not.toMatch(katexLink)

    await page.goto('/posts/fixture-post')
    await expect(page.locator('.katex').first()).toBeVisible()
  })
})
