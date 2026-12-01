import { expect, test } from '@playwright/test'

import { defaultOptions } from '../../src/lib/blogData'
import { skipWithoutFixturePosts } from './fixtures'

const { publicationUri } = defaultOptions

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

  for (const path of [
    '/posts/fixture-unlisted-post',
    '/posts/fixture-unlisted-post/snippets/ex-unlisted',
    '/posts/fixture-short-post',
  ]) {
    test(`${path} declares no document`, async ({ request }) => {
      const response = await request.get(path)

      expect(response.status()).toBe(200)
      expect(await response.text()).not.toContain('site.standard.document')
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
