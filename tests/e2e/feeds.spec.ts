import { expect, test, skipWithoutFixturePosts } from './fixtures'

test.describe('RSS/Atom/JSON Feeds', () => {
  test('atom feed returns valid XML', async ({ request }) => {
    const response = await request.get('/feed/atom')

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/atom+xml')

    const body = await response.text()
    expect(body).toContain('<?xml')
    expect(body).toContain('<feed')
  })

  test('rss feed returns valid XML', async ({ request }) => {
    const response = await request.get('/feed/rss')

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/rss+xml')

    const body = await response.text()
    expect(body).toContain('<?xml')
    expect(body).toContain('<rss')
  })

  test('json feed returns valid JSON', async ({ request }) => {
    const response = await request.get('/feed/json')

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain(
      'application/feed+json',
    )

    const body = await response.json()
    expect(body.version).toBe('https://jsonfeed.org/version/1.1')
    expect(body).toHaveProperty('title')
    expect(body).toHaveProperty('items')
  })

  test('the feed points at the post listing', async ({ request }) => {
    const body = await (await request.get('/feed/json')).json()

    expect(body.home_page_url).toBe('https://nrako.com/posts')
  })

  test('a page says where the feeds are', async ({ page }) => {
    await page.goto('/')

    const feeds = await page
      .locator('head link[rel="alternate"]')
      .evaluateAll((links) =>
        links.map((link) => [
          link.getAttribute('type'),
          link.getAttribute('href'),
        ]),
      )

    expect(feeds).toEqual([
      ['application/atom+xml', '/feed/atom'],
      ['application/rss+xml', '/feed/rss'],
      ['application/feed+json', '/feed/json'],
    ])
  })

  test('a page leads to the publication in readers of the AT Protocol', async ({
    page,
  }) => {
    const response = await page.goto('/feed')

    expect(response?.status()).toBe(200)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Follow' }),
    ).toBeVisible()

    // Each reader's page to follow the site's publication, before the feeds
    const main = page.getByRole('main')
    await expect(
      main.getByRole('link', { name: 'Skyreader', exact: true }),
    ).toHaveAttribute(
      'href',
      'https://skyreader.app/subscribe?url=https%3A%2F%2Fnrako.com%2F',
    )
    await expect(
      main.getByRole('link', { name: 'Standard Reader', exact: true }),
    ).toHaveAttribute(
      'href',
      'https://standard-reader.app/subscribe/did:plc:vtkhwe3kf5awbwey2ryipjoy/3n3mecc77limm',
    )
    expect(
      await main
        .getByRole('heading', { level: 2 })
        .evaluateAll((headings) => headings.map((heading) => heading.id)),
    ).toEqual(['atmosphere', 'feeds'])
  })

  test('a page lists the feeds by their whole addresses', async ({ page }) => {
    await page.goto('/feed')

    const feeds = await page
      .getByRole('main')
      .locator('a[href^="/feed/"]')
      .evaluateAll((links) =>
        links.map((link) => [link.textContent?.trim(), link.pathname]),
      )

    expect(feeds).toEqual([
      ['https://nrako.com/feed/atom', '/feed/atom'],
      ['https://nrako.com/feed/rss', '/feed/rss'],
      ['https://nrako.com/feed/json', '/feed/json'],
    ])

    // Each format is named with the document that specifies it
    for (const [name, url] of [
      [
        'The Atom Syndication Format (RFC 4287)',
        'https://www.rfc-editor.org/rfc/rfc4287.html',
      ],
      ['RSS 2.0 Specification', 'https://www.rssboard.org/rss-specification'],
      ['JSON Feed Version 1.1', 'https://www.jsonfeed.org/version/1.1/'],
    ]) {
      await expect(page.getByRole('link', { name })).toHaveAttribute(
        'href',
        url,
      )
    }

    // The text of a sentence that links are written in has no stray space
    await expect(page.getByRole('main')).toContainText(
      'The Atom Syndication Format (RFC 4287), RSS 2.0 Specification and JSON Feed Version 1.1.',
    )
  })

  test('the feed lists the posts, newest first', async ({ request }) => {
    skipWithoutFixturePosts()

    const body = await (await request.get('/feed/json')).json()
    const urls = body.items.map((item: { url: string }) => item.url)

    expect(urls).toEqual([
      'https://nrako.com/posts/fixture-post',
      'https://nrako.com/posts/fixture-short-post',
    ])
    // A post is identified by its address
    expect(body.items.map((item: { id: string }) => item.id)).toEqual(urls)
  })

  for (const type of ['atom', 'rss', 'json']) {
    test(`the ${type} feed has no unlisted post`, async ({ request }) => {
      skipWithoutFixturePosts()

      const body = await (await request.get(`/feed/${type}`)).text()

      expect(body).toContain('/posts/fixture-short-post')
      expect(body).not.toContain('fixture-unlisted-post')
    })
  }
})
