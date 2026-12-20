import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatDay } from '../../src/lib/days.ts'
import { feedMarkdown } from '../../src/lib/feedMarkdown.ts'
import { feedContent } from '../../src/lib/feeds.ts'
import {
  copiesWanted,
  copyPath,
  copyText,
  postReference,
  type Answer,
} from '../../src/lib/networkPosts.ts'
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
    : /margin\.(?:at|note)\//.test(address)
      ? 'margin-note'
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

test('an address names a post of Bluesky or of X, or a note of margin.at', () => {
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

  const ofMargin = { network: 'margin', account: 'alice.example', key }
  assert.deepEqual(
    postReference(`https://margin.at/alice.example/note/${key}`),
    ofMargin,
  )
  for (const address of [
    `https://margin.at/${did}/note/${key}/`,
    `https://margin.at/at/${did}/${key}`,
    `at://${did}/at.margin.note/${key}`,
  ]) {
    assert.deepEqual(postReference(address), { ...ofMargin, account: did })
  }

  for (const address of [
    'https://bsky.app/profile/alice.example',
    'https://x.com/acme',
    `https://margin.at/alice.example/highlight/${key}`,
    `https://margin.at/profile/${did}`,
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

/*
 * A video played in the page (`:play:`)
 */

const videoCid = 'bafkreivideo'
const captionsCid = 'bafkreicaptions'
const videoView = {
  $type: 'app.bsky.embed.video#view',
  cid: videoCid,
  thumbnail: 'https://video.bsky.app/watch/still.jpg',
  playlist: 'https://video.bsky.app/watch/playlist.m3u8',
  alt: 'A door that opens',
  aspectRatio: { width: 1080, height: 1920 },
}
const directoryAsked = `https://plc.directory/${did}`
const directory = ok({
  id: did,
  service: [
    {
      id: '#atproto_pds',
      type: 'AtprotoPersonalDataServer',
      serviceEndpoint: 'https://pds.example',
    },
  ],
})
const blobAt = (cid: string) =>
  `https://pds.example/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aalice&#x26;cid=${cid}`

test(':play: plays the video in the page, from its author’s server, once it is played', async () => {
  const { html, messages, asked } = await render(shown(page, ':play:'), {
    ...bluesky(blueskyPost({}, { embed: videoView })),
    [directoryAsked]: directory,
  })

  assert.ok(
    html.includes(
      `<div class="network-post-media"><video class="network-post-player" src="${blobAt(videoCid)}" poster="https://video.bsky.app/watch/still.jpg" width="1080" height="1920" controls playsinline preload="none" aria-label="A door that opens"></video></div>`,
    ),
    html,
  )
  assert.ok(!html.includes('network-post-video'))
  assert.deepEqual(messages, {})
  assert.ok(asked.includes(directoryAsked))
})

test('a video played in the page has its captions, by language', async () => {
  const record = {
    embed: {
      $type: 'app.bsky.embed.recordWithMedia',
      media: {
        $type: 'app.bsky.embed.video',
        video: { $type: 'blob', ref: { $link: videoCid } },
        captions: [
          {
            lang: 'fr',
            file: { $type: 'blob', ref: { $link: captionsCid } },
          },
          // One whose file is not a blob is left out
          { lang: 'en', file: { ref: { $link: 'javascript:alert(1)' } } },
        ],
      },
    },
  }
  const view = {
    embed: {
      $type: 'app.bsky.embed.recordWithMedia#view',
      media: { ...videoView, alt: '' },
    },
  }
  const { html } = await render(shown(page, ':play:'), {
    ...bluesky(blueskyPost(record, view)),
    [directoryAsked]: directory,
  })

  assert.ok(
    html.includes(
      `<video class="network-post-player" src="${blobAt(videoCid)}" poster="https://video.bsky.app/watch/still.jpg" width="1080" height="1920" controls playsinline preload="none" crossorigin="anonymous"><track kind="captions" srclang="fr" label="French" src="${blobAt(captionsCid)}"></video>`,
    ),
    html,
  )
  assert.equal(html.match(/<track /g)?.length, 1)
})

test('without :play:, a video is its still, and its author’s server is not asked for', async () => {
  const { html, asked } = await render(shown(page), {
    ...bluesky(blueskyPost({}, { embed: videoView })),
    [directoryAsked]: directory,
  })

  assert.ok(html.includes('<a class="network-post-video"'), html)
  assert.ok(!html.includes('<video'))
  assert.ok(!asked.includes(directoryAsked))
})

test('a video whose author’s server cannot be found is its still, with a warning', async () => {
  for (const answer of [
    { status: 404 },
    ok({ id: did, service: [] }),
    ok({
      id: did,
      service: [{ id: '#atproto_pds', serviceEndpoint: 'javascript:alert(1)' }],
    }),
  ]) {
    const { html, messages } = await render(shown(page, ':play:'), {
      ...bluesky(blueskyPost({}, { embed: videoView })),
      [directoryAsked]: answer,
    })

    assert.ok(html.includes('<a class="network-post-video"'), html)
    assert.ok(!html.includes('<video'))
    assert.equal(messages.warnings?.length, 1)
    assert.match(
      messages.warnings?.[0].message ?? '',
      new RegExp(
        `^The video of the post at "${page}" is shown as its still: the server of its author could not be found`,
      ),
    )
  }
})

test(':play: on a post without a video is a warning', async () => {
  const { html, messages, asked } = await render(shown(page, ':play:'), {
    ...bluesky(),
    [directoryAsked]: directory,
  })

  assert.ok(!html.includes('<video'))
  assert.deepEqual(messages.warnings, [
    {
      property: 'bsky-post',
      message: `The post at "${page}" has no video to play`,
    },
  ])
  assert.ok(!asked.includes(directoryAsked))
})

test('a quoted post’s video is its still, whatever :play: says', async () => {
  const view = {
    embed: {
      $type: 'app.bsky.embed.record#view',
      record: {
        $type: 'app.bsky.embed.record#viewRecord',
        uri: `at://${did}/app.bsky.feed.post/3kquoted22a`,
        author: alice,
        value: { $type: 'app.bsky.feed.post', text: 'Quoted.' },
        embeds: [videoView],
      },
    },
  }
  const { html, messages } = await render(shown(page, ':play:'), {
    ...bluesky(blueskyPost({}, view)),
    [directoryAsked]: directory,
  })

  assert.ok(!html.includes('<video'))
  assert.ok(html.includes('<a class="network-post-video"'), html)
  assert.deepEqual(messages.warnings, [
    {
      property: 'bsky-post',
      message: `The post at "${page}" has no video to play`,
    },
  ])
})

test('a post shown from its copy has no player: its video is its still, or its place once gone', async () => {
  const copied = copyText(
    { network: 'bluesky', account: 'alice.example', key },
    blueskyPost({}, { embed: videoView }),
    new Date('2026-11-30T10:00:00Z'),
  )
  for (const [answers, still] of [
    [bluesky(null), false],
    [{ [handleAsked]: new Error('no connection') }, true],
  ] as const) {
    const { asked, fetchJson } = networks({
      ...answers,
      [directoryAsked]: directory,
    })
    const { html } = await processor(shown(page, ':copy:', ':play:'), {
      ...options,
      fetchJson,
      loadCopy: () => copied,
    })

    assert.ok(!html.includes('<video'), html)
    assert.equal(html.includes('<a class="network-post-video"'), still, html)
    assert.equal(html.includes('Video no longer available'), !still, html)
    assert.ok(!asked.includes(directoryAsked))
  }
})

test('in a feed and as GFM, a video played in the page is the link to the post, where it plays', async () => {
  const { html } = await render(shown(page, ':play:'), {
    ...bluesky(blueskyPost({}, { embed: videoView })),
    [directoryAsked]: directory,
  })
  const feed = feedContent(html, 'https://example.com/posts/a-post')

  assert.ok(!feed.includes('<video'))
  assert.ok(!feed.includes('pds.example'))
  assert.ok(
    feed.includes(
      `<div class="network-post-media"><a href="${permanent}">Play the video on Bluesky</a></div>`,
    ),
    feed,
  )
  assert.ok(
    feedMarkdown(feed).includes(`[Play the video on Bluesky](${permanent})`),
  )
})

test(':play: is an option of {bsky-post} alone', async () => {
  const { messages } = await render(shown(xPage, ':play:'), {
    [xAsked]: ok(xPost()),
  })

  assert.deepEqual(messages.warnings?.[0], {
    property: 'directive-options-correct',
    message: 'unexpected option "play" provided (in x-post)',
  })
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

/*
 * Copies
 */

function copied(
  markup: string,
  answers: Record<string, Answer | Error>,
  copies: Record<string, string>,
) {
  const { fetchJson } = networks(answers)
  return processor(markup, {
    ...options,
    fetchJson,
    loadCopy: (path) => copies[path],
  }).then((rendered) => ({ ...rendered, html: withoutBlock(rendered.html) }))
}

const kept = (markup: string) =>
  markup.replace(/^(:::\{[a-z-]+\} \S+)\n/, '$1\n:copy:\n')

const blueskyCopy = copyText(
  { network: 'bluesky', account: 'alice.example', key },
  blueskyPost({ text: 'As it was.' }, { likeCount: 7 }),
  new Date('2026-11-30T10:00:00Z'),
)

test('a copy is kept by the address the directive names the post with', () => {
  assert.equal(
    copyPath({ network: 'bluesky', account: 'alice.example', key }),
    `copies/bsky/alice.example/${key}.json`,
  )
  assert.equal(
    copyPath({ network: 'bluesky', account: did, key }),
    `copies/bsky/did-plc-alice/${key}.json`,
  )
  assert.equal(
    copyPath({ network: 'x', account: 'acme', key: '1700000000000000000' }),
    'copies/x/1700000000000000000.json',
  )
  assert.equal(
    copyPath({ network: 'margin', account: did, key }),
    `copies/margin/did-plc-alice/${key}.json`,
  )
})

test('the posts to copy are those whose directive says :copy:, once each', () => {
  const text = [
    kept(shown(page)),
    shown(xPage),
    kept(shown(xPage)),
    kept(shown(`https://bsky.app/profile/${did}/post/${key}`)),
    kept(shown(page, 'Again.')),
    ':::{note}\nA note.\n:::',
  ].join('\n\n')

  assert.deepEqual(copiesWanted(text), [
    { network: 'bluesky', account: 'alice.example', key },
    { network: 'x', account: 'acme', key: '1700000000000000000' },
    { network: 'bluesky', account: did, key },
  ])
})

test('a copy is what the network answered, and the moment it was copied', () => {
  const copy = JSON.parse(blueskyCopy)
  assert.equal(copy.address, page)
  assert.match(
    copy.copiedAt,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/,
  )
  assert.equal(
    new Date(copy.copiedAt).toISOString(),
    '2026-11-30T10:00:00.000Z',
  )
  assert.equal(copy.answer.record.text, 'As it was.')
})

test('a post its network still has is shown from the network, not its copy', async () => {
  const { html, messages } = await copied(kept(shown(page)), bluesky(), {
    [`copies/bsky/alice.example/${key}.json`]: blueskyCopy,
  })

  assert.ok(html.includes('<p>A post.</p>'), html)
  assert.ok(!html.includes('As it was.'))
  assert.deepEqual(messages, {})
})

test('a post its network no longer has is shown from its copy, which says so', async () => {
  const { html, messages } = await copied(
    kept(shown(page, 'Written.')),
    bluesky(null),
    {
      [`copies/bsky/alice.example/${key}.json`]: blueskyCopy,
    },
  )
  const day = formatDay(JSON.parse(blueskyCopy).copiedAt)

  assert.ok(
    html.startsWith('<figure class="network-post" data-network="bluesky">'),
    html,
  )
  assert.ok(html.includes('<p>As it was.</p>'), html)
  assert.ok(!html.includes('Written.'))
  assert.ok(
    html.endsWith(
      `<p class="network-post-counts" title="As Bluesky counted on ${day}, when the post was copied">` +
        `<span class="network-post-count" data-count="likes">7<span class="network-post-count-words"> likes</span></span></p>` +
        `<p class="network-post-copied">No longer on Bluesky: shown as it was copied on ${day}.</p></figure>`,
    ),
    html,
  )
  assert.deepEqual(messages.warnings, [
    {
      property: 'bsky-post',
      message: `Bluesky no longer has the post at "${page}": it is shown from its copy of ${day}`,
    },
  ])
})

test('a post whose network does not answer is shown from its copy', async () => {
  const { html } = await copied(
    kept(shown(page)),
    { [handleAsked]: new Error('fetch failed') },
    { [`copies/bsky/alice.example/${key}.json`]: blueskyCopy },
  )

  assert.ok(html.includes('<p>As it was.</p>'), html)
  assert.ok(
    html.includes(
      '<p class="network-post-copied">Bluesky did not answer: shown as it was copied on',
    ),
    html,
  )
})

test('a post its author now keeps from who is not signed in is not shown from its copy', async () => {
  const author = { ...alice, labels: [{ val: '!no-unauthenticated' }] }
  const { html } = await copied(
    kept(shown(page)),
    bluesky(blueskyPost({}, { author })),
    { [`copies/bsky/alice.example/${key}.json`]: blueskyCopy },
  )

  assert.ok(!html.includes('As it was.'))
  assert.ok(html.includes('(shown there to signed-in accounts only)'), html)
})

test('a copy is only read for a directive that says :copy:', async () => {
  const { html } = await copied(shown(page, 'Written.'), bluesky(null), {
    [`copies/bsky/alice.example/${key}.json`]: blueskyCopy,
  })

  assert.ok(!html.includes('As it was.'))
  assert.ok(html.includes('<p>Written.</p>'), html)
})

test('a post to copy that has no copy says how to make it', async () => {
  const { messages } = await copied(
    kept(shown(xPage)),
    { [xAsked]: ok(xPost()) },
    {},
  )

  assert.deepEqual(messages.warnings, [
    {
      property: 'x-post',
      message: `The post at "${xPage}" is to be copied and has no copy (copies/x/1700000000000000000.json): \`pnpm run network-posts:copy\` makes it while X has the post`,
    },
  ])
})

test('a copy that cannot be read is said, and the post is the link to it', async () => {
  const { html, messages } = await copied(
    kept(shown(xPage, 'Written.')),
    { [xAsked]: { status: 404 } },
    {
      'copies/x/1700000000000000000.json': '{"not": "a copy"}',
    },
  )

  assert.ok(html.includes('(no longer found there)'), html)
  assert.ok(html.includes('<p>Written.</p>'))
  assert.deepEqual(messages.warnings, [
    {
      property: 'x-post',
      message: `The copy of the post at "${xPage}" (copies/x/1700000000000000000.json) cannot be read: it is not a copy of a post`,
    },
    { property: 'x-post', message: `X no longer has the post at "${xPage}"` },
  ])
})

const picturedCopy = copyText(
  { network: 'bluesky', account: 'alice.example', key },
  blueskyPost(
    { text: 'As it was.' },
    {
      embed: {
        $type: 'app.bsky.embed.recordWithMedia#view',
        media: {
          $type: 'app.bsky.embed.images#view',
          images: [
            {
              thumb: 'https://cdn.bsky.app/img/feed_thumbnail/one',
              fullsize: 'https://cdn.bsky.app/img/feed_fullsize/one',
              alt: 'A chart of requests',
              aspectRatio: { width: 1200, height: 800 },
            },
            {
              thumb: 'https://cdn.bsky.app/img/feed_thumbnail/two',
              fullsize: 'https://cdn.bsky.app/img/feed_fullsize/two',
              alt: '',
            },
          ],
        },
        record: {
          record: quoted({
            embeds: [
              {
                $type: 'app.bsky.embed.external#view',
                external: {
                  uri: 'https://example.com/a-page',
                  title: 'A page',
                  thumb: 'https://cdn.bsky.app/img/feed_thumbnail/card',
                },
              },
            ],
          }),
        },
      },
    },
  ),
  new Date('2026-11-30T10:00:00Z'),
)

test('a post that is gone is shown from its copy without its pictures, whose places say so', async () => {
  const { html } = await copied(kept(shown(page)), bluesky(null), {
    [`copies/bsky/alice.example/${key}.json`]: picturedCopy,
  })

  assert.ok(
    html.includes(
      `<div class="network-post-media">` +
        `<div class="network-post-missing" style="aspect-ratio: 1200 / 800"><span>Image no longer available</span> <span class="network-post-missing-alt">“A chart of requests”</span></div>` +
        `<div class="network-post-missing"><span>Image no longer available</span></div>` +
        `</div>`,
    ),
    html,
  )
  // Nor the picture of the page the post it quotes links to, which was
  // the post's on the network's servers
  for (const gone of ['feed_thumbnail', 'feed_fullsize']) {
    assert.ok(!html.includes(gone), gone)
  }
  assert.ok(
    html.includes(
      '<p class="network-post-card-title"><a href="https://example.com/a-page"',
    ),
    html,
  )
  // The account's picture stays, as it does while the account does
  assert.ok(html.includes('class="network-post-avatar"'), html)
})

test('a post whose network did not answer keeps its pictures from its copy', async () => {
  const { html } = await copied(
    kept(shown(page)),
    { [handleAsked]: new Error('fetch failed') },
    { [`copies/bsky/alice.example/${key}.json`]: picturedCopy },
  )

  assert.ok(
    html.includes('src="https://cdn.bsky.app/img/feed_thumbnail/one"'),
    html,
  )
  assert.ok(!html.includes('network-post-missing'), html)
})

test('as GFM, the place of a picture that is gone says what it was', async () => {
  const { html } = await copied(kept(shown(page)), bluesky(null), {
    [`copies/bsky/alice.example/${key}.json`]: picturedCopy,
  })
  const markdown = feedMarkdown(
    feedContent(html, 'https://example.com/posts/a-post'),
  )

  assert.ok(
    markdown.includes(
      '> As it was.\n\nImage no longer available “A chart of requests”\n\nImage no longer available\n\nQuoting',
    ),
    markdown,
  )
  // The line that says the post is shown from its copy ends it
  assert.match(
    markdown,
    /\n\nNo longer on Bluesky: shown as it was copied on [A-Z][a-z]+ \d+, 2026\.\n$/,
  )
})

test('where copies are written, a post that wants one and has none gets it', async () => {
  const saved: Record<string, string> = {}
  const { fetchJson } = networks({ [xAsked]: ok(xPost()) })
  const { messages } = await processor(kept(shown(xPage)), {
    ...options,
    fetchJson,
    loadCopy: (path) => saved[path],
    saveCopy: (path, text) => {
      saved[path] = text
    },
  })

  const copy = JSON.parse(saved['copies/x/1700000000000000000.json'])
  assert.equal(copy.address, xPage)
  assert.equal(copy.answer.text, 'A post.')
  assert.deepEqual(messages.warnings, [
    {
      property: 'x-post',
      message: `The post at "${xPage}" is copied (copies/x/1700000000000000000.json): commit the copy with the post`,
    },
  ])
})

test('a copy is not written of a post the network does not show, nor over one that exists', async () => {
  const saved: string[] = []
  const saveCopy = (path: string) => {
    saved.push(path)
  }
  for (const answer of [{ status: 404 }, { status: 502 }]) {
    const { fetchJson } = networks({ [xAsked]: answer })
    await processor(kept(shown(xPage)), { ...options, fetchJson, saveCopy })
  }
  const author = { ...alice, labels: [{ val: '!no-unauthenticated' }] }
  const { fetchJson } = networks(bluesky(blueskyPost({}, { author })))
  await processor(kept(shown(page)), { ...options, fetchJson, saveCopy })
  await processor(kept(shown(page)), {
    ...options,
    fetchJson: networks(bluesky()).fetchJson,
    loadCopy: () => blueskyCopy,
    saveCopy,
  })

  assert.deepEqual(saved, [])
})

test('a build to deploy fails on a post that wants a copy and has none', async () => {
  const { fetchJson } = networks({ [xAsked]: ok(xPost()) })
  await assert.rejects(
    processor(kept(shown(xPage)), {
      ...options,
      fetchJson,
      loadCopy: () => undefined,
      requireCopies: true,
    }),
    new RegExp(
      `The post at "${xPage}" is to be copied and has no copy \\(copies/x/1700000000000000000\\.json\\): .*; commit and push it to deploy`,
    ),
  )
  // With its copy, or without :copy:, it does not
  await processor(kept(shown(xPage)), {
    ...options,
    fetchJson,
    loadCopy: () => blueskyCopy,
    requireCopies: true,
  })
  await processor(shown(xPage), { ...options, fetchJson, requireCopies: true })
})

/*
 * margin.at
 */

const noteUri = `at://${did}/at.margin.note/${key}`
const notePage = `https://margin.at/alice.example/note/${key}`
const notePermanent = `https://margin.at/${did}/note/${key}`
const noteAsked = `https://slingshot.microcosm.blue/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=at.margin.note&rkey=${key}`
const profileAsked = `${api}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`
const linksAsked = `https://constellation.microcosm.blue/links/all?target=${encodeURIComponent(noteUri)}`

function marginNote(fields: object = {}) {
  return {
    $type: 'at.margin.note',
    createdAt: '2026-12-01T23:20:41Z',
    motivation: 'commenting',
    body: { format: 'text/plain', value: 'What Alice thinks of it.' },
    target: {
      source: 'https://example.com/an-article#a-section',
      title: 'An article',
      selector: {
        type: 'TextQuoteSelector',
        exact: 'the words picked out',
        prefix: 'A long context, which runs\nover lines before ',
        suffix: ', and after them, on and on.',
      },
    },
    ...fields,
  }
}

function margin(
  note: object | null = marginNote(),
  links: Answer | Error = ok({ links: {} }),
  author: object = alice,
) {
  return {
    [handleAsked]: ok({ did }),
    [noteAsked]: note
      ? ok({ uri: noteUri, cid: 'bafy', value: note })
      : {
          status: 400,
          body: { error: 'RecordNotFound', message: 'Could not locate record' },
        },
    [profileAsked]: ok(author),
    [linksAsked]: links,
  }
}

test('a note of margin.at is shown with who wrote it, the page it is about and the words it picks out', async () => {
  const { html, messages, asked } = await render(shown(notePage), margin())

  assert.equal(
    html,
    `<figure class="network-post" data-network="margin"><figcaption>` +
      `<img src="https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:alice/picture" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="network-post-avatar" width="40" height="40">` +
      `<span class="network-post-who"><a class="network-post-name" href="https://margin.at/profile/${did}" rel="noopener">Alice</a></span> ` +
      `<span class="network-post-posted">@alice.example · <a href="${notePermanent}" rel="noopener"><time datetime="2026-12-01T23:20:41Z">December 1, 2026</time> on\u00a0margin.at</a></span>` +
      `</figcaption><blockquote cite="${notePermanent}">` +
      `<div class="network-post-target"><p class="network-post-target-page"><a href="https://example.com/an-article#a-section" rel="noopener">example.com/an-article</a></p>` +
      `<blockquote class="network-post-passage" cite="https://example.com/an-article#a-section"><p><a href="https://example.com/an-article#:~:text=over%20lines%20before-,the%20words%20picked%20out,-%2C%20and%20after" rel="noopener">the words picked out</a></p></blockquote></div>` +
      `<p>What Alice thinks of it.</p></blockquote>` +
      // What a reader does to it on margin.at: an annotation is replied to
      `<div class="network-post-foot"><a class="network-post-action" data-action="reply" href="${notePermanent}" rel="noopener">Reply</a></div></figure>`,
  )
  assert.deepEqual(messages, {})
  assert.deepEqual(asked, [handleAsked, noteAsked, profileAsked, linksAsked])
})

test('a bookmark names the page alone, and a highlight the words alone, each said as the mentions say it', async () => {
  const bookmark = await render(
    shown(notePage),
    margin(
      marginNote({
        motivation: 'bookmarking',
        body: undefined,
        target: { source: 'https://example.com/' },
      }),
    ),
  )
  assert.match(
    bookmark.html,
    /^<figure class="network-post" data-network="margin" data-kind="bookmark">.*<div class="network-post-target"><p class="network-post-target-page"><a href="https:\/\/example\.com\/" rel="noopener">example\.com<\/a><\/p><\/div><p class="record-kind network-post-kind" data-kind="bookmark">Bookmarked<\/p><\/blockquote>.*>Reply<\/a><\/div><\/figure>$/,
  )

  // A highlight is annotated; so is a note with words picked out and none
  // of its author's, whatever it says it is for
  for (const note of [
    marginNote({ motivation: 'highlighting', body: undefined }),
    marginNote({ motivation: undefined, body: undefined }),
  ]) {
    const highlight = await render(shown(notePage), margin(note))
    assert.match(
      highlight.html,
      /^<figure class="network-post" data-network="margin" data-kind="highlight">.*the words picked out<\/a><\/p><\/blockquote><\/div><p class="record-kind network-post-kind" data-kind="highlight">Highlighted<\/p><\/blockquote><div class="network-post-foot"><a class="network-post-action" data-action="annotate" href="[^"]+" rel="noopener">Annotate<\/a><\/div><\/figure>$/,
    )
  }
})

test('a note of margin.at shows its likes and its replies, as margin.at counts them', async () => {
  const links = ok({
    links: {
      'at.margin.like': { '.subject.uri': { records: 3, distinct_dids: 3 } },
      'at.margin.reply': { '.parent.uri': { records: 1, distinct_dids: 1 } },
    },
  })
  const { html } = await render(shown(notePage), margin(marginNote(), links))

  assert.match(
    html,
    /<p class="network-post-counts" title="As margin\.at counted when this page was built"><span class="network-post-count" data-count="likes">3<span class="network-post-count-words"> likes · <\/span><\/span><span class="network-post-count" data-count="replies">1<span class="network-post-count-words"> reply<\/span><\/span><\/p><a class="network-post-action"[^>]*>Reply<\/a><\/div><\/figure>$/,
  )
})

test('a note whose counts cannot be read is shown without them', async () => {
  for (const links of [new Error('no connection'), { status: 503 }]) {
    const { html, messages } = await render(
      shown(notePage),
      margin(marginNote(), links),
    )
    assert.ok(html.includes('<p>What Alice thinks of it.</p>'))
    assert.ok(!html.includes('network-post-counts'))
    assert.deepEqual(messages, {})
  }
})

test('a note margin.at no longer has is the link to it, over what was written of it', async () => {
  const { html, messages } = await render(
    shown(notePage, 'What it said.'),
    margin(null),
  )

  assert.equal(
    html,
    `<figure class="network-post network-post-unread" data-network="margin"><figcaption>` +
      `<a href="${notePage}" rel="noopener">A note by @alice.example on margin.at</a>` +
      `<span class="network-post-notice"> (no longer found there)</span></figcaption>` +
      `<blockquote cite="${notePage}"><p>What it said.</p></blockquote></figure>`,
  )
  assert.deepEqual(messages.warnings, [
    {
      property: 'margin-note',
      message: `margin.at no longer has the post at "${notePage}"`,
    },
  ])
})

test('a note whose author shows theirs to signed-in accounts only is not shown', async () => {
  const hidden = { ...alice, labels: [{ val: '!no-unauthenticated' }] }
  const { html } = await render(
    shown(notePage),
    margin(marginNote(), ok({ links: {} }), hidden),
  )
  assert.ok(html.includes('(shown there to signed-in accounts only)'))
  assert.ok(!html.includes('What Alice thinks of it.'))
})

test('a note is named by its page or its record, and a post of another network names its directive', async () => {
  const { messages } = await render(
    [`:::{margin-note} ${page}\n:::`, `:::{bsky-post} ${notePage}\n:::`].join(
      '\n\n',
    ),
    {},
  )
  assert.deepEqual(messages.errors, [
    {
      property: 'margin-note',
      message: `A note of margin.at is named by the address of its page (https://margin.at/…/note/…) or of its record (at://…/at.margin.note/…): "${page}" is a post of Bluesky, which {bsky-post} shows`,
    },
    {
      property: 'bsky-post',
      message: `A post of Bluesky is named by the address of its page (https://bsky.app/profile/…/post/…) or of its record (at://…/app.bsky.feed.post/…): "${notePage}" is a note of margin.at, which {margin-note} shows`,
    },
  ])
})

test('a feed carries a note without what is done to it on margin.at', async () => {
  const { html } = await render(
    shown(notePage),
    margin(marginNote({ motivation: 'highlighting', body: undefined })),
  )
  const feed = feedContent(html, 'https://example.com/posts/a-post')
  assert.ok(!feed.includes('Annotate'))
  assert.ok(feed.includes('>Highlighted</p>'))

  const markdown = feedMarkdown(feed)
  assert.ok(markdown.includes(')”\n\nHighlighted\n'), markdown)
})

test('as GFM, a note is who wrote it, the page and the words it picks out, then its text', async () => {
  const { html } = await render(shown(notePage), margin())
  const markdown = feedMarkdown(
    feedContent(html, 'https://example.com/posts/a-post'),
  )
  assert.equal(
    markdown,
    `[Alice](https://margin.at/profile/${did}) @alice.example · [December 1, 2026 on\u00a0margin.at](${notePermanent})\n\n` +
      'On [example.com/an-article](https://example.com/an-article#a-section): “[the words picked out](https://example.com/an-article#:~:text=over%20lines%20before-,the%20words%20picked%20out,-%2C%20and%20after)”\n\n' +
      '> What Alice thinks of it.\n',
  )
})

test('quotes and posts start together and report failures in source order within each group', async () => {
  const first = 'https://example.com/first'
  const second = 'https://example.com/second'
  const quote = (url: string) => `:::{linked-quote} ${url}#:~:text=words\n:::`
  const started: string[] = []
  const gate = Promise.withResolvers<void>()
  const rendered = processor(
    [quote(first), quote(second), shown(xPage), shown(page)].join('\n\n'),
    {
      ...options,
      async fetchPage(url) {
        started.push(url)
        if (url === first) await gate.promise
        throw new Error(url)
      },
      async fetchJson(url) {
        started.push(url)
        if (url === xAsked) await gate.promise
        throw new Error(url)
      },
    },
  )
  await new Promise<void>((resolve) => setImmediate(resolve))
  const beforeRelease = [...started]
  gate.resolve()
  const { warnings } = (await rendered).messages
  assert.deepEqual(beforeRelease, [first, second, xAsked, handleAsked])
  assert.deepEqual(
    warnings?.map(({ property }) => property),
    ['quote', 'quote', 'x-post', 'bsky-post'],
  )
  assert.ok(warnings?.[0].message.includes(first))
  assert.ok(warnings?.[1].message.includes(second))
})

test('a Margin note requests counts while its author is pending', async () => {
  const gate = Promise.withResolvers<void>()
  const { asked, fetchJson } = networks(margin())
  const rendered = processor(shown(notePage), {
    ...options,
    async fetchJson(address) {
      const response = fetchJson(address)
      if (address === profileAsked) await gate.promise
      return response
    },
  })
  await new Promise<void>((resolve) => setImmediate(resolve))
  const beforeProfile = [...asked]
  gate.resolve()
  const { messages } = await rendered
  assert.deepEqual(beforeProfile, [
    handleAsked,
    noteAsked,
    profileAsked,
    linksAsked,
  ])
  assert.deepEqual(messages, {})
})
