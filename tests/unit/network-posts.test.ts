import assert from 'node:assert/strict'
import { test } from 'node:test'

import { feedMarkdown } from '../../src/lib/feedMarkdown.ts'
import { feedContent } from '../../src/lib/feeds.ts'
import { postReference, type Answer } from '../../src/lib/networkPosts.ts'
import { once } from '../../src/lib/once.ts'
import processor from '../../src/lib/processor.ts'

const xPage = 'https://x.com/acme/status/1700000000000000000'

const options = {
  highlighter: { themes: { light: 'github-light', dark: 'github-dark' } },
}

/** A post in the directive of its network, which its address tells */
function shown(address: string, ...paragraphs: string[]) {
  const directive = /^https:\/\/(?:\w+\.)?(?:x|twitter)\.com\//.test(address)
    ? 'x-post'
    : 'bsky-post'
  return `:::{${directive}} ${address}\n${paragraphs.join('\n\n')}\n:::`
}

/** What the networks answer, and what is asked of them */
function networks(answers: Record<string, Answer | Error>) {
  const asked: string[] = []
  return {
    asked,
    fetchJson: async (address: string) => {
      asked.push(address)
      const answer = answers[address] ?? { status: 404 }
      if (answer instanceof Error) throw answer
      return answer
    },
  }
}

/** A post's HTML, without the block MyST sets a directive alone in */
function withoutBlock(html: string) {
  return html.replace(/^<div class="block">(.*)<\/div>$/s, '$1')
}

function render(markup: string, answers: Record<string, Answer | Error>) {
  const { asked, fetchJson } = networks(answers)
  return processor(markup, { ...options, fetchJson }).then((rendered) => ({
    ...rendered,
    html: withoutBlock(rendered.html),
    asked,
  }))
}

const ok = (body: unknown): Answer => ({ status: 200, body })

/*
 * Bluesky
 */

const api = 'https://public.api.bsky.app/xrpc'
const did = 'did:plc:alice'
const key = '3kabcdefghi2a'
const page = `https://bsky.app/profile/alice.example/post/${key}`
const permanent = `https://bsky.app/profile/${did}/post/${key}`
const handleAsked = `${api}/com.atproto.identity.resolveHandle?handle=alice.example`
const postAsked = `${api}/app.bsky.feed.getPosts?uris=${encodeURIComponent(`at://${did}/app.bsky.feed.post/${key}`)}`

const alice = {
  did,
  handle: 'alice.example',
  displayName: 'Alice',
  avatar: 'https://cdn.bsky.app/img/avatar/plain/did:plc:alice/picture',
}

/** The bytes a part of a text takes in it, as a facet names them */
function bytes(text: string, part: string) {
  const byteStart = Buffer.byteLength(text.slice(0, text.indexOf(part)))
  return { byteStart, byteEnd: byteStart + Buffer.byteLength(part) }
}

function blueskyPost(record: object = {}, view: object = {}) {
  return {
    uri: `at://${did}/app.bsky.feed.post/${key}`,
    author: alice,
    record: {
      $type: 'app.bsky.feed.post',
      createdAt: '2026-11-30T23:30:00.000Z',
      text: 'A post.',
      ...record,
    },
    ...view,
  }
}

function bluesky(post: object | null = blueskyPost()) {
  return {
    [handleAsked]: ok({ did }),
    [postAsked]: ok({ posts: post ? [post] : [] }),
  }
}

test('an address names a post of Bluesky or of X', () => {
  const ofBluesky = { network: 'bluesky', account: 'alice.example', key }
  assert.deepEqual(postReference(page), ofBluesky)
  assert.deepEqual(postReference(`${page}/`), ofBluesky)
  assert.deepEqual(postReference(permanent), { ...ofBluesky, account: did })
  assert.deepEqual(postReference(`at://${did}/app.bsky.feed.post/${key}`), {
    ...ofBluesky,
    account: did,
  })

  const ofX = { network: 'x', account: 'acme', key: '1234567890' }
  for (const address of [
    'https://x.com/acme/status/1234567890',
    'https://twitter.com/acme/status/1234567890?s=20',
    'https://mobile.twitter.com/acme/status/1234567890/photo/1',
  ]) {
    assert.deepEqual(postReference(address), ofX)
  }

  for (const address of [
    'https://bsky.app/profile/alice.example',
    'https://x.com/acme',
    'http://x.com/acme/status/1234567890',
    `at://${did}/app.bsky.feed.like/${key}`,
    'https://example.com/acme/status/1234567890',
    'a post',
  ]) {
    assert.equal(postReference(address), undefined)
  }
})

test('a post of Bluesky is shown with who posted it and the link to it', async () => {
  const { html, messages, asked } = await render(shown(page), bluesky())

  assert.equal(
    html,
    `<figure class="network-post" data-network="bluesky"><figcaption>` +
      `<img src="https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:alice/picture" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="network-post-avatar" width="40" height="40">` +
      `<span class="network-post-who"><a class="network-post-name" href="https://bsky.app/profile/${did}" rel="noopener">Alice</a></span> ` +
      `<span class="network-post-posted">@alice.example · <a href="${permanent}" rel="noopener"><time datetime="2026-11-30T23:30:00.000Z">November 30, 2026</time> on Bluesky</a></span>` +
      `</figcaption><blockquote cite="${permanent}"><p>A post.</p></blockquote></figure>`,
  )
  assert.deepEqual(messages, {})
  // The account a handle names, then its post, by the account's DID
  assert.deepEqual(asked, [handleAsked, postAsked])
})

test('an address that names the account by its DID asks for the post alone', async () => {
  const { html, asked } = await render(shown(permanent), bluesky())

  assert.ok(html.includes('<p>A post.</p>'))
  assert.deepEqual(asked, [postAsked])
})

test('the text of a post of Bluesky keeps its lines and its links', async () => {
  const text =
    'Café ☕ with @bob.example about #atproto\nsee example.com/a…\n\nA second paragraph.'
  const facets = [
    {
      index: bytes(text, '#atproto'),
      features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'atproto' }],
    },
    {
      index: bytes(text, '@bob.example'),
      features: [
        { $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:bob' },
      ],
    },
    {
      index: bytes(text, 'example.com/a…'),
      features: [
        {
          $type: 'app.bsky.richtext.facet#link',
          uri: 'https://example.com/a-page',
        },
      ],
    },
  ]
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({ text, facets })),
  )

  assert.ok(
    html.includes(
      `<p>Café ☕ with <a href="https://bsky.app/profile/did:plc:bob" rel="noopener">@bob.example</a> about <a href="https://bsky.app/hashtag/atproto" rel="noopener">#atproto</a><br>\nsee <a href="https://example.com/a-page" rel="noopener">example.com/a…</a></p><p>A second paragraph.</p>`,
    ),
    html,
  )
})

test('a link that does not lead to the web is text', async () => {
  const text = 'Press here'
  const facets = [
    {
      index: bytes(text, 'here'),
      features: [
        // oxlint-disable-next-line no-script-url
        { $type: 'app.bsky.richtext.facet#link', uri: 'javascript:alert(1)' },
      ],
    },
  ]
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({ text, facets })),
  )

  assert.ok(html.includes('<p>Press here</p>'), html)
  assert.ok(!html.includes('javascript:'))
})

test('a last line that starts with a dash is of the text, and attributes nothing', async () => {
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({ text: 'A line.\n\n-- Someone' })),
  )

  assert.ok(
    html.includes(
      `<blockquote cite="${permanent}"><p>A line.</p><p>-- Someone</p></blockquote></figure>`,
    ),
    html,
  )
})

test('a post of Bluesky shows what Bluesky counted of it, but zero', async () => {
  const { html } = await render(
    shown(page),
    bluesky(
      blueskyPost({}, { likeCount: 1250, replyCount: 1, repostCount: 0 }),
    ),
  )

  assert.ok(
    html.endsWith(
      `</blockquote><p class="network-post-counts" title="As Bluesky counted when this page was built">` +
        `<span class="network-post-count" data-count="likes">1.3K<span class="network-post-count-words"> likes · </span></span>` +
        `<span class="network-post-count" data-count="replies">1<span class="network-post-count-words"> reply</span></span>` +
        `</p></figure>`,
    ),
    html,
  )
})

test('the check of a Bluesky account is the one Bluesky shows', async () => {
  const cases: [object | undefined, string | undefined][] = [
    [{ verifiedStatus: 'valid', trustedVerifierStatus: 'none' }, 'verified'],
    [{ verifiedStatus: 'none', trustedVerifierStatus: 'valid' }, 'verifier'],
    // A verifier that is verified, whatever it is as a verifier
    [{ verifiedStatus: 'valid', trustedVerifierStatus: 'invalid' }, 'verifier'],
    [{ verifiedStatus: 'invalid', trustedVerifierStatus: 'none' }, undefined],
    [{ verifiedStatus: 'none', trustedVerifierStatus: 'invalid' }, undefined],
    [undefined, undefined],
  ]
  for (const [verification, badge] of cases) {
    const { html } = await render(
      shown(page),
      bluesky(blueskyPost({}, { author: { ...alice, verification } })),
    )
    const label = { verified: 'Verified account', verifier: 'Trusted verifier' }
    if (badge) {
      const said = label[badge as keyof typeof label]
      assert.ok(
        html.includes(
          `>Alice</a><span class="network-post-badge" data-badge="${badge}" role="img" aria-label="${said}" title="${said}"></span></span>`,
        ),
        html,
      )
    } else {
      assert.ok(!html.includes('network-post-badge'), html)
    }
  }
})

test('the pictures of a post link to themselves whole, with their description', async () => {
  const embed = {
    $type: 'app.bsky.embed.images#view',
    images: [
      {
        thumb: 'https://cdn.bsky.app/img/feed_thumbnail/one',
        fullsize: 'https://cdn.bsky.app/img/feed_fullsize/one',
        alt: 'A chart of "requests"',
        aspectRatio: { width: 1200, height: 800 },
      },
      {
        thumb: 'https://cdn.bsky.app/img/feed_thumbnail/two',
        fullsize: 'https://cdn.bsky.app/img/feed_fullsize/two',
        alt: '',
      },
    ],
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(
    html.includes(
      `<div class="network-post-media">` +
        `<a href="https://cdn.bsky.app/img/feed_fullsize/one" rel="noopener"><img src="https://cdn.bsky.app/img/feed_thumbnail/one" alt="A chart of &#x22;requests&#x22;" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="1200" height="800"></a>` +
        `<a href="https://cdn.bsky.app/img/feed_fullsize/two" rel="noopener"><img src="https://cdn.bsky.app/img/feed_thumbnail/two" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>` +
        `</div></blockquote>`,
    ),
    html,
  )
})

test('a video is its still, which leads to the post', async () => {
  const embed = {
    $type: 'app.bsky.embed.video#view',
    thumbnail: 'https://video.bsky.app/watch/still.jpg',
    playlist: 'https://video.bsky.app/watch/playlist.m3u8',
    aspectRatio: { width: 16, height: 9 },
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(
    html.includes(
      `<a class="network-post-video" href="${permanent}" aria-label="Play the video on Bluesky" rel="noopener"><img src="https://video.bsky.app/watch/still.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="16" height="9"></a>`,
    ),
    html,
  )
})

test('the page a post links to is its title, what it says and its host', async () => {
  const embed = {
    $type: 'app.bsky.embed.external#view',
    external: {
      uri: 'https://www.example.com/a-page',
      title: 'A page',
      description: 'What the page says of itself.',
      thumb: 'https://cdn.bsky.app/img/feed_thumbnail/card',
    },
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(
    html.includes(
      `<div class="network-post-card"><img src="https://cdn.bsky.app/img/feed_thumbnail/card" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` +
        `<p class="network-post-card-title"><a href="https://www.example.com/a-page" rel="noopener">A page</a></p>` +
        `<p class="network-post-card-description">What the page says of itself.</p>` +
        `<p class="network-post-card-host">example.com</p></div>`,
    ),
    html,
  )
})

const bob = { did: 'did:plc:bob', handle: 'bob.example', displayName: 'Bob' }

function quoted(fields: object = {}) {
  return {
    $type: 'app.bsky.embed.record#viewRecord',
    uri: 'at://did:plc:bob/app.bsky.feed.post/3kquoted2222a',
    author: bob,
    value: {
      $type: 'app.bsky.feed.post',
      createdAt: '2026-11-29T08:00:00.000Z',
      text: 'What Bob said.',
    },
    ...fields,
  }
}

test('the post a post quotes is shown in it, without what that one quotes', async () => {
  const embed = {
    $type: 'app.bsky.embed.record#view',
    record: quoted({
      embeds: [
        {
          $type: 'app.bsky.embed.record#view',
          record: quoted({ value: { text: 'What Bob quoted.' } }),
        },
      ],
    }),
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  const address = 'https://bsky.app/profile/did:plc:bob/post/3kquoted2222a'
  assert.ok(
    html.includes(
      `<p>A post.</p><figure class="network-post" data-network="bluesky"><figcaption>` +
        `<span class="network-post-who"><a class="network-post-name" href="https://bsky.app/profile/did:plc:bob" rel="noopener">Bob</a></span> ` +
        `<span class="network-post-posted">@bob.example · <a href="${address}" rel="noopener"><time datetime="2026-11-29T08:00:00.000Z">November 29, 2026</time> on Bluesky</a></span>` +
        `</figcaption><blockquote cite="${address}"><p>What Bob said.</p></blockquote></figure></blockquote></figure>`,
    ),
    html,
  )
  assert.ok(!html.includes('What Bob quoted.'))
})

test('a post that quotes with pictures of its own shows both', async () => {
  const embed = {
    $type: 'app.bsky.embed.recordWithMedia#view',
    record: { record: quoted() },
    media: {
      $type: 'app.bsky.embed.images#view',
      images: [
        {
          thumb: 'https://cdn.bsky.app/img/feed_thumbnail/one',
          fullsize: 'https://cdn.bsky.app/img/feed_fullsize/one',
          alt: 'A picture',
        },
      ],
    },
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(html.includes('alt="A picture"'), html)
  assert.ok(html.includes('<p>What Bob said.</p>'), html)
})

test('what a post quotes that is no post is not shown', async () => {
  const embed = {
    $type: 'app.bsky.embed.record#view',
    record: {
      $type: 'app.bsky.feed.defs#generatorView',
      uri: 'at://did:plc:bob/app.bsky.feed.generator/a-feed',
      creator: bob,
      displayName: 'A feed',
    },
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(html.endsWith('<p>A post.</p></blockquote></figure>'), html)
})

test('a post Bluesky no longer has is the link to it, over what was written of it', async () => {
  const { html, messages } = await render(
    shown(page, 'What the post *said*.'),
    bluesky(null),
  )

  assert.equal(
    html,
    `<figure class="network-post network-post-unread" data-network="bluesky"><figcaption>` +
      `<a href="${page}" rel="noopener">A post by @alice.example on Bluesky</a>` +
      `<span class="network-post-notice"> (no longer found there)</span></figcaption>` +
      `<blockquote cite="${page}"><p>What the post <em>said</em>.</p></blockquote></figure>`,
  )
  assert.deepEqual(messages, {
    warnings: [
      {
        property: 'bsky-post',
        message: `Bluesky no longer has the post at "${page}"`,
      },
    ],
  })
})

test('a post that is gone and was not written is the link alone', async () => {
  const { html } = await render(shown(permanent), bluesky(null))

  assert.equal(
    html,
    `<figure class="network-post network-post-unread" data-network="bluesky"><figcaption>` +
      `<a href="${permanent}" rel="noopener">A post on Bluesky</a>` +
      `<span class="network-post-notice"> (no longer found there)</span></figcaption></figure>`,
  )
})

test('a handle that leads to no account is a post that is gone', async () => {
  const { html, asked } = await render(shown(page), {
    [handleAsked]: {
      status: 400,
      body: { error: 'InvalidRequest', message: 'Unable to resolve handle' },
    },
  })

  assert.ok(html.includes('(no longer found there)'), html)
  assert.deepEqual(asked, [handleAsked])
})

test('a post whose author shows theirs to signed-in accounts only is not shown', async () => {
  const author = { ...alice, labels: [{ val: '!no-unauthenticated' }] }
  const { html, messages } = await render(
    shown(page),
    bluesky(blueskyPost({ text: 'Kept from here.' }, { author })),
  )

  assert.ok(!html.includes('Kept from here.'))
  assert.ok(
    html.includes(
      `<a href="${page}" rel="noopener">A post by @alice.example on Bluesky</a><span class="network-post-notice"> (shown there to signed-in accounts only)</span>`,
    ),
    html,
  )
  assert.deepEqual(messages.warnings, [
    {
      property: 'bsky-post',
      message: `The author of the post at "${page}" shows their posts to signed-in accounts only: it is not shown`,
    },
  ])
})

test('a quoted post whose author keeps theirs from here is left out', async () => {
  const embed = {
    $type: 'app.bsky.embed.record#view',
    record: quoted({
      author: { ...bob, labels: [{ val: '!no-unauthenticated' }] },
    }),
  }
  const { html } = await render(
    shown(page),
    bluesky(blueskyPost({}, { embed })),
  )

  assert.ok(!html.includes('What Bob said.'))
  assert.ok(html.includes('<p>A post.</p>'))
})

test('a network that does not answer leaves the post unread, and the build goes on', async () => {
  const cases: [Record<string, Answer | Error>, string][] = [
    [{ [handleAsked]: new Error('fetch failed') }, 'fetch failed'],
    [
      { [handleAsked]: ok({ did }), [postAsked]: { status: 502 } },
      'it answered 502',
    ],
    [
      { [handleAsked]: ok({ did }), [postAsked]: { status: 200 } },
      'it did not answer with JSON',
    ],
  ]
  for (const [answers, why] of cases) {
    const { html, messages } = await render(shown(page, 'As written.'), answers)

    assert.ok(
      html.includes(
        `<span class="network-post-notice"> (not read: its network did not answer)</span></figcaption><blockquote cite="${page}"><p>As written.</p></blockquote>`,
      ),
      html,
    )
    assert.deepEqual(messages.warnings, [
      {
        property: 'bsky-post',
        message: `The post at "${page}" could not be read from Bluesky: ${why}`,
      },
    ])
  }
})

test('where no network is read, a post is the link to it', async () => {
  const { html, messages } = await processor(shown(page), options)

  assert.ok(html.includes('A post by @alice.example on Bluesky'), html)
  assert.deepEqual(messages.warnings, [
    {
      property: 'bsky-post',
      message: `The post at "${page}" could not be read from Bluesky: no post is read here`,
    },
  ])
})

test('an address that names no post is an error, and what was written is kept', async () => {
  const { html, messages } = await render(
    shown('https://example.com/a-page', 'What was written.'),
    {},
  )

  assert.equal(html, '<blockquote>\n<p>What was written.</p>\n</blockquote>')
  assert.deepEqual(messages.errors, [
    {
      property: 'bsky-post',
      message:
        'A post of Bluesky is named by the address of its page (https://bsky.app/profile/…/post/…) or of its record (at://…/app.bsky.feed.post/…): "https://example.com/a-page" is not one',
    },
  ])
})

test('a post of the other network is an error that names its directive', async () => {
  const { html, messages, asked } = await render(
    [
      `:::{bsky-post} ${xPage}\n:::`,
      `:::{x-post} ${page}\n:::`,
      ':::{x-post} https://example.com/a-page\n:::',
    ].join('\n\n'),
    {},
  )

  assert.equal(html, '')
  assert.deepEqual(asked, [])
  assert.deepEqual(messages.errors, [
    {
      property: 'bsky-post',
      message: `A post of Bluesky is named by the address of its page (https://bsky.app/profile/…/post/…) or of its record (at://…/app.bsky.feed.post/…): "${xPage}" is a post of X, which {x-post} shows`,
    },
    {
      property: 'x-post',
      message: `A post of X is named by the address of its page (https://x.com/…/status/…): "${page}" is a post of Bluesky, which {bsky-post} shows`,
    },
    {
      property: 'x-post',
      message:
        'A post of X is named by the address of its page (https://x.com/…/status/…): "https://example.com/a-page" is not one',
    },
  ])
})

/*
 * X
 */

// The number X asks for with a post's, made of it
const xAsked =
  'https://cdn.syndication.twimg.com/tweet-result?id=1700000000000000000&token=44cpgxmyurn'

function xPost(fields: object = {}) {
  return {
    __typename: 'Tweet',
    id_str: '1700000000000000000',
    created_at: '2023-09-08T05:13:20.000Z',
    text: 'A post.',
    user: {
      name: 'Acme',
      screen_name: 'acme',
      profile_image_url_https:
        'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
    },
    ...fields,
  }
}

test('a post of X is shown with who posted it and the link to it', async () => {
  const { html, messages, asked } = await render(
    // By the name the site had, and with what a shared address carries
    shown('https://twitter.com/someone/status/1700000000000000000?s=20'),
    { [xAsked]: ok(xPost()) },
  )

  assert.equal(
    html,
    `<figure class="network-post" data-network="x"><figcaption>` +
      `<img src="https://pbs.twimg.com/profile_images/1/a_bigger.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="network-post-avatar" width="40" height="40">` +
      `<span class="network-post-who"><a class="network-post-name" href="https://x.com/acme" rel="noopener">Acme</a></span> ` +
      `<span class="network-post-posted">@acme · <a href="${xPage}" rel="noopener"><time datetime="2023-09-08T05:13:20.000Z">September 8, 2023</time> on X</a></span>` +
      `</figcaption><blockquote cite="${xPage}"><p>A post.</p></blockquote></figure>`,
  )
  assert.deepEqual(messages, {})
  assert.deepEqual(asked, [xAsked])
})

test('the text of a post of X is the part it shows, with its links', async () => {
  // An entity counts in characters, of which an emoji is one
  const text =
    '🚀 Ship &amp; tell @bob about #launch\nhttps://t.co/aaa https://t.co/media'
  const at = (part: string): [number, number] => {
    const start = Array.from(text.slice(0, text.indexOf(part))).length
    return [start, start + Array.from(part).length]
  }
  const { html } = await render(shown(xPage), {
    [xAsked]: ok(
      xPost({
        text,
        display_text_range: [0, at('https://t.co/aaa')[1]],
        entities: {
          urls: [
            {
              indices: at('https://t.co/aaa'),
              expanded_url: 'https://example.com/a-page',
              display_url: 'example.com/a-page',
            },
          ],
          user_mentions: [{ indices: at('@bob'), screen_name: 'bob' }],
          hashtags: [{ indices: at('#launch'), text: 'launch' }],
        },
      }),
    ),
  })

  assert.ok(
    html.includes(
      `<p>🚀 Ship &#x26; tell <a href="https://x.com/bob" rel="noopener">@bob</a> about <a href="https://x.com/hashtag/launch" rel="noopener">#launch</a><br>\n<a href="https://example.com/a-page" rel="noopener">example.com/a-page</a></p></blockquote>`,
    ),
    html,
  )
})

test('a post of X shows its likes and its replies, as X counts them', async () => {
  const { html } = await render(shown(xPage), {
    [xAsked]: ok(xPost({ favorite_count: 1220912, conversation_count: 57998 })),
  })

  assert.ok(
    html.endsWith(
      `<p class="network-post-counts" title="As X counted when this page was built">` +
        `<span class="network-post-count" data-count="likes">1.2M<span class="network-post-count-words"> likes · </span></span>` +
        `<span class="network-post-count" data-count="replies">58K<span class="network-post-count-words"> replies</span></span>` +
        `</p></figure>`,
    ),
    html,
  )
})

test('the check of an account of X is the one X shows, with its affiliation', async () => {
  const cases: [object, string | undefined][] = [
    [{ is_blue_verified: true }, 'blue'],
    [{ is_blue_verified: true, verified_type: 'Business' }, 'business'],
    [{ verified_type: 'Government' }, 'government'],
    [{ verified: true }, 'legacy'],
    [{}, undefined],
  ]
  for (const [fields, badge] of cases) {
    const user = { name: 'Acme', screen_name: 'acme', ...fields }
    const { html } = await render(shown(xPage), {
      [xAsked]: ok(xPost({ user })),
    })
    if (badge) {
      assert.ok(html.includes(`data-badge="${badge}"`), html)
    } else {
      assert.ok(!html.includes('network-post-badge'), html)
    }
  }

  const { html } = await render(shown(xPage), {
    [xAsked]: ok(
      xPost({
        user: {
          name: 'Acme',
          screen_name: 'acme',
          is_blue_verified: true,
          highlighted_label: {
            description: 'Example Org',
            badge: { url: 'https://pbs.twimg.com/profile_images/2/org.jpg' },
            url: { url: 'https://twitter.com/exampleorg' },
          },
        },
      }),
    ),
  })
  assert.ok(
    html.includes(
      `<span class="network-post-badge" data-badge="blue" role="img" aria-label="Verified account" title="Verified account"></span>` +
        `<a class="network-post-affiliation" title="Example Org" href="https://x.com/exampleorg" rel="noopener"><img src="https://pbs.twimg.com/profile_images/2/org.jpg" alt="Example Org" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="16" height="16"></a></span>`,
    ),
    html,
  )
})

test('the pictures of a post of X: an image whole, a video on X', async () => {
  const { html } = await render(shown(xPage), {
    [xAsked]: ok(
      xPost({
        mediaDetails: [
          {
            type: 'photo',
            media_url_https: 'https://pbs.twimg.com/media/one.jpg',
            ext_alt_text: 'A picture',
            original_info: { width: 1200, height: 675 },
          },
          {
            type: 'video',
            media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/two.jpg',
            original_info: { width: 1920, height: 1080 },
          },
        ],
      }),
    ),
  })

  assert.ok(
    html.includes(
      `<a href="https://pbs.twimg.com/media/one.jpg?name=large" rel="noopener"><img src="https://pbs.twimg.com/media/one.jpg" alt="A picture" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="1200" height="675"></a>` +
        `<a class="network-post-video" href="${xPage}" aria-label="Play the video on X" rel="noopener"><img src="https://pbs.twimg.com/ext_tw_video_thumb/two.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="1920" height="1080"></a>`,
    ),
    html,
  )
})

test('the post a post of X quotes is shown in it', async () => {
  const { html } = await render(shown(xPage), {
    [xAsked]: ok(
      xPost({
        quoted_tweet: xPost({
          id_str: '1600000000000000000',
          text: 'What was quoted.',
          user: { name: 'Bob', screen_name: 'bob' },
          quoted_tweet: xPost({ text: 'Quoted in turn.' }),
        }),
      }),
    ),
  })

  assert.ok(
    html.includes(
      `<blockquote cite="https://x.com/bob/status/1600000000000000000"><p>What was quoted.</p></blockquote></figure></blockquote></figure>`,
    ),
    html,
  )
  assert.ok(!html.includes('Quoted in turn.'))
})

test('a post X no longer has is the link to it, over what was written of it', async () => {
  const gone: Answer[] = [
    { status: 404 },
    ok({ __typename: 'TweetTombstone', tombstone: { text: {} } }),
    ok({}),
  ]
  for (const answer of gone) {
    const { html, messages } = await render(shown(xPage, 'As written.'), {
      [xAsked]: answer,
    })

    assert.equal(
      html,
      `<figure class="network-post network-post-unread" data-network="x"><figcaption>` +
        `<a href="${xPage}" rel="noopener">A post by @acme on X</a>` +
        `<span class="network-post-notice"> (no longer found there)</span></figcaption>` +
        `<blockquote cite="${xPage}"><p>As written.</p></blockquote></figure>`,
    )
    assert.deepEqual(messages.warnings, [
      {
        property: 'x-post',
        message: `X no longer has the post at "${xPage}"`,
      },
    ])
  }
})

/*
 * Away from the site
 */

const everything = blueskyPost(
  { text: 'A post.\n\nIts second paragraph.' },
  {
    author: {
      ...alice,
      verification: { verifiedStatus: 'valid', trustedVerifierStatus: 'none' },
    },
    likeCount: 3,
    replyCount: 2,
    embed: {
      $type: 'app.bsky.embed.recordWithMedia#view',
      record: {
        record: quoted({
          embeds: [
            {
              $type: 'app.bsky.embed.external#view',
              external: {
                uri: 'https://example.com/a-page',
                title: 'A page',
                description: 'What the page says of itself.',
                thumb: 'https://cdn.bsky.app/img/feed_thumbnail/card',
              },
            },
          ],
        }),
      },
      media: {
        $type: 'app.bsky.embed.images#view',
        images: [
          {
            thumb: 'https://cdn.bsky.app/img/feed_thumbnail/one',
            fullsize: 'https://cdn.bsky.app/img/feed_fullsize/one',
            alt: 'A picture',
          },
        ],
      },
    },
  },
)

test('a feed carries a post of Bluesky without the pictures that say nothing', async () => {
  const { html } = await render(shown(page), bluesky(everything))
  const feed = feedContent(html, 'https://example.com/posts/a-post')

  assert.ok(!feed.includes('network-post-avatar'))
  assert.ok(!feed.includes('network-post-badge'))
  assert.ok(!feed.includes('feed_thumbnail/card'))
  // What the post shows is kept
  assert.ok(feed.includes('alt="A picture"'))
  assert.ok(feed.includes('<p>What Bob said.</p>'))
})

test('as GFM, a post of Bluesky is who posted it, then its text as a quotation of paragraphs', async () => {
  const { html } = await render(shown(page), bluesky(everything))
  const markdown = feedMarkdown(
    feedContent(html, 'https://example.com/posts/a-post'),
  )

  assert.equal(
    markdown.replaceAll(' ', ' '),
    [
      `[Alice](https://bsky.app/profile/${did}) @alice.example · [November 30, 2026 on Bluesky](${permanent})`,
      '> A post.\n>\n> Its second paragraph.',
      '[![A picture](https://cdn.bsky.app/img/feed_thumbnail/one)](https://cdn.bsky.app/img/feed_fullsize/one)',
      'Quoting [Bob](https://bsky.app/profile/did:plc:bob) @bob.example · [November 29, 2026 on Bluesky](https://bsky.app/profile/did:plc:bob/post/3kquoted2222a)',
      '> What Bob said.',
      '[A page](https://example.com/a-page), example.com',
      '3 likes · 2 replies',
      '',
    ]
      .join('\n\n')
      .trimEnd() + '\n',
  )
})

test('as GFM, a video is the link to where it plays, and a post that is gone the link to it', async () => {
  const { html } = await render(
    [shown(xPage), shown(page, 'As written.')].join('\n\n'),
    {
      [xAsked]: ok(
        xPost({
          mediaDetails: [
            {
              type: 'video',
              media_url_https:
                'https://pbs.twimg.com/ext_tw_video_thumb/two.jpg',
            },
          ],
        }),
      ),
      ...bluesky(null),
    },
  )
  const markdown = feedMarkdown(
    feedContent(html, 'https://example.com/posts/a-post'),
  )

  assert.equal(
    markdown.replaceAll(' ', ' '),
    [
      `[Acme](https://x.com/acme) @acme · [September 8, 2023 on X](${xPage})`,
      '> A post.',
      `[Play the video on X](${xPage})`,
      `[A post by @alice.example on Bluesky](${page}) (no longer found there)`,
      '> As written.',
    ].join('\n\n') + '\n',
  )
})

/*
 * Asked once
 */

test('what is asked for is asked once, and again when it could not be read', async () => {
  let asked = 0
  const ask = once(async (address: string) => {
    asked += 1
    if (address.endsWith('down') && asked === 1) throw new Error('down')
    return `${address} ${asked}`
  })

  await assert.rejects(ask('https://example.com/down'))
  assert.equal(
    await ask('https://example.com/down'),
    'https://example.com/down 2',
  )
  assert.equal(
    await ask('https://example.com/down'),
    'https://example.com/down 2',
  )
  assert.equal(asked, 2)
})
