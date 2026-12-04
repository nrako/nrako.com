import { defaultOptions } from '../../src/lib/blogData'
import { accountUri } from '../../src/lib/standardSite'
import { expect, test, skipWithoutFixturePosts } from './fixtures'

const { publicationUri } = defaultOptions
const account = accountUri(publicationUri)

test('the endpoint answers with the address of the publication', async ({
  request,
}) => {
  const response = await request.get('/.well-known/site.standard.publication', {
    maxRedirects: 0,
  })

  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('text/plain; charset=utf-8')
  expect(await response.text()).toBe(publicationUri)
})

for (const path of ['/', '/posts', '/not-a-page']) {
  test(`${path} declares the publication and no document`, async ({
    request,
  }) => {
    const html = await (await request.get(path)).text()

    expect(html).toContain(
      `<link rel="site.standard.publication" href="${publicationUri}">`,
    )
    expect(html).not.toContain('site.standard.document')
    // The same in AT Tags: the account, and no record
    expect(html).toContain(`<meta name="at:me" content="${account}">`)
    expect(html).not.toContain('at:canonical')
    expect(html).not.toContain('at:alternate')
    expect(html).not.toContain('at:author')
  })
}

test.describe('Documents', () => {
  skipWithoutFixturePosts()

  test('the page of a listed post declares its document', async ({ page }) => {
    await page.goto('/posts/fixture-post')

    await expect(
      page.locator('head link[rel="site.standard.document"]'),
    ).toHaveAttribute('href', /\/site\.standard\.document\/3aaaaaaaaaaaa$/)
    await expect(
      page.locator('head link[rel="site.standard.publication"]'),
    ).toHaveAttribute('href', publicationUri)
  })

  test('the page of a listed post says the same in AT Tags', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    const contents = (name: string) =>
      page
        .locator(`head meta[name="${name}"]`)
        .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('content')))

    expect(await contents('at:canonical')).toEqual([
      expect.stringMatching(/\/site\.standard\.document\/3aaaaaaaaaaaa$/),
    ])
    expect(await contents('at:alternate')).toEqual([publicationUri])
    expect(await contents('at:author')).toEqual([account])
    expect(await contents('at:me')).toEqual([account])
  })

  for (const path of [
    '/posts/fixture-unlisted-post',
    '/posts/fixture-unlisted-post/snippets/ex-unlisted',
    '/posts/fixture-short-post',
  ]) {
    test(`${path} declares no document`, async ({ request }) => {
      const response = await request.get(path)

      expect(response.status()).toBe(200)
      const html = await response.text()
      expect(html).not.toContain('site.standard.document')
      expect(html).not.toContain('at:canonical')
      expect(html).not.toContain('at:alternate')
      expect(html).toContain(`<meta name="at:me" content="${account}">`)
    })
  }

  test('the page of a snippet declares no document', async ({ request }) => {
    const post = await (await request.get('/posts/fixture-post')).text()
    const snippet =
      /href="(?<path>\/posts\/fixture-post\/snippets\/[\w-]+)"/.exec(post)
        ?.groups?.path
    expect(snippet).toBeDefined()

    const html = await (await request.get(snippet ?? '')).text()
    expect(html).toContain('site.standard.publication')
    expect(html).not.toContain('site.standard.document')
  })
})
