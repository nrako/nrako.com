import { expect, test } from './fixtures'

test.describe('robots.txt', () => {
  test('is served as plain text', async ({ request }) => {
    const response = await request.get('/robots.txt')

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('text/plain')
  })

  test('lets search engines and AI answers in, and opts out of AI training', async ({
    request,
  }) => {
    const body = await (await request.get('/robots.txt')).text()

    expect(body).toMatch(/^User-agent: \*$/m)
    expect(body).toMatch(/^Allow: \/$/m)
    expect(body).toMatch(/^Content-Signal: .*ai-input=yes/m)
    expect(body).toMatch(/^Content-Signal: .*ai-train=no/m)
  })

  test('turns AI training crawlers away', async ({ request }) => {
    const body = await (await request.get('/robots.txt')).text()

    // The group that lists GPTBot must end with a blanket Disallow
    const group = body
      .split(/\n\s*\n/)
      .find((block) => /^User-agent: GPTBot$/m.test(block))

    expect(group).toBeDefined()
    expect(group).toMatch(/^Disallow: \/$/m)
  })

  test('names the sitemap', async ({ request }) => {
    const body = await (await request.get('/robots.txt')).text()

    expect(body).toMatch(/^Sitemap: https:\/\/nrako\.com\/sitemap\.xml$/m)
  })
})

test.describe('sitemap.xml', () => {
  test('lists the pages of the site at their canonical addresses', async ({
    request,
  }) => {
    const response = await request.get('/sitemap.xml')

    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('xml')
    const body = await response.text()
    expect(body).toContain('<loc>https://nrako.com/</loc>')
    expect(body).toContain('<loc>https://nrako.com/posts</loc>')
    expect(body).toContain('<loc>https://nrako.com/feed</loc>')
  })
})

test.describe('canonical addresses', () => {
  for (const path of ['/posts', '/feed']) {
    test(`${path} declares itself canonical`, async ({ page }) => {
      await page.goto(path)
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `https://nrako.com${path}`,
      )
    })
  }
})
