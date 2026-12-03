import { expect, skipWithoutFixturePosts, test } from './fixtures'

// `public/_headers` forbids showing the site in a frame. A feed is asked for
// too: it takes its type from a rule of its own, and both rules apply.
for (const path of ['/', '/posts', '/feed/atom']) {
  test(`${path} is not to be shown in a frame`, async ({ request }) => {
    const response = await request.get(path)

    expect(response.status()).toBe(200)
    expect(response.headers()['content-security-policy']).toBe(
      "frame-ancestors 'none'",
    )
    expect(response.headers()['x-frame-options']).toBe('DENY')
  })
}

// A snippet's page runs what is typed in its fields, and gets a policy of its
// own beside that of every page (`public/_headers`). The page of a snippet
// under a version has the same rule; the fixture posts have no version.
const SNIPPET_POLICY =
  "worker-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; connect-src 'self' https://cloudflareinsights.com"

test.describe("a snippet's page", () => {
  test.beforeEach(() => skipWithoutFixturePosts())

  test('is not to register a worker, send a form or ask another host', async ({
    request,
  }) => {
    const response = await request.get(
      '/posts/fixture-post/snippets/ex-fixture',
    )

    expect(response.status()).toBe(200)
    expect(response.headers()['content-security-policy']).toBe(
      `frame-ancestors 'none', ${SNIPPET_POLICY}`,
    )
  })

  test('cannot fetch from another host', async ({ page }) => {
    let reached = false
    await page.route('https://example.com/**', (route) => {
      reached = true
      return route.fulfill({ body: 'reached' })
    })
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const fetched = await page.evaluate(() =>
      fetch('https://example.com/').then(
        () => 'fetched',
        () => 'refused',
      ),
    )

    expect(fetched).toBe('refused')
    expect(reached).toBe(false)
  })

  test("leaves the post's page to the policy of every page", async ({
    request,
  }) => {
    const response = await request.get('/posts/fixture-post')

    expect(response.headers()['content-security-policy']).toBe(
      "frame-ancestors 'none'",
    )
  })
})
