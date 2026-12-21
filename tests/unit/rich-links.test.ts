import assert from 'node:assert/strict'
import { test } from 'node:test'

import { feedMarkdown } from '../../src/lib/feedMarkdown.ts'
import { feedContent } from '../../src/lib/feeds.ts'
import processor from '../../src/lib/processor.ts'
import {
  fetchText,
  initialsImage,
  initialsOf,
  pageKey,
  themeColours,
} from '../../src/lib/richLinks.ts'

const options = {
  highlighter: { themes: { light: 'github-light', dark: 'github-dark' } },
}

function webPage(head: string) {
  return `<!doctype html><html><head>${head}</head><body><p>A page</p></body></html>`
}

const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const documentUri = `at://${did}/site.standard.document/3maaaaaaaaaa2`
const publicationUri = `at://${did}/site.standard.publication/3mbbbbbbbbbb2`
const article = 'https://blog.example.com/an-article'
const icon = 'bafkreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

function publication(extra: Record<string, unknown> = {}) {
  return {
    $type: 'site.standard.publication',
    name: 'Acme Notes',
    url: 'https://blog.example.com',
    description: 'What Acme writes',
    icon: { $type: 'blob', ref: { $link: icon }, mimeType: 'image/png' },
    ...extra,
  }
}

function document(extra: Record<string, unknown> = {}) {
  return {
    $type: 'site.standard.document',
    site: publicationUri,
    path: '/an-article',
    title: 'An article',
    description: 'What the article says',
    publishedAt: '2026-11-24T21:25:57.000Z',
    ...extra,
  }
}

/** Where the card service is asked for a page */
function extract(page: string) {
  return `https://cardyb.bsky.app/v1/extract?url=${encodeURIComponent(page)}`
}

/** An image as the card service serves it */
function served(image: string) {
  return `https://cardyb.bsky.app/v1/image?url=${encodeURIComponent(image)}`
}

/** What the card service answers of a page */
function card({
  title = '',
  description = '',
  image = '',
  canonical,
  records = [],
}: {
  title?: string
  description?: string
  image?: string
  canonical?: string
  records?: [string, Record<string, unknown>][]
}) {
  return {
    error: '',
    likely_type: 'html',
    title,
    description,
    image,
    ...(canonical
      ? { at_tags: [{ name: 'at:canonical', uri: canonical }] }
      : {}),
    ...(records.length > 0
      ? {
          associated_refs: records.map(([uri]) => ({
            $type: 'com.atproto.repo.strongRef',
            cid: 'bafyreiaaaa',
            uri,
          })),
          associated_records: records.map(([, value]) => value),
        }
      : {}),
  }
}

function getRecord(uri: string) {
  const [, , repo, collection, rkey] = uri.split('/')
  return `https://slingshot.microcosm.blue/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo, collection, rkey })}`
}

function getProfile(actor: string) {
  return `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`
}

/** A web of cards, records, profiles and pages, and what is asked of it */
function sources({
  cards = {},
  records = {},
  wellKnown = {},
  profiles = {},
  pages = {},
  answers = {},
}: {
  /** What the card service answers, by page */
  cards?: Record<string, unknown>
  /** What Slingshot answers, by record */
  records?: Record<string, unknown>
  wellKnown?: Record<string, string>
  /** What Bluesky's AppView answers of an account, by its DID */
  profiles?: Record<string, unknown>
  /** The pages of X, and of a quote */
  pages?: Record<string, string>
  /** What any other address answers, by the start of the address */
  answers?: Record<string, unknown>
}) {
  const asked: string[] = []
  const json: Record<string, unknown> = {}
  for (const [page, answer] of Object.entries(cards)) {
    json[extract(page)] = answer
  }
  for (const [uri, value] of Object.entries(records)) {
    json[getRecord(uri)] = { uri, value }
  }
  for (const [actor, profile] of Object.entries(profiles)) {
    json[getProfile(actor)] = profile
  }
  return {
    asked,
    fetchPage: async (address: string) => {
      asked.push(address)
      if (!(address in pages)) throw new Error('it answered 404')
      return pages[address]
    },
    fetchJson: async (address: string) => {
      asked.push(address)
      if (address in json) return { status: 200, body: json[address] }
      const start = Object.keys(answers).find((key) => address.startsWith(key))
      return start
        ? { status: 200, body: answers[start] }
        : { status: 400, body: { error: 'InvalidRequest' } }
    },
    fetchText: async (address: string) => {
      asked.push(address)
      if (!(address in wellKnown)) throw new Error('it answered 404')
      return wellKnown[address]
    },
  }
}

async function render(markup: string, web: ReturnType<typeof sources>) {
  const { asked, ...readers } = web
  const rendered = await processor(markup, { ...options, ...readers })
  return { ...rendered, asked }
}

/** A page that declares its document, as the card service reads it */
function declaring(
  documentValue = document(),
  publicationValue: Record<string, unknown> = publication(),
) {
  return card({
    title: 'Not this one',
    canonical: documentUri,
    records: [
      [documentUri, documentValue],
      [publicationUri, publicationValue],
    ],
  })
}

const withRecords = () => sources({ cards: { [article]: declaring() } })

test('a link to a document has its publication icon and its card', async () => {
  const web = withRecords()
  const { html, messages } = await render(
    `Read [the article](${article}).`,
    web,
  )

  const image = `https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${icon}@jpeg`
  assert.ok(
    html.includes(
      `<span class="rich-link" data-source="standard-site" data-document="${documentUri}"><a href="${article}" rel="noopener"><span class="rich-link-lead"><img class="rich-link-icon" src="${image}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">the</span> article</a><template class="rich-link-card-template"><div class="rich-link-card-title">An article</div><div class="rich-link-card-description">What the article says</div><div class="rich-link-card-source"><img class="rich-link-card-icon" src="${image}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="rich-link-card-where"><span>Acme Notes</span><time datetime="2026-11-24T21:25:57.000Z">November 24, 2026</time></span></div></template></span>`,
    ),
    html,
  )
  // One question for the page, its document and its publication
  assert.deepEqual(web.asked, [extract(article)])
  assert.deepEqual(messages, {})
})

test('a link to a passage of a document has its card and keeps its fragment, and each page is asked for once', async () => {
  const web = sources({
    cards: { [article]: declaring(), [`${article}/`]: declaring() },
  })
  const passage = `${article}#:~:text=what%20it%20says`
  const { html } = await render(
    `[A passage](${passage}) of [the article](${article}/), [again](${article}#:~:text=what%20it%20says).`,
    web,
  )

  assert.equal(html.match(/data-source="standard-site"/g)?.length, 3)
  assert.ok(html.includes(`href="${passage}"`))
  assert.deepEqual(web.asked, [extract(article), extract(`${article}/`)])
})

test('a document at another address than the link gives its page’s Open Graph card', async () => {
  const { html } = await render(
    `[The article](${article}).`,
    sources({
      cards: { [article]: declaring(document({ path: '/another-article' })) },
    }),
  )

  assert.ok(html.includes('data-source="open-graph"'))
  assert.ok(
    html.includes('<div class="rich-link-card-title">Not this one</div>'),
  )
  assert.ok(!html.includes('rich-link-icon'))
  assert.ok(!html.includes('data-document'))
})

test('a publication without an icon is shown by an image of its initials, in the colours of its theme', async () => {
  const { html } = await render(
    `[The article](${article}).`,
    sources({
      cards: {
        [article]: declaring(
          document(),
          publication({
            icon: undefined,
            basicTheme: {
              $type: 'site.standard.theme.basic',
              accent: { r: 234, g: 179, b: 8 },
              accentForeground: { r: 24, g: 24, b: 27 },
            },
          }),
        ),
      },
    }),
  )

  const image = initialsImage('AN', { ground: '#eab308', ink: '#18181b' })
  assert.ok(
    html.includes(
      `<a href="${article}" rel="noopener"><span class="rich-link-lead"><img class="rich-link-icon" src="${image}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">The</span> article</a>`,
    ),
    html,
  )
  // The card shows the same image beside the publication's name
  assert.ok(html.includes(`<img class="rich-link-card-icon" src="${image}"`))
})

test('an image of initials draws them centred, in the theme’s colours or else in grey', () => {
  const svg = (address: string) =>
    decodeURIComponent(address.replace('data:image/svg+xml,', ''))

  const themed = svg(initialsImage('AN', { ground: '#eab308', ink: '#18181b' }))
  assert.match(themed, /<rect width="64" height="64" fill="#eab308"\/>/)
  assert.match(
    themed,
    /<text x="32" y="41\.36" fill="#18181b" [^>]*font-size="26" font-weight="600" text-anchor="middle">AN<\/text>/,
  )
  // One letter is drawn larger
  assert.match(svg(initialsImage('N')), /font-size="32"/)
  assert.match(svg(initialsImage('N')), /fill="#6b7280"/)
  // What is drawn is text, never markup
  assert.match(svg(initialsImage('<&')), />&lt;&amp;<\/text>/)
})

test('a theme gives its accent and the foreground it declares on it, or nothing', () => {
  assert.deepEqual(
    themeColours({
      accent: { r: 41, g: 41, b: 41 },
      accentForeground: { r: 240, g: 242, b: 242 },
    }),
    { ground: '#292929', ink: '#f0f2f2' },
  )
  assert.equal(themeColours({ accent: { r: 234, g: 179, b: 8 } }), undefined)
  assert.equal(
    themeColours({
      accent: { r: 300, g: 0, b: 0 },
      accentForeground: { r: 0, g: 0, b: 0 },
    }),
    undefined,
  )
  assert.equal(themeColours(undefined), undefined)
})

test('the root of a site has the card of the publication its page declares', async () => {
  const root = 'https://blog.example.com/'
  const web = sources({
    cards: {
      [root]: card({
        title: 'Home',
        records: [[publicationUri, publication()]],
      }),
    },
  })
  const { html, messages } = await render(`[Acme Notes](${root})`, web)

  assert.ok(html.includes('data-source="standard-site"'))
  assert.ok(html.includes('<div class="rich-link-card-title">Acme Notes</div>'))
  assert.ok(html.includes('<span>blog.example.com</span>'))
  assert.deepEqual(web.asked, [extract(root)])
  assert.deepEqual(messages, {})
})

test('the root of a site has the card of the publication its domain alone declares, read from Slingshot', async () => {
  const root = 'https://blog.example.com/'
  const wellKnown =
    'https://blog.example.com/.well-known/site.standard.publication'
  const web = sources({
    cards: { [root]: card({ title: 'Home' }) },
    records: { [publicationUri]: publication() },
    wellKnown: { [wellKnown]: `${publicationUri}\n` },
  })
  const { html, messages } = await render(`[Acme Notes](${root})`, web)

  assert.ok(html.includes('data-source="standard-site"'))
  assert.ok(html.includes('<div class="rich-link-card-title">Acme Notes</div>'))
  assert.deepEqual(web.asked, [
    extract(root),
    wellKnown,
    getRecord(publicationUri),
  ])
  assert.deepEqual(messages, {})
})

test('a page without a record has the card of its Open Graph tags, its image as its site serves it, asked for once the card opens', async () => {
  const page = 'https://news.example.com/a-story'
  const { html, messages } = await render(
    `[A story](${page})`,
    sources({
      cards: {
        [page]: card({
          title: 'A story & more',
          description: 'What happened',
          image: served('https://news.example.com/cards/a-story.png'),
        }),
      },
    }),
  )

  assert.ok(
    html.includes(
      `<span class="rich-link" data-source="open-graph"><a href="${page}" rel="noopener">A story</a><template class="rich-link-card-template"><img class="rich-link-card-image" src="https://news.example.com/cards/a-story.png" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="rich-link-card-title">A story &#x26; more</div><div class="rich-link-card-description">What happened</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>news.example.com</span></span></div></template></span>`,
    ),
    html,
  )
  assert.deepEqual(messages, {})
})

test('what another site says is set as text, never as markup', async () => {
  const page = 'https://news.example.com/a-story'
  const { html } = await render(
    `[A story](${page})`,
    sources({
      cards: {
        [page]: card({
          title: '<script>alert(1)</script>',
          image: served('javascript:alert(1)'),
        }),
      },
    }),
  )

  assert.ok(!html.includes('<script>alert'))
  assert.ok(html.includes('&#x3C;script>alert(1)&#x3C;/script>'))
  assert.ok(!html.includes('javascript:'))
})

test('PDF links stay intact without a card request or warning', async () => {
  const links = [
    'https://www.w3.org/2024/Talks/TPAC/breakouts/capture-prevention.pdf#page=13',
    'https://example.org/paper.pdf',
    'https://example.org/paper.PdF?download=1#page=2',
  ]
  const { html, messages, asked } = await render(
    links.map((url) => `[Paper](${url})`).join(' '),
    sources({}),
  )

  assert.deepEqual(asked, [])
  assert.deepEqual(messages, {})
  assert.ok(!html.includes('rich-link'))
  for (const url of links) {
    assert.ok(html.includes(`<a href="${url}" rel="noopener">Paper</a>`))
  }
})

test('a .pdf suffix in the query or fragment keeps the page’s card', async () => {
  const query = `${article}?file=paper.pdf`
  const { html, messages } = await render(
    `[Query](${query}) and [Fragment](${article}#paper.pdf)`,
    sources({
      cards: {
        [query]: card({ title: 'Query' }),
        [article]: card({ title: 'Fragment' }),
      },
    }),
  )

  assert.equal(html.match(/data-source="open-graph"/g)?.length, 2)
  assert.deepEqual(messages, {})
})

test('a page with neither a record nor a title keeps a plain link, without a warning', async () => {
  const page = 'https://www.example.org/plain'
  const { html, messages } = await render(
    `[Plain](${page})`,
    sources({ cards: { [page]: card({}) } }),
  )

  assert.ok(html.includes(`<a href="${page}" rel="noopener">Plain</a>`))
  assert.ok(!html.includes('rich-link'))
  assert.deepEqual(messages, {})
})

test('a page the card service cannot read keeps a plain link, with a warning', async () => {
  const page = 'https://down.example.com/'
  const failing = `https://failing.example.com/`
  const { html, messages } = await render(
    `[Down](${page}) and [failing](${failing})`,
    sources({ cards: { [failing]: { error: 'failed to fetch' } } }),
  )

  assert.ok(!html.includes('rich-link'))
  assert.deepEqual(messages, {
    warnings: [
      {
        property: 'link',
        message: `The card of "${page}" could not be read from Bluesky's card service: it answered 400`,
      },
      {
        property: 'link',
        message: `The card of "${failing}" could not be read from Bluesky's card service: failed to fetch`,
      },
    ],
  })
})

test('a publication its domain declares that cannot be read leaves the Open Graph card, with a warning', async () => {
  const root = 'https://blog.example.com/'
  const { html, messages } = await render(
    `[Acme Notes](${root})`,
    sources({
      cards: { [root]: card({ title: 'Home' }) },
      wellKnown: {
        'https://blog.example.com/.well-known/site.standard.publication':
          publicationUri,
      },
    }),
  )

  assert.ok(html.includes('data-source="open-graph"'))
  assert.deepEqual(messages.warnings, [
    {
      property: 'link',
      message: `The standard.site record of "${root}" could not be read: it answered 400`,
    },
  ])
})

test('the links of the site, of a quote and of a post of Bluesky are left as they are', async () => {
  const web = sources({
    cards: { [article]: declaring() },
    pages: { [article]: webPage('<title>An article</title>') },
  })
  await render(
    [
      '[Another post](https://nrako.com/posts/another) and [a section](#a-section).',
      `:::{linked-quote} ${article}#:~:text=A%20page`,
      `[the article](${article})`,
      ':::',
    ].join('\n\n'),
    web,
  )

  // The quote reads its page; nothing else is read
  assert.deepEqual(web.asked, [article])
})

test('an image that is a link has no card', async () => {
  const web = sources({ cards: { [article]: declaring() } })
  const { html } = await render(
    [
      `[![An image](/posts/an-image.jpg)](${article})`,
      `:::{image} /posts/an-image.jpg\n:target: ${article}\n:::`,
    ].join('\n\n'),
    web,
  )

  assert.ok(!html.includes('rich-link'), html)
  assert.deepEqual(web.asked, [])
})

test('nothing is read when the network is not read here', async () => {
  const { html } = await processor(`[The article](${article})`, options)

  assert.ok(!html.includes('rich-link'))
})

test('a feed keeps a rich link as a plain link', async () => {
  const { html } = await render(
    `Read [the article](${article}).`,
    withRecords(),
  )
  const content = feedContent(html, 'https://nrako.com/posts/a-post')

  assert.ok(
    content.includes(
      `Read <span class="rich-link" data-source="standard-site" data-document="${documentUri}"><a href="${article}" rel="noopener"><span class="rich-link-lead">the</span> article</a></span>.`,
    ),
    content,
  )
  assert.equal(feedMarkdown(content).trim(), `Read [the article](${article}).`)
})

test('two addresses of one page are compared without scheme, fragment or trailing slash', () => {
  assert.equal(pageKey('https://Example.com/a/#:~:text=x'), 'example.com/a')
  assert.equal(pageKey('http://example.com/a'), 'example.com/a')
  assert.equal(pageKey('https://example.com/'), 'example.com')
  assert.equal(pageKey('https://example.com/a?b=c'), 'example.com/a?b=c')
  assert.equal(pageKey('mailto:someone@example.com'), undefined)
})

test('the initials of a name are those of its first two words', () => {
  assert.equal(initialsOf('AT Protocol'), 'AP')
  assert.equal(initialsOf('The Tropopause'), 'TT')
  assert.equal(initialsOf('nrako'), 'N')
  assert.equal(initialsOf('“Quoted” name'), 'QN')
})

const account = 'https://bsky.app/profile/someone.example.com'
const accountDid = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'
const profileUri = `at://${accountDid}/app.bsky.actor.profile/self`
const someone = {
  did: accountDid,
  handle: 'someone.example.com',
  displayName: 'Some One',
  description: 'Writes things\nand more things',
  avatar: `https://cdn.bsky.app/img/avatar/plain/${accountDid}/${icon}`,
  banner: `https://cdn.bsky.app/img/banner/plain/${accountDid}/${icon}`,
  followersCount: 30531,
  followsCount: 1167,
  postsCount: 1,
  labels: [],
}

/** The page of an account on bsky.app, as the card service reads it */
const profilePage = card({
  title: 'Some One (@someone.example.com)',
  description: 'Writes things',
  canonical: profileUri,
})

test('a page that is a profile of Bluesky has its avatar and the card of its account, whose counts the page reads', async () => {
  const web = sources({
    cards: { [account]: profilePage },
    profiles: { [accountDid]: someone },
  })
  const { html, messages } = await render(`[Some One](${account})`, web)

  const avatar = `https://cdn.bsky.app/img/avatar_thumbnail/plain/${accountDid}/${icon}`
  assert.ok(
    html.includes(
      `<span class="rich-link" data-source="bluesky-profile" data-did="${accountDid}"><a href="${account}" rel="noopener"><span class="rich-link-lead"><img class="rich-link-icon" src="${avatar}"`,
    ),
    html,
  )
  // The banner, the counts and the description are not the build's
  assert.ok(
    html.includes(
      `<template class="rich-link-card-template"><div class="rich-link-card-banner"></div><img class="rich-link-card-avatar" src="${avatar}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="rich-link-card-title">Some One</div><div class="rich-link-card-handle">@someone.example.com</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>Bluesky</span></span></div></template>`,
    ),
    html,
  )
  assert.deepEqual(web.asked, [extract(account), getProfile(accountDid)])
  assert.deepEqual(messages, {})
})

test('an account of Bluesky shown to signed-in accounts only has the card of its page', async () => {
  const web = sources({
    cards: { [account]: profilePage },
    profiles: {
      [accountDid]: { ...someone, labels: [{ val: '!no-unauthenticated' }] },
    },
  })
  const { html, messages } = await render(`[Some One](${account})`, web)

  assert.ok(html.includes('data-source="open-graph"'))
  assert.ok(!html.includes('data-did'))
  assert.deepEqual(messages, {})
})

test('a profile that cannot be read leaves the card of its page, with a warning', async () => {
  const web = sources({ cards: { [account]: profilePage } })
  const { html, messages } = await render(`[Some One](${account})`, web)

  assert.ok(html.includes('data-source="open-graph"'))
  assert.deepEqual(messages.warnings, [
    {
      property: 'link',
      message: `The Bluesky profile of "${account}" could not be read: it answered 400`,
    },
  ])
})

const postKey = '3maaaaaaaaaa2'
const postUri = `at://${accountDid}/app.bsky.feed.post/${postKey}`
const resolveHandle =
  'https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=someone.example.com'
const getPosts = `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(postUri)}`

/** What Bluesky's AppView answers of a post of Some One's */
function blueskyPost(extra: Record<string, unknown> = {}) {
  return {
    posts: [
      {
        uri: postUri,
        author: {
          did: accountDid,
          handle: 'someone.example.com',
          displayName: 'Some One',
          avatar: someone.avatar,
          labels: [],
        },
        record: {
          text: 'A first paragraph\n\nand a second, with words',
          createdAt: '2026-12-02T22:25:00.000Z',
        },
        embed: {
          $type: 'app.bsky.embed.images#view',
          images: [
            {
              thumb: 'https://cdn.bsky.app/img/feed_thumbnail/plain/a/b',
              fullsize: 'https://cdn.bsky.app/img/feed_fullsize/plain/a/b',
              alt: 'A picture',
            },
          ],
        },
        likeCount: 62,
        replyCount: 1,
        repostCount: 6,
        ...extra,
      },
    ],
  }
}

test('a link to a post of Bluesky has the card of the post, read from Bluesky, without what it shows with its text', async () => {
  const post = `${account}/post/${postKey}`
  const web = sources({
    answers: {
      [resolveHandle]: { did: accountDid },
      [getPosts]: blueskyPost(),
    },
  })
  const { html, messages } = await render(`[A post](${post}#reply)`, web)

  const avatar = `https://cdn.bsky.app/img/avatar_thumbnail/plain/${accountDid}/${icon}`
  assert.ok(
    html.includes(
      `<span class="rich-link" data-source="bluesky-post" data-post="${postUri}"><a href="${post}#reply" rel="noopener">A post</a><template class="rich-link-card-template"><div class="rich-link-card-author"><img class="rich-link-card-author-avatar" src="${avatar}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="rich-link-card-author-name">Some One</span><span class="rich-link-card-author-handle">@someone.example.com</span></div><div class="rich-link-card-text">A first paragraph\nand a second, with words</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>Bluesky</span><time datetime="2026-12-02T22:25:00.000Z">December 2, 2026</time></span></div></template></span>`,
    ),
    html,
  )
  // Its pictures and its counts are not the card's: the page reads the counts
  assert.ok(!html.includes('feed_thumbnail'))
  assert.ok(!html.includes('62'))
  // From its network, as `{bsky-post}` reads it, not from the card service
  assert.deepEqual(web.asked, [resolveHandle, getPosts])
  assert.deepEqual(messages, {})
})

test('a link to a post its network no longer has, or keeps from who is not signed in, stays plain, with a warning', async () => {
  const post = `${account}/post/${postKey}`
  for (const [answer, warning] of [
    [{ posts: [] }, `Bluesky no longer has the post at "${post}"`],
    [
      blueskyPost({
        author: {
          did: accountDid,
          handle: 'someone.example.com',
          labels: [{ val: '!no-unauthenticated' }],
        },
      }),
      `The author of the post at "${post}" shows their posts to signed-in accounts only: its link has no card`,
    ],
  ] as const) {
    const web = sources({
      answers: { [resolveHandle]: { did: accountDid }, [getPosts]: answer },
    })
    const { html, messages } = await render(`[A post](${post})`, web)
    assert.ok(!html.includes('rich-link'), html)
    assert.deepEqual(messages.warnings, [
      { property: 'link', message: warning },
    ])
  }
})

test('a link to a post its network does not answer for stays plain, with a warning', async () => {
  const post = `${account}/post/${postKey}`
  const web = sources({})
  web.fetchJson = async (address: string) => {
    web.asked.push(address)
    throw new Error('no connection')
  }
  const { html, messages } = await render(`[A post](${post})`, web)
  assert.ok(!html.includes('rich-link'), html)
  assert.deepEqual(messages.warnings, [
    {
      property: 'link',
      message: `The post at "${post}" could not be read from Bluesky: no connection`,
    },
  ])
})

/** The page of an account of X, as X serves it to who is not signed in */
function xPage({ title = 'Acme (@acme) on X', type = 'profile' } = {}) {
  return webPage(
    `<meta property="og:type" content="${type}"><meta property="og:title" content="${title}"><meta property="og:description" content="We make &quot;things&quot; &amp; more"><meta property="og:image" content="https://pbs.twimg.com/profile_images/1/acme_400x400.jpg"><meta name="twitter:image" content="https://pbs.twimg.com/profile_banners/1/2">`,
  )
}

test('a link to an account of X has the card of its profile, from the tags of its page, without its counts', async () => {
  for (const page of ['https://x.com/acme', 'https://twitter.com/Acme/']) {
    const web = sources({ pages: { [page]: xPage() } })
    const { html, messages } = await render(`[Acme](${page})`, web)

    assert.ok(
      html.includes(
        `<span class="rich-link" data-source="x-profile"><a href="${page}" rel="noopener">Acme</a><template class="rich-link-card-template"><div class="rich-link-card-banner"><img src="https://pbs.twimg.com/profile_banners/1/2/600x200" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div><img class="rich-link-card-avatar" src="https://pbs.twimg.com/profile_images/1/acme_400x400.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="rich-link-card-title">Acme</div><div class="rich-link-card-handle">@acme</div><div class="rich-link-card-description">We make "things" &#x26; more</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>X</span></span></div></template></span>`,
      ),
      html,
    )
    // Its page is all it takes
    assert.deepEqual(web.asked, [page])
    assert.deepEqual(messages, {})
  }
})

test('a page of X that is no profile, or is titled otherwise, has the card the card service makes', async () => {
  const page = 'https://x.com/acme'
  for (const served of [
    xPage({ type: 'website' }),
    xPage({ title: 'Acme on X' }),
  ]) {
    const web = sources({
      pages: { [page]: served },
      cards: { [page]: card({ title: 'Acme on X' }) },
    })
    const { html, messages } = await render(`[Acme](${page})`, web)
    assert.ok(html.includes('data-source="open-graph"'), html)
    assert.deepEqual(web.asked, [page, extract(page)])
    assert.deepEqual(messages, {})
  }
})

test('a page of X that cannot be read has the card the card service makes, with a warning', async () => {
  const page = 'https://x.com/acme'
  const { html, messages } = await render(
    `[Acme](${page})`,
    sources({ cards: { [page]: card({ title: 'Acme (@acme) on X' }) } }),
  )
  assert.ok(html.includes('data-source="open-graph"'), html)
  assert.deepEqual(messages.warnings, [
    {
      property: 'link',
      message: `The page at "${page}" could not be read: it answered 404`,
    },
  ])
})

test('a link to a post of X has the card of the post, read from X, without its counts', async () => {
  const post = 'https://x.com/acme/status/9000000000000000001'
  const web = sources({
    answers: {
      'https://cdn.syndication.twimg.com/tweet-result?id=9000000000000000001&':
        {
          __typename: 'Tweet',
          id_str: '9000000000000000001',
          text: 'We make things &amp; more https://t.co/a',
          display_text_range: [0, 25],
          created_at: '2026-11-30T10:00:00.000Z',
          user: {
            name: 'Acme',
            screen_name: 'acme',
            profile_image_url_https:
              'https://pbs.twimg.com/profile_images/1/acme_normal.jpg',
          },
          favorite_count: 1220912,
          mediaDetails: [
            {
              type: 'photo',
              media_url_https: 'https://pbs.twimg.com/media/a.jpg',
            },
          ],
        },
    },
  })
  const { html, messages } = await render(`[A post](${post})`, web)

  assert.ok(
    html.includes(
      `<span class="rich-link" data-source="x-post"><a href="${post}" rel="noopener">A post</a><template class="rich-link-card-template"><div class="rich-link-card-author"><img class="rich-link-card-author-avatar" src="https://pbs.twimg.com/profile_images/1/acme_bigger.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="rich-link-card-author-name">Acme</span><span class="rich-link-card-author-handle">@acme</span></div><div class="rich-link-card-text">We make things &#x26; more</div><div class="rich-link-card-source"><span class="rich-link-card-where"><span>X</span><time datetime="2026-11-30T10:00:00.000Z">November 30, 2026</time></span></div></template></span>`,
    ),
    html,
  )
  assert.ok(!html.includes('media/a.jpg'))
  assert.ok(!html.includes('1.2M') && !html.includes('1220912'))
  assert.deepEqual(messages, {})
})

test('a link MyST writes from a short form, wiki: or doi:, has the card of its address', async () => {
  const wiki = 'https://en.wikipedia.org/wiki/Hypertext'
  const doi = 'https://doi.org/10.1093/comjnl/27.2.97'
  const web = sources({
    cards: {
      [wiki]: card({ title: 'Hypertext - Wikipedia' }),
      [doi]: card({ title: 'Literate Programming' }),
    },
  })
  const { html } = await render(
    '<wiki:Hypertext> and <doi:10.1093/comjnl/27.2.97>',
    web,
  )
  for (const address of [wiki, doi]) {
    assert.ok(
      html.includes(
        `<span class="rich-link" data-source="open-graph"><a href="${address}"`,
      ),
      `${address}: ${html}`,
    )
  }
})

test('a document or a publication that describes itself by nothing has the description of its page', async () => {
  const described = '<div class="rich-link-card-description">'
  const says = `${described}What the page says of itself</div>`
  const root = 'https://blog.example.com/'
  for (const [address, empty, full] of [
    [article, declaring(document({ description: '' })), declaring()],
    [
      root,
      declaring(document(), publication({ description: '' })),
      declaring(document(), publication({ description: 'What it is about' })),
    ],
  ] as const) {
    const without = await render(
      `[A link](${address})`,
      sources({
        cards: {
          [address]: { ...empty, description: 'What the page says of itself' },
        },
      }),
    )
    assert.ok(without.html.includes('data-source="standard-site"'), address)
    assert.ok(without.html.includes(says), without.html)

    // One that says something of itself is described by it
    const withIts = await render(
      `[A link](${address})`,
      sources({ cards: { [address]: { ...full, description: 'Not this' } } }),
    )
    assert.ok(withIts.html.includes(described), withIts.html)
    assert.ok(!withIts.html.includes('Not this'), withIts.html)
  }
})

test('publication discovery remembers a 404 but retries a server failure', async (t) => {
  const missing =
    'https://missing.example/.well-known/site.standard.publication'
  const flaky = 'https://flaky.example/.well-known/site.standard.publication'
  const ask = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url === missing) return new Response(null, { status: 404 })
    return new Response(null, { status: 503 })
  })

  assert.equal(await fetchText(missing), '')
  assert.equal(await fetchText(missing), '')
  assert.equal(ask.mock.callCount(), 1)
  await assert.rejects(fetchText(flaky), /503/)
  ask.mock.mockImplementation(async () => new Response(publicationUri))
  assert.equal(await fetchText(flaky), publicationUri)
  assert.equal(ask.mock.callCount(), 3)
})
