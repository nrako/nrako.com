import { decompress } from 'livecodes'

import { AUTHOR_ID_PREFIX, SITE_IDS } from '../../src/lib/ids'
import { expect, test, type Page, skipWithoutFixturePosts } from './fixtures'

// The tests about posts only apply once a post is published. Call this after
// loading /posts.
async function skipWithoutPosts(page: Page) {
  test.skip(
    (await page.getByRole('article').count()) === 0,
    'no post is published',
  )
}

test.describe('Posts listing', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/posts')
  })

  test('has correct page title', async ({ page }) => {
    await expect(page).toHaveTitle('Posts | nrako.com')
  })

  test('says so when nothing is published', async ({ page }) => {
    test.skip(
      (await page.getByRole('article').count()) > 0,
      'a post is published',
    )

    await expect(page.getByText('No posts yet.')).toBeVisible()
  })

  test('displays post cards with titles', async ({ page }) => {
    await skipWithoutPosts(page)

    const articles = page.getByRole('article')

    await expect(articles.first()).toBeVisible()
    await expect(articles.first().getByRole('heading')).toBeVisible()
  })

  test('post cards are links to individual posts', async ({ page }) => {
    await skipWithoutPosts(page)

    const firstPostLink = page.locator('.post-entry').first()

    await expect(firstPostLink).toHaveAttribute('href', /^\/posts\//)
  })

  test('clicking a post navigates to the post page', async ({ page }) => {
    await skipWithoutPosts(page)

    const firstPost = page.getByRole('article').first()
    const postTitle = await firstPost.getByRole('heading').textContent()

    await firstPost.click()

    await expect(page).toHaveURL(/\/posts\//)
    await expect(page.getByRole('heading', { name: postTitle! })).toBeVisible()
  })
})

test.describe('Unlisted posts', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  for (const listing of ['/', '/posts']) {
    test(`${listing} lists the other posts and not an unlisted one`, async ({
      page,
    }) => {
      await page.goto(listing)

      await expect(page.getByRole('article').getByRole('heading')).toHaveText([
        'Fixture post',
        'Fixture short post',
      ])
      await expect(
        page.locator('a[href*="fixture-unlisted-post"]'),
      ).toHaveCount(0)
    })
  }

  test('an unlisted post is reached by its address', async ({ page }) => {
    const response = await page.goto('/posts/fixture-unlisted-post')

    expect(response?.status()).toBe(200)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Fixture unlisted post' }),
    ).toBeVisible()
    await expect(page.locator('.post-content')).toContainText(
      'no listing or feed shows it',
    )
  })

  test('a snippet of an unlisted post has its page', async ({ page }) => {
    await page.goto('/posts/fixture-unlisted-post')
    await page
      .locator('#ex-unlisted')
      .getByRole('link', { name: 'On a page of its own' })
      .click()

    await expect(page).toHaveURL(
      /\/posts\/fixture-unlisted-post\/snippets\/ex-unlisted$/,
    )
    await expect(page.locator('body')).toHaveText('Reached by its address.', {
      useInnerText: true,
    })
  })
})

test.describe('Individual post', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/posts')
    await skipWithoutPosts(page)

    // Navigate to first post
    await page.getByRole('article').first().click()
  })

  test('displays post content', async ({ page }) => {
    // Post should have a main heading
    const mainContent = page.getByRole('main')
    await expect(mainContent.getByRole('heading').first()).toBeVisible()

    // Post should have article content
    await expect(page.locator('.post-content')).toBeVisible()
  })

  test('displays post metadata', async ({ page }) => {
    // Says when it was posted, or last edited once it has been
    await expect(page.locator('.post-meta')).toContainText(
      /(Posted|Last edited) \w+ \d{1,2}, \d{4}/,
    )

    // Should have reading time
    await expect(page.getByText(/min read|Less than a minute/)).toBeVisible()
  })

  test("an author's name opens a dialog of their details", async ({ page }) => {
    await expect(page.locator('.post-content')).toBeVisible()
    const button = page.locator('.post-authors button[popovertarget]').first()
    test.skip((await button.count()) === 0, 'the post names no author')

    const name = (await button.textContent()) ?? ''
    const details = page.getByRole('dialog', { name })
    await expect(details).toBeHidden()
    await button.click()
    await expect(details).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
  })

  test("declares itself canonical, on the site's origin", async ({ page }) => {
    const path = new URL(page.url()).pathname

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://nrako.com${path}`,
    )
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
  })

  test('says it is a BlogPosting in schema.org, at its address', async ({
    page,
  }) => {
    const path = new URL(page.url()).pathname
    const text = await page
      .locator('script[type="application/ld+json"]')
      .textContent()
    const posting = JSON.parse(text ?? '{}')['@graph'][0]

    expect(posting['@type']).toBe('BlogPosting')
    expect(posting.url).toBe(`https://nrako.com${path}`)
    expect(posting.headline).toBe(
      (await page.locator('h1').first().textContent())?.trim(),
    )
  })
})

test.describe('Links a post declares', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  // Fixture posts have no version history: it is looked up under posts/
  test('a post without history is canonical and cites no version', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://nrako.com/posts/fixture-post',
    )
    await expect(page.locator('link[rel="cite-as"]')).toHaveCount(0)
    await expect(page.locator('link[rel$="-version"]')).toHaveCount(0)
    await expect(page.locator('link[rel="version-history"]')).toHaveCount(0)
  })

  test('a post is described by its own description, where it is shared too', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    const description = 'A test fixture that stands in for a post.'

    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      description,
    )
    await expect(
      page.locator('meta[property="og:description"]'),
    ).toHaveAttribute('content', description)
  })

  test('a post is shared as an article: its title, address, site and date', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    const og = (property: string) =>
      page.locator(`meta[property="${property}"]`)

    // The title alone: the site's name has its own property
    await expect(og('og:title')).toHaveAttribute('content', 'Fixture post')
    await expect(og('og:type')).toHaveAttribute('content', 'article')
    await expect(og('og:url')).toHaveAttribute(
      'content',
      'https://nrako.com/posts/fixture-post',
    )
    await expect(og('og:site_name')).toHaveAttribute('content', 'nrako')
    await expect(og('article:published_time')).toHaveAttribute(
      'content',
      '2026-01-20T00:00:00.000Z',
    )
    // Fixture posts have no history: never edited
    await expect(og('article:modified_time')).toHaveCount(0)
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary',
    )
  })

  test('a snippet page without history is canonical and cites no version', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-unlisted-post/snippets/ex-unlisted')

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://nrako.com/posts/fixture-unlisted-post/snippets/ex-unlisted',
    )
    await expect(page.locator('link[rel="cite-as"]')).toHaveCount(0)

    // Shared as a page of the site, at its canonical address
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute(
      'content',
      'website',
    )
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://nrako.com/posts/fixture-unlisted-post/snippets/ex-unlisted',
    )
  })
})

test.describe('Post versions', () => {
  test('the date of the header opens the version history', async ({ page }) => {
    await page.goto('/posts')
    await skipWithoutPosts(page)

    await page.getByRole('article').first().click()
    await expect(page.locator('.post-content')).toBeVisible()

    // Version history is read from the commits of origin/main.
    const versionLinks = page.locator('.post-versions-entry a')
    const versions = await versionLinks.count()
    test.skip(versions === 0, 'no version history')

    // A post never edited says when it was posted, an edited one when it was
    // last, and the button's name says what it opens
    const button = page.getByRole('button', { name: /version history$/i })
    await expect(button).toHaveAccessibleName(
      versions === 1
        ? /^Posted \w+ \d{1,2}, \d{4}(, draft)?, version history$/
        : /^Last edited \w+ \d{1,2}, \d{4}(, draft)?, version history$/,
    )

    const list = page.getByRole('dialog', { name: 'Version history' })
    await expect(list).toBeHidden()
    await button.click()
    await expect(list).toBeVisible()
    await expect(list.locator('li').last()).toContainText('Committed')

    // The date of an edited post is the one of its latest version in the list
    if (versions > 1) {
      const edited = await list.locator('li time').first().textContent()
      await expect(button).toContainText(`Last edited ${edited}`)
    }
  })

  test('an older version is served as its own page', async ({ page }) => {
    await page.goto('/posts')
    await skipWithoutPosts(page)

    await page.getByRole('article').first().click()
    await expect(page.locator('.post-content')).toBeVisible()

    // Version history is read from the commits of origin/main.
    const versionLinks = page.locator('.post-versions-entry a')
    test.skip((await versionLinks.count()) < 2, 'no version history')

    const oldestHref = await versionLinks.last().getAttribute('href')
    expect(oldestHref).toMatch(/^\/posts\/[^/]+\/[0-9a-f]{7}$/)
    const postPath = oldestHref!.replace(/\/[^/]+$/, '')

    await page.goto(oldestHref!)

    await expect(page.getByText('You are looking at version')).toBeVisible()
    await expect(
      page.locator(
        '#versions-popover li[aria-current="true"] .post-versions-entry a',
      ),
    ).toHaveAttribute('href', oldestHref!)
    await expect(page.locator('.post-content')).toBeVisible()
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://nrako.com${postPath}`,
    )
    await expect(page.locator('link[rel="cite-as"]')).toHaveAttribute(
      'href',
      `https://nrako.com${oldestHref}`,
    )
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex',
    )

    // Shared as the post it is a version of, an article of its own date
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      `https://nrako.com${postPath}`,
    )
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute(
      'content',
      'article',
    )
    // The oldest version is the post as it was posted
    await expect(
      page.locator('meta[property="article:modified_time"]'),
    ).toHaveCount(0)
  })

  test('the latest version leads to the post, which cites it', async ({
    page,
  }) => {
    await page.goto('/posts')
    await skipWithoutPosts(page)

    await page.getByRole('article').first().click()
    await expect(page.locator('.post-content')).toBeVisible()
    const postPath = new URL(page.url()).pathname

    const versionLinks = page.locator('.post-versions-entry a')
    test.skip((await versionLinks.count()) < 2, 'no version history')

    // The list says which version the page shows, here the latest
    const shown = page.locator('#versions-popover li[aria-current="true"]')
    await expect(shown).toHaveCount(1)
    await expect(shown).toContainText('Latest version, shown here')

    // Each version also links to its commit and its source, by the full SHA
    const references = page.locator('#versions-popover .version-references')
    await expect(references).toHaveCount(await versionLinks.count())
    await expect(references.first().locator('a').first()).toHaveAttribute(
      'href',
      /\/commit\/[0-9a-f]{40}$/,
    )
    await expect(references.first().locator('a').last()).toHaveAttribute(
      'href',
      /\/blob\/[0-9a-f]{40}\/posts\/[^?]+\.md\?code=true$/,
    )

    // The newest entry links to its permalink, as the others do
    const latestHref = await versionLinks.first().getAttribute('href')
    expect(latestHref).toMatch(/^\/posts\/[^/]+\/[0-9a-f]{7}$/)
    await expect(page.locator('link[rel="cite-as"]')).toHaveAttribute(
      'href',
      `https://nrako.com${latestHref}`,
    )

    // It leads to the post, for now: the next version makes it a page again
    const response = await page.request.get(latestHref!, { maxRedirects: 0 })
    expect(response.status()).toBe(302)
    expect(response.headers().location).toBe(postPath)

    // The browser keeps the fragment, where a text fragment is
    await page.goto(`${latestHref}#versions-button`)
    await expect(page).toHaveURL(new RegExp(`${postPath}#versions-button$`))
    await expect(page.locator('.version-notice')).toHaveCount(0)
  })
})

test.describe('Citations', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  test('the references list the cited works, sorted by name', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    const references = page.locator('.post-content .references')

    await expect(
      references.getByRole('heading', { name: 'References' }),
    ).toBeVisible()
    await expect(references.getByRole('listitem')).toHaveText([
      /^Fixture, A\. \(2020\)\. A Book That Stands In for a Book/,
      /^Sample, B\., Fixture, A\., & Stub, C\. \(2019\)/,
    ])
  })

  test('a citation leads to its entry in the references', async ({ page }) => {
    await page.goto('/posts/fixture-post')

    await page.getByRole('link', { name: 'Fixture (2020)' }).click()

    await expect(page).toHaveURL(/#cite-fixture2020$/)
    await expect(page.locator('#cite-fixture2020')).toBeInViewport()
  })

  test('a citation is underlined with dots, a link that leaves the page with a line', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    await expect(page.getByRole('link', { name: 'Fixture (2020)' })).toHaveCSS(
      'text-decoration-style',
      'dotted',
    )
    await expect(
      page.getByRole('link', { name: 'https://example.com/an-article' }),
    ).toHaveCSS('text-decoration-style', 'solid')
  })

  test('a key the bibliography does not hold stays in the text', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    await expect(page.locator('.post-content')).toContainText(
      'as @missing2021, stays in the text',
    )
  })

  test('an @ is text in a post without a bibliography', async ({ page }) => {
    await page.goto('/posts/fixture-short-post')

    await expect(page.locator('.post-content')).toContainText(
      '@someone, [@a-note].',
    )
    await expect(page.locator('.references')).toHaveCount(0)
  })
})

test.describe('Markup', () => {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`a key and a highlight are in the text's colour in ${colorScheme} mode`, async ({
      page,
    }) => {
      skipWithoutFixturePosts()
      await page.emulateMedia({ colorScheme })
      await page.goto('/posts/fixture-post')

      const textColour = await page
        .locator('.post-content p')
        .first()
        .evaluate((paragraph) => getComputedStyle(paragraph).color)

      await expect(page.locator('.post-content kbd')).toHaveCSS(
        'color',
        textColour,
      )

      const highlight = page.locator('.post-content mark')

      await expect(highlight).toHaveCSS('color', textColour)
      // Not the browser's own yellow
      await expect(highlight).not.toHaveCSS(
        'background-color',
        'rgb(255, 255, 0)',
      )
    })
  }
})

test.describe('Snippets', () => {
  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    await page.goto('/posts/fixture-post')
  })

  test("a snippet's CSS styles its demo and nothing else", async ({ page }) => {
    const content = page.locator('.post-content')

    await expect(content.locator('.snippet-demo .secret')).toHaveCSS(
      'opacity',
      '0',
    )
    await expect(
      content.locator('.secret').filter({ hasText: 'the same class' }),
    ).toHaveCSS('opacity', '1')
  })

  test("a snippet's demo is text of the page, not a frame", async ({
    page,
  }) => {
    const snippet = page.locator('#ex-fixture')

    await expect(snippet.locator('iframe')).toHaveCount(0)
    await expect(snippet.locator('.snippet-demo')).toHaveText('Seen, unseen.')
    // The demo, then its two sources, each under the name of its language
    await expect(snippet.locator('pre.shiki')).toHaveCount(2)
    await expect(snippet.locator('.snippet-language')).toHaveText([
      'HTML',
      'CSS',
    ])
  })

  test('a snippet is numbered, and a reference leads to it', async ({
    page,
  }) => {
    await expect(page.locator('#ex-fixture figcaption p').first()).toHaveText(
      /^Example\s1: A fixture snippet$/,
    )

    await page.getByRole('link', { name: /^Example\s1$/ }).click()

    await expect(page).toHaveURL(/#ex-fixture$/)
    await expect(page.locator('#ex-fixture')).toBeInViewport()
  })

  test('the ids of the site on a post are the ones a label is checked against', async ({
    page,
  }) => {
    const ids = await page
      .locator('[id]')
      .evaluateAll((elements) =>
        elements
          .filter(
            (element) => !element.closest('.post-content, astro-dev-toolbar'),
          )
          .map((element) => element.id),
      )
    expect(ids).toContain('theme-toggle-button')
    expect(
      ids.filter(
        (id) => !SITE_IDS.includes(id) && !id.startsWith(AUTHOR_ID_PREFIX),
      ),
    ).toEqual([])
  })

  test("a snippet's caption shows a link to it", async ({ page, isMobile }) => {
    const caption = page.locator('#ex-fixture figcaption')
    const sign = caption.locator('.anchorsign')

    if (isMobile) {
      // Without a pointer it is always there, after the caption
      await expect(sign).toHaveCSS('opacity', '1')
      await sign.tap()
    } else {
      await expect(sign).toHaveCSS('opacity', '0')
      await caption.hover()
      await expect(sign).toHaveCSS('opacity', '1')
      // The # is drawn in the margin, where the link has no box to click
      await caption.click({ position: { x: -13, y: 8 }, force: true })
    }
    await expect(page).toHaveURL(/#ex-fixture$/)
  })
})

test.describe('Snippet scripts', () => {
  // A snippet's script runs wherever its demo is set
  for (const address of [
    '/posts/fixture-post',
    '/posts/fixture-post/snippets/ex-script',
  ]) {
    test(`a snippet's script runs in its demo on ${address}`, async ({
      page,
    }) => {
      skipWithoutFixturePosts()
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))

      await page.goto(address)

      const pressed = page.locator('#fixture-pressed')
      await expect(pressed).toHaveText('0')

      await page.getByRole('button', { name: 'Press' }).click()
      await page.getByRole('button', { name: 'Press' }).click()

      await expect(pressed).toHaveText('2')
      expect(errors).toEqual([])
    })
  }
})

test.describe('Snippet consoles', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  test("in a post, a snippet's console holds what the post says it writes", async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post')

    // As written, and never what the script writes
    await expect(page.locator('#ex-console .snippet-console')).toHaveText(
      'written by hand, <not> run',
    )
    await expect(page.locator('#ex-console pre.shiki')).toHaveCount(1)
    await expect(page.locator('#ex-console .snippet-language')).toHaveText([
      'JavaScript',
    ])

    // After the script that writes to it, and a script alone shows no demo
    const script = await page.locator('#ex-console pre.shiki').boundingBox()
    const written = await page
      .locator('#ex-console .snippet-console')
      .boundingBox()
    expect(written!.y).toBeGreaterThanOrEqual(script!.y + script!.height)
    await expect(page.locator('#ex-console .snippet-demo')).toBeHidden()
  })

  test("on its page, a snippet's console holds what its script writes", async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-console')

    const written = page.locator('.snippet-console')
    await expect(written).toHaveText('counted 2\n{"of":"an object"}\n')
    await expect(written.locator('[data-level="warn"]')).toHaveText(
      '{"of":"an object"}\n',
    )
    // The console's text is all the text of the page
    await expect(page.locator('body')).toHaveText(
      /^counted 2\s+\{"of":"an object"\}\s*$/,
      { useInnerText: true },
    )
  })

  test('an edited script writes to the console again', async ({ page }) => {
    await page.goto('/posts/fixture-post/snippets/ex-console?source')

    const written = page.locator('.snippet-console')
    await expect(written).toHaveText('counted 2\n{"of":"an object"}\n')

    await page.getByLabel('JavaScript').fill("console.log('edited', 2 + 2)")

    // What was written before is gone with the demo that wrote it
    await expect(written).toHaveText('edited 4\n')
    // The console block is not a source: it has no field
    await expect(page.locator('.snippet-pane')).toHaveCount(1)
  })

  test('the console is the foot of the page, under the sources', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-console?source')

    const pane = await page.locator('.snippet-pane').boundingBox()
    const written = await page.locator('.snippet-console').boundingBox()
    expect(written!.y).toBeGreaterThanOrEqual(pane!.y + pane!.height)
    // As wide as the bench, whatever the number of panes above it
    const bench = await page.locator('.snippet-editor').boundingBox()
    expect(Math.round(written!.width)).toBe(Math.round(bench!.width))
  })

  test('the playground of a snippet with a console opens with its console', async ({
    page,
  }) => {
    // What the link asks of the playground, read back from its fragment
    const tools = async (label: string) => {
      await page.goto(`/posts/fixture-post/snippets/${label}?source`)
      const link = page.locator('.snippet-continue')
      await expect(link).toHaveAttribute('href', /#config=code/)

      const address = new URL((await link.getAttribute('href'))!)
      const config = new URLSearchParams(address.hash.slice(1)).get('config')!
      return JSON.parse(decompress(config.slice('code/'.length))!).tools
    }

    expect(await tools('ex-console')).toEqual({
      active: 'console',
      status: 'open',
    })
    expect(await tools('ex-script')).toBeUndefined()
  })
})

test.describe('Snippet sources', () => {
  test('long sources are tabs that show one source at a time', async ({
    page,
  }) => {
    skipWithoutFixturePosts()
    await page.goto('/posts/fixture-post')

    const snippet = page.locator('#ex-script')
    const sources = snippet.locator('.snippet-source')
    const tab = (name: string) =>
      snippet.locator('.snippet-tablist label', { hasText: name })

    await expect(snippet.locator('.snippet-tablist label')).toHaveText([
      'HTML',
      'CSS',
      'JavaScript',
    ])
    await expect(sources.nth(0)).toBeVisible()
    await expect(sources.nth(1)).toBeHidden()
    await expect(sources.nth(2)).toBeHidden()

    await tab('CSS').click()

    await expect(sources.nth(0)).toBeHidden()
    await expect(sources.nth(1)).toBeVisible()
    await expect(sources.nth(2)).toBeHidden()

    await tab('JavaScript').click()

    await expect(sources.nth(1)).toBeHidden()
    await expect(sources.nth(2)).toBeVisible()
  })

  test('short sources are one under the other, without tabs', async ({
    page,
  }) => {
    skipWithoutFixturePosts()
    await page.goto('/posts/fixture-post')

    const snippet = page.locator('#ex-fixture')

    await expect(snippet.locator('.snippet-tablist')).toHaveCount(0)
    await expect(snippet.locator('.snippet-source').nth(0)).toBeVisible()
    await expect(snippet.locator('.snippet-source').nth(1)).toBeVisible()
  })
})

test.describe('Snippet pages', () => {
  test.beforeEach(() => {
    skipWithoutFixturePosts()
  })

  test('a snippet with a label links to a page that shows its demo alone', async ({
    page,
  }) => {
    const failed: string[] = []
    page.on('response', (response) => {
      if (response.status() >= 400) failed.push(response.url())
    })

    await page.goto('/posts/fixture-post')
    await page
      .locator('#ex-fixture')
      .getByRole('link', { name: 'On a page of its own' })
      .click()

    await expect(page).toHaveURL(/\/posts\/fixture-post\/snippets\/ex-fixture$/)
    // The demo's text is all the text of the page: no source, no site chrome
    await expect(page.locator('body')).toHaveText('Seen, unseen.', {
      useInnerText: true,
    })
    await expect(page.locator('header, footer')).toHaveCount(0)
    await expect(page.locator('.secret')).toHaveCSS('opacity', '0')
    expect(failed).toEqual([])
  })

  test("a snippet's sources are not in the document until asked for", async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture')

    // Not hidden: absent. They wait in a <template>, outside the document.
    await expect(page.locator('pre, textarea')).toHaveCount(0)
    expect(await page.evaluate(() => document.body.textContent)).not.toContain(
      '<p>Seen',
    )
    expect(
      await page.evaluate(
        () =>
          (
            document.getElementById('snippet-editor') as HTMLTemplateElement
          ).content.querySelectorAll('textarea').length,
      ),
    ).toBe(2)
  })

  test("a snippet's page shows its sources when its address asks for them", async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture')

    const fields = page.locator('.snippet-editor textarea')
    await expect(fields).toHaveCount(0)

    await page.getByRole('link', { name: 'Show and edit the sources' }).click()

    await expect(page).toHaveURL(/\/snippets\/ex-fixture\?source$/)
    // Each source as typed, in a field named after its language
    await expect(page.getByLabel('HTML')).toHaveValue(
      '<p>Seen, <span class="secret">unseen</span>.</p>',
    )
    await expect(page.getByLabel('CSS')).toHaveValue(
      '.secret {\n  opacity: 0;\n}',
    )
    await expect(fields).toHaveCount(2)

    await page.getByRole('link', { name: 'Hide the sources' }).click()

    await expect(page).toHaveURL(/\/snippets\/ex-fixture$/)
    await expect(fields).toHaveCount(0)
  })

  test("a snippet's sources are edited from its post", async ({ page }) => {
    await page.goto('/posts/fixture-post')

    await page
      .locator('#ex-fixture')
      .getByRole('link', { name: 'Edit its sources' })
      .click()

    await expect(page).toHaveURL(
      /\/posts\/fixture-post\/snippets\/ex-fixture\?source$/,
    )
    await expect(page.getByLabel('HTML')).toBeVisible()
  })

  test('editing a source draws the demo again', async ({ page }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture?source')

    const demo = page.locator('.snippet-preview')
    await expect(demo.locator('.secret')).toHaveCSS('opacity', '0')

    await page.getByLabel('CSS').fill('.secret {\n  opacity: 0.5;\n}')
    await expect(demo.locator('.secret')).toHaveCSS('opacity', '0.5')

    await page.getByLabel('HTML').fill('<p class="secret">Changed.</p>')
    await expect(demo).toHaveText('Changed.', { useInnerText: true })
    // The edited CSS still applies to the edited HTML
    await expect(demo.locator('.secret')).toHaveCSS('opacity', '0.5')
  })

  test('a field is coloured as its source is in the post', async ({ page }) => {
    // The colour of each token, in the order written
    const colours = (spans: SVGElement[] | HTMLElement[]) =>
      spans
        .filter((span) => span.textContent?.trim())
        .map((span) => getComputedStyle(span).color)

    await page.goto('/posts/fixture-post')
    const inPost = await page
      .locator('#ex-script .snippet-source')
      .last()
      .locator('pre.shiki span[style]')
      .evaluateAll(colours)
    expect(new Set(inPost).size).toBeGreaterThan(2)

    await page.goto('/posts/fixture-post/snippets/ex-script?source')
    const field = page.getByLabel('JavaScript')
    const drawing = page
      .locator('.snippet-field', { has: field })
      .locator('.snippet-highlight')

    await expect(drawing.locator('span[style]').first()).toBeAttached()
    expect(await drawing.locator('span[style]').evaluateAll(colours)).toEqual(
      inPost,
    )
    // The drawing is what is read: the field's own text is not drawn, and
    // the drawing is not there for who does not see it
    await expect(field).toHaveCSS('color', 'rgba(0, 0, 0, 0)')
    await expect(drawing).toHaveAttribute('aria-hidden', 'true')
    // A selection still shows, under the drawing
    expect(
      await field.evaluate(
        (field) => getComputedStyle(field, '::selection').backgroundColor,
      ),
    ).not.toBe('rgba(0, 0, 0, 0)')
  })

  test('the colours of a field follow what is typed and how it scrolls', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-script?source')
    const field = page.getByLabel('JavaScript')
    const drawing = page
      .locator('.snippet-field', { has: field })
      .locator('.snippet-highlight')
    await expect(drawing.locator('span[style]').first()).toBeAttached()

    const typed = Array.from(
      { length: 80 },
      (_, line) => `const line${line} = ${line} // ${'far '.repeat(40)}`,
    ).join('\n')
    await field.fill(typed)
    await expect(drawing).toHaveText(typed.replaceAll('\n', ''))

    // Scrolled, the drawing has moved by as much as the field's text
    await field.evaluate((field: HTMLTextAreaElement) => {
      field.scrollTop = 300
      field.scrollLeft = 200
    })
    await expect(drawing.locator('code')).toHaveCSS(
      'transform',
      'matrix(1, 0, 0, 1, -200, -300)',
    )
  })

  test('the page loads and is edited before the highlighter arrives', async ({
    page,
  }) => {
    // The highlighter is held back until the test lets it through
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(/snippetHighlight/, async (route) => {
      await held
      await route.continue()
    })

    // The load of the page does not wait for it
    await page.goto('/posts/fixture-post/snippets/ex-script?source')
    const field = page.getByLabel('JavaScript')
    await expect(field).toBeVisible()
    await expect(page.locator('.snippet-highlight')).toHaveCount(0)
    // The field shows its own text meanwhile, and takes what is typed
    await expect(field).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)')
    await field.fill('const early = true')

    release()

    const drawing = page
      .locator('.snippet-field', { has: field })
      .locator('.snippet-highlight')
    await expect(drawing).toHaveText('const early = true')
    await expect(field).toHaveCSS('color', 'rgba(0, 0, 0, 0)')
  })

  test('the highlighter is only fetched with the sources', async ({ page }) => {
    const scripts: string[] = []
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script') {
        scripts.push(response.url())
      }
    })

    await page.goto('/posts/fixture-post/snippets/ex-script')
    await expect(page.locator('#fixture-press')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const without = scripts.length

    await page.goto('/posts/fixture-post/snippets/ex-script?source')
    await expect(page.locator('.snippet-highlight').first()).toBeAttached()
    expect(scripts.length - without).toBeGreaterThan(without)
  })

  test('an edited script runs in the demo', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const script = page.getByLabel('JavaScript')
    await script.fill((await script.inputValue()).replace('+ 1', '+ 5'))

    const pressed = page.locator('#fixture-pressed')
    await expect(async () => {
      await page.getByRole('button', { name: 'Press' }).click()
      expect(Number(await pressed.textContent()) % 5).toBe(0)
      expect(Number(await pressed.textContent())).toBeGreaterThan(0)
    }).toPass()
    expect(errors).toEqual([])
  })

  test('a script that does not parse leaves the demo working, and is marked', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const script = page.getByLabel('JavaScript')
    const pane = page.locator('.snippet-pane', { has: script })
    const pressed = page.locator('#fixture-pressed')
    const written = await script.inputValue()

    // A line that is not finished
    await script.fill(`${written}\nlet = ;`)

    await expect(pane).toHaveAttribute('data-error', '')
    await expect(script).toHaveAttribute('aria-invalid', 'true')
    await expect(script).toHaveAttribute('title', /\S/)
    // The demo keeps the script as it last parsed
    await page.getByRole('button', { name: 'Press' }).click()
    await expect(pressed).toHaveText('1')

    // The rest is still drawn again while the script waits to be finished
    await page
      .getByLabel('HTML')
      .fill(
        '<button id="fixture-press">Push</button>\n<output id="fixture-pressed">0</output>',
      )
    await page.getByRole('button', { name: 'Push' }).click()
    await expect(pressed).toHaveText('1')
    await expect(pane).toHaveAttribute('data-error', '')

    await script.fill(written.replace('+ 1', '+ 5'))

    await expect(script).toHaveAttribute('aria-invalid', 'false')
    await expect(async () => {
      await page.getByRole('button', { name: 'Push' }).click()
      expect(Number(await pressed.textContent()) % 5).toBe(0)
      expect(Number(await pressed.textContent())).toBeGreaterThan(0)
    }).toPass()
  })

  test('a script that fails as it runs is marked with the reason', async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const script = page.getByLabel('JavaScript')
    await expect(script).toHaveAttribute('aria-invalid', 'false')

    await script.fill('throw new Error("on purpose")')

    await expect(script).toHaveAttribute('aria-invalid', 'true')
    await expect(script).toHaveAttribute('title', /on purpose/)
    await expect(
      page.locator('.snippet-pane', { has: script }),
    ).toHaveAttribute('data-error', '')
  })

  test('starting again gives the snippet as written', async ({ page }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture?source')

    await page.getByLabel('HTML').fill('<p>Changed.</p>')
    await expect(page.locator('.snippet-preview')).toHaveText('Changed.', {
      useInnerText: true,
    })

    await page
      .getByRole('link', { name: 'Start again from the snippet as written' })
      .click()

    await expect(page.locator('.snippet-preview')).toHaveText('Seen, unseen.', {
      useInnerText: true,
    })
    await expect(page.getByLabel('HTML')).toHaveValue(
      '<p>Seen, <span class="secret">unseen</span>.</p>',
    )
  })

  test('the sources are side by side when the window has room for them', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const panes = page.locator('.snippet-pane')
    await expect(panes).toHaveCount(3)
    const boxes = await panes.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect()),
    )
    // One line: each starts where the one before ends
    expect(boxes[0].top).toBe(boxes[1].top)
    expect(boxes[1].top).toBe(boxes[2].top)
    expect(boxes[1].left).toBeGreaterThan(boxes[0].right)
    expect(boxes[2].left).toBeGreaterThan(boxes[1].right)
  })

  test('the editor takes the width of a wide window', async ({ page }) => {
    await page.setViewportSize({ width: 2000, height: 1000 })
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    await expect(page.locator('.snippet-pane')).toHaveCount(3)
    const { left, right } = await page
      .locator('.snippet-page')
      .evaluate((element) => element.getBoundingClientRect())

    // From one margin of the window to the other, not the layout's column
    expect(left).toBeLessThan(60)
    expect(right).toBeGreaterThan(1940)
  })

  test('the sources take the height the demo leaves in the window', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/posts/fixture-post/snippets/ex-script?source')

    const field = page.getByLabel('JavaScript')
    await expect(field).toBeVisible()
    const { bottom, height } = await field.evaluate((element) =>
      element.getBoundingClientRect(),
    )

    // Down to the foot of the window, which the page does not run past
    expect(height).toBeGreaterThan(400)
    expect(bottom).toBeGreaterThan(740)
    expect(bottom).toBeLessThanOrEqual(800)
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
    ).toBeLessThanOrEqual(800)
  })

  test('the editor links to a playground that holds the sources as they stand', async ({
    page,
    baseURL,
  }) => {
    const elsewhere: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).origin !== new URL(baseURL!).origin) {
        elsewhere.push(request.url())
      }
    })
    const link = page.getByRole('link', { name: /^Continue in LiveCodes/ })

    await page.goto('/posts/fixture-post/snippets/ex-fixture')
    await expect(link).toBeHidden()

    await page.goto('/posts/fixture-post/snippets/ex-fixture?source', {
      waitUntil: 'networkidle',
    })
    // The sources are in the fragment, which is not sent to the playground
    await expect(link).toHaveAttribute(
      'href',
      /^https:\/\/livecodes\.io\/\?title=A\+fixture\+snippet#config=code(\/|%2F)/,
    )
    await expect(link).toHaveAttribute('target', '_blank')
    const asWritten = await link.getAttribute('href')
    // An icon, until a source is edited: it then says what it is for
    await expect(link.getByText('Continue in LiveCodes')).toBeHidden()

    await page.getByLabel('HTML').fill('<p>Changed.</p>')
    await expect(link).not.toHaveAttribute('href', asWritten!)
    await expect(link.getByText('Continue in LiveCodes')).toBeVisible()

    // And is an icon again once the source is as it was written
    await page
      .getByLabel('HTML')
      .fill('<p>Seen, <span class="secret">unseen</span>.</p>')
    await expect(link.getByText('Continue in LiveCodes')).toBeHidden()

    // Nothing is asked of the playground until the link is followed
    expect(elsewhere).toEqual([])
  })

  test("a snippet's page is not for search engines", async ({ page }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture')

    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex',
    )
  })

  test("a snippet's page leads back to the snippet in its post", async ({
    page,
  }) => {
    await page.goto('/posts/fixture-post/snippets/ex-fixture')

    await page
      .getByRole('link', { name: 'Back to the post: Fixture post' })
      .click()

    await expect(page).toHaveURL(/\/posts\/fixture-post#ex-fixture$/)
    await expect(page.locator('#ex-fixture')).toBeInViewport()
  })

  test('a snippet that does not exist is not found', async ({ page }) => {
    const response = await page.goto(
      '/posts/fixture-post/snippets/no-such-snippet',
    )

    expect(response?.status()).toBe(404)
  })
})

test.describe('Abbreviations', () => {
  test('an abbreviation is not underlined as a link is', async ({ page }) => {
    skipWithoutFixturePosts()
    await page.goto('/posts/fixture-post')

    const abbreviation = page.locator('.post-content abbr')

    await expect(abbreviation).toHaveAttribute(
      'title',
      'Markedly Structured Text',
    )
    await expect(abbreviation).toHaveCSS('text-decoration-line', 'none')
    await expect(abbreviation).toHaveCSS('cursor', 'help')
  })
})

test.describe('Not found', () => {
  test('unknown addresses get the 404 page', async ({ page }) => {
    const response = await page.goto('/this-page-does-not-exist')

    expect(response?.status()).toBe(404)
    await expect(
      page.getByRole('heading', { name: 'Page not found' }),
    ).toBeVisible()
  })

  test('the unpublished first post is gone', async ({ page }) => {
    const response = await page.goto('/posts/hello_web')

    expect(response?.status()).toBe(404)
  })
})

test('the listing is shared by its own title, at its address', async ({
  page,
}) => {
  await page.goto('/posts')

  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Posts',
  )
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    'content',
    'https://nrako.com/posts',
  )
})
