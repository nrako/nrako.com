import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  linkedAddress,
  linkedPassages,
  readMentions,
  tidTime,
  type Fetch,
  type MentionsSubject,
} from '../../src/lib/mentions.ts'
import { textDirectives, textFragment } from '../../src/lib/textDirectives.ts'

const SITE = 'did:plc:site'
const FRIEND = 'did:plc:friend'
const STRANGER = 'did:plc:stranger'
const PDS = 'https://pds.example'
const PAGE = 'https://example.com/posts/a-post'
const VERSION = 'https://example.com/posts/a-post/1a2b3c4'
const DOCUMENT = `at://${SITE}/site.standard.document/3n3megwhs3sk4`
const ANNOUNCEMENT = `at://${SITE}/app.bsky.feed.post/3n3kb7cdeas2u`

const subject: MentionsSubject = {
  siteDid: SITE,
  page: PAGE,
  permalinks: [VERSION],
  documentUri: DOCUMENT,
  announcementUri: ANNOUNCEMENT,
}

// Keys made at 2026-12-01: a like made then is younger than these records
const KEY = '3n3nfd3rkfv2v'
const OLD_KEY = '3kzn3sh4x5d2s'

/**
 * An answer's JSON, its status, `down` for a host that cannot be reached or
 * `hangs` for one that never answers
 */
type Routes = Record<string, unknown>

/**
 * A `fetch` that answers from routes, by the method or path and its query
 * as the code asks for it, and records what was asked
 */
function services(routes: Routes): { fetch: Fetch; asked: string[] } {
  const asked: string[] = []
  const fetch: Fetch = async (address) => {
    asked.push(address)
    const { origin, pathname, searchParams } = new URL(address)
    const keys = [
      `${origin}${pathname}?${searchParams}`,
      `${origin}${pathname}`,
    ]
    const key = keys.find((candidate) => candidate in routes)
    const answer = key === undefined ? 404 : routes[key]
    if (answer === 'down') throw new TypeError('Failed to fetch')
    if (answer === 'hangs') return new Promise<Response>(() => {})
    if (typeof answer === 'number') return new Response('', { status: answer })
    return Response.json(answer)
  }
  return { fetch, asked }
}

const C = 'https://constellation.microcosm.blue'
const rec = (did: string, rkey: string, collection = 'app.bsky.feed.post') => ({
  did,
  collection,
  rkey,
})
const q = (query: Record<string, string>) => new URLSearchParams(query)

function post(
  author: string,
  rkey: string,
  link: string,
  extra: Record<string, unknown> = {},
) {
  return {
    uri: `at://${author}/app.bsky.feed.post/${rkey}`,
    author: { did: author, handle: `${author.slice(8)}.example` },
    record: {
      text: `Words of ${author.slice(8)}`,
      createdAt: '2026-12-01T10:00:00Z',
      facets: [
        {
          features: [{ $type: 'app.bsky.richtext.facet#link', uri: link }],
        },
      ],
      embed: { external: { uri: link } },
      ...extra,
    },
  }
}

function routes(overrides: Routes = {}): Routes {
  const passage = `${PAGE}#:~:text=the%20passage`
  return {
    // Two paths of one post, and a note, on the page; a post on a version
    [`${C}/links/all?${q({ target: PAGE })}`]: {
      links: {
        'app.bsky.feed.post': {
          '.embed.external.uri': { records: 2, distinct_dids: 2 },
          '.facets[].features[app.bsky.richtext.facet#link].uri': {
            records: 2,
            distinct_dids: 2,
          },
        },
        'at.margin.note': {
          '.target.source': { records: 2, distinct_dids: 2 },
        },
      },
    },
    [`${C}/links/all?${q({ target: VERSION })}`]: {
      links: {
        'app.bsky.feed.post': {
          '.embed.external.uri': { records: 1, distinct_dids: 1 },
        },
      },
    },
    [`${C}/links/all?${q({ target: DOCUMENT })}`]: {
      links: {
        'app.standard-reader.read': {
          '.subject': { records: 4, distinct_dids: 4 },
        },
        'site.standard.graph.recommend': {
          '.document': { records: 3, distinct_dids: 2 },
        },
        // A post that links with a query, by the document its card names
        'app.bsky.feed.post': {
          '.embed.external.associatedRefs[com.atproto.repo.strongRef].uri': {
            records: 2,
            distinct_dids: 2,
          },
        },
      },
    },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'app.bsky.feed.post:embed.external.uri', limit: '100' })}`]:
      { records: [rec(SITE, 'announce'), rec(FRIEND, KEY)] },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'app.bsky.feed.post:facets[].features[app.bsky.richtext.facet#link].uri', limit: '100' })}`]:
      { records: [rec(SITE, 'announce'), rec(FRIEND, KEY)] },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: VERSION, source: 'app.bsky.feed.post:embed.external.uri', limit: '100' })}`]:
      { records: [rec(STRANGER, KEY)] },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: DOCUMENT, source: 'app.bsky.feed.post:embed.external.associatedRefs[com.atproto.repo.strongRef].uri', limit: '100' })}`]:
      { records: [rec(STRANGER, 'withquery'), rec(FRIEND, KEY)] },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: DOCUMENT, source: 'site.standard.graph.recommend:document', limit: '100' })}`]:
      {
        records: [
          rec(FRIEND, KEY, 'site.standard.graph.recommend'),
          rec(STRANGER, KEY, 'site.standard.graph.recommend'),
          rec(STRANGER, 'second', 'site.standard.graph.recommend'),
        ],
      },
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
      {
        records: [
          { did: SITE, rkey: KEY },
          { did: STRANGER, rkey: KEY },
        ],
      },
    [`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${q({ q: '*', url: PAGE, limit: '100' })}`]:
      {
        posts: [
          post(SITE, 'announce', PAGE),
          post(FRIEND, KEY, passage),
          post(FRIEND, 'reply', passage, {
            reply: {
              root: { uri: ANNOUNCEMENT },
              parent: { uri: ANNOUNCEMENT },
            },
          }),
        ],
      },
    [`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${q({ q: '*', url: VERSION, limit: '100' })}`]:
      {
        posts: [
          post(STRANGER, KEY, `${VERSION}#:~:text=another-,passage,-here`),
        ],
      },
    [`https://plc.directory/${SITE}`]: {
      service: [{ id: '#atproto_pds', serviceEndpoint: PDS }],
    },
    [`https://plc.directory/${STRANGER}`]: {
      service: [{ id: '#atproto_pds', serviceEndpoint: PDS }],
    },
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.graph.follow', limit: '100' })}`]:
      { records: [{ value: { subject: FRIEND } }] },
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
      { records: [] },
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'at.margin.like', limit: '100' })}`]:
      { records: [] },
    [`${PDS}/xrpc/com.atproto.repo.getRecord?${q({ repo: SITE, collection: 'at.margin.note', rkey: KEY })}`]:
      {
        value: {
          target: {
            source: PAGE,
            selector: {
              type: 'TextQuoteSelector',
              exact: 'my passage',
              prefix: 'words\nbefore the start of',
              suffix: ', and after it. More',
            },
          },
          body: { value: 'What I think' },
          createdAt: '2026-12-01T23:00:00Z',
        },
      },
    [`${PDS}/xrpc/com.atproto.repo.getRecord?${q({ repo: STRANGER, collection: 'at.margin.note', rkey: KEY })}`]:
      {
        value: {
          target: {
            source: PAGE,
            selector: { type: 'TextQuoteSelector', exact: 'their passage' },
          },
          body: { value: 'Unvalidated words' },
          createdAt: '2026-12-01T22:00:00Z',
        },
      },
    'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles': {
      profiles: [{ did: SITE, handle: 'site.example' }],
    },
    ...overrides,
  }
}

const strangerNote = `at://${STRANGER}/at.margin.note/${KEY}`
const strangerPost = `at://${STRANGER}/app.bsky.feed.post/${KEY}`

test('a TID says when its record was made', () => {
  assert.equal(
    new Date(tidTime(KEY) ?? 0).toISOString().slice(0, 16),
    '2026-12-01T23:23',
  )
  assert.equal(tidTime('self'), undefined)
})

test('a text fragment names a passage as it reads back', () => {
  const directive = {
    prefix: 'one, two',
    start: 'a - passage & more',
    end: 'its end',
    suffix: 'after',
  }
  const fragment = textFragment(directive)
  assert.equal(
    fragment,
    '#:~:text=one%2C%20two-,a%20%2D%20passage%20%26%20more,its%20end,-after',
  )
  assert.deepEqual(textDirectives(fragment.slice(1)), [directive])
  assert.equal(textFragment({ start: 'alone' }), '#:~:text=alone')
})

test('the passages of a link are those of the post, each once', () => {
  assert.deepEqual(
    linkedPassages(
      [
        `${PAGE}#:~:text=one`,
        `${PAGE}#:~:text=one`,
        `${PAGE}/#:~:text=another%20page`,
        'https://elsewhere.example/#:~:text=elsewhere',
        `${PAGE}#a-section`,
        `${VERSION}#:~:text=two`,
      ],
      [PAGE, VERSION],
    ).map(({ start }) => start),
    ['one', 'two'],
  )
})

test('a link names the address of its passages, without its fragment', () => {
  assert.equal(
    linkedAddress(
      [
        `${PAGE}#a-section`,
        'https://elsewhere.example/#:~:text=elsewhere',
        `${VERSION}#:~:text=two`,
        `${PAGE}#:~:text=one`,
      ],
      [PAGE, VERSION],
    ),
    VERSION,
  )
  assert.equal(linkedAddress([PAGE, `${PAGE}#top`], [PAGE]), undefined)
})

test('records are counted once, whatever the path or address', async () => {
  const { fetch, asked } = services(routes())
  const mentions = await readMentions(fetch, subject)
  // Two posts linked from their text and their card, two notes, a post on a
  // version, and a post that names the document only: the other one that
  // does is already counted
  assert.equal(mentions.mentions, 6)
  // A read is not a recommendation; one account can write two
  assert.equal(mentions.recommendations, 3)
  // Nor is it a mention: its records are not even listed
  assert.ok(!asked.some((address) => address.includes('standard-reader')))
})

test("only the site's, a followed account's and a liked record's passages show", async () => {
  const { fetch, asked } = services(routes())
  const { shown, waiting } = await readMentions(fetch, subject)

  assert.deepEqual(
    shown.map(({ uri }) => uri),
    [
      `at://${SITE}/at.margin.note/${KEY}`,
      `at://${FRIEND}/app.bsky.feed.post/${KEY}`,
    ],
  )
  const [note, friend] = shown
  assert.equal(note?.handle, 'site.example')
  assert.equal(note?.text, 'What I think')
  // A few words of context, which a text directive matches within a block
  assert.deepEqual(note?.passages, [
    { prefix: 'the start of', start: 'my passage', suffix: ', and after' },
  ])
  assert.equal(note?.address, PAGE)
  assert.equal(friend?.text, 'Words of friend')
  assert.deepEqual(
    friend?.passages.map(({ start }) => start),
    ['the passage'],
  )
  assert.equal(friend?.address, PAGE)

  // A reply to the announcement is in the reactions; the announcement names
  // no passage
  assert.deepEqual(
    waiting.map(({ uri }) => uri).sort(),
    [strangerPost, strangerNote].sort(),
  )
  // The page never reads the words of a note that waits
  assert.ok(
    !asked.some((address) =>
      address.includes(`repo=${encodeURIComponent(STRANGER)}`),
    ),
  )
  assert.equal(waiting.find(({ uri }) => uri === strangerNote)?.text, undefined)
})

test('a like makes a record show, and nothing else', async () => {
  const liked = routes({
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
      {
        records: [
          {
            uri: `at://${SITE}/app.bsky.feed.like/${KEY}`,
            value: { subject: { uri: strangerPost } },
          },
        ],
      },
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'at.margin.like', limit: '100' })}`]:
      {
        records: [
          {
            uri: `at://${SITE}/at.margin.like/${KEY}`,
            value: { subject: { uri: strangerNote } },
          },
        ],
      },
  })
  const { shown, waiting, site } = await readMentions(
    services(liked).fetch,
    subject,
  )
  assert.ok(shown.some(({ uri }) => uri === strangerPost))
  const note = shown.find(({ uri }) => uri === strangerNote)
  assert.equal(note?.text, 'Unvalidated words')
  // And marked in the post's text, as the like says
  assert.equal(note?.marked, true)
  assert.equal(note?.liked, true)
  // And who likes it, asked with the note's author
  assert.equal(site?.handle, 'site.example')
  assert.deepEqual(waiting, [])
})

test('likes are read back to the oldest record that needs one', async () => {
  const like = (rkey: string, page: number) => ({
    uri: `at://${SITE}/app.bsky.feed.like/${rkey}`,
    value: { subject: { uri: `at://${FRIEND}/app.bsky.feed.post/${page}` } },
  })
  const { fetch, asked } = services(
    routes({
      [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
        { records: [like(KEY, 1), like(OLD_KEY, 2)], cursor: OLD_KEY },
    }),
  )
  await readMentions(fetch, subject)
  assert.ok(!asked.some((address) => address.includes(`cursor=${OLD_KEY}`)))
})

test("no like is read when every passage is the site's own", async () => {
  const { fetch, asked } = services(
    routes({
      [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
        { records: [{ did: SITE, rkey: KEY }] },
      [`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${q({ q: '*', url: PAGE, limit: '100' })}`]:
        { posts: [post(SITE, 'announce', PAGE)] },
      [`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${q({ q: '*', url: VERSION, limit: '100' })}`]:
        { posts: [] },
    }),
  )
  const { shown } = await readMentions(fetch, subject)
  assert.equal(shown[0]?.marked, true)
  assert.ok(!asked.some((address) => address.includes('like')))
})

const friendPost = `at://${FRIEND}/app.bsky.feed.post/${KEY}`

test("the site's own passages are marked without a like, a followed account's only with one", async () => {
  const { fetch, asked } = services(routes())
  const { shown } = await readMentions(fetch, subject)
  const marked = (uri: string) => shown.find((entry) => entry.uri === uri)
  assert.equal(marked(`at://${SITE}/at.margin.note/${KEY}`)?.marked, true)
  // Shown, since the site follows its author, and not marked
  assert.ok(marked(friendPost))
  assert.equal(marked(friendPost)?.marked, undefined)
  // Neither has a heart: the site's own needs none, and the follow is no like
  assert.equal(marked(`at://${SITE}/at.margin.note/${KEY}`)?.liked, undefined)
  assert.equal(marked(friendPost)?.liked, undefined)
  // Nothing liked: the site's account is not named
  assert.equal((await readMentions(fetch, subject)).site, undefined)
  // Only strangers would need a like to show: the likes are read for the
  // followed account's passage all the same
  assert.ok(asked.some((address) => address.includes('app.bsky.feed.like')))

  const liked = routes({
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
      { records: [{ did: SITE, rkey: KEY }] },
    [`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${q({ q: '*', url: VERSION, limit: '100' })}`]:
      { posts: [] },
    [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
      {
        records: [
          {
            uri: `at://${SITE}/app.bsky.feed.like/${KEY}`,
            value: { subject: { uri: friendPost } },
          },
        ],
      },
  })
  const withLike = await readMentions(services(liked).fetch, subject)
  assert.equal(
    withLike.shown.find((entry) => entry.uri === friendPost)?.marked,
    true,
  )
  assert.equal(
    withLike.shown.find((entry) => entry.uri === friendPost)?.liked,
    true,
  )
})

test('what can be read shows when a source cannot be', async () => {
  const withoutIndex = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.startsWith(C) ? 'down' : value,
    ]),
  )
  const unindexed = await readMentions(services(withoutIndex).fetch, subject)
  assert.equal(unindexed.mentions, undefined)
  assert.ok(unindexed.unread.length > 0)
  assert.ok(unindexed.unread.every((address) => address.startsWith(C)))
  assert.equal(unindexed.recommendations, undefined)
  assert.deepEqual(
    unindexed.shown.map(({ source }) => source),
    ['Bluesky'],
  )

  const withoutSearch = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.includes('searchPosts') ? 503 : value,
    ]),
  )
  const unsearched = await readMentions(services(withoutSearch).fetch, subject)
  assert.equal(unsearched.mentions, 6)
  assert.ok(unsearched.unread.length > 0)
  assert.ok(
    unsearched.unread.every((address) => address.includes('searchPosts')),
  )
  assert.deepEqual(
    unsearched.shown.map(({ source }) => source),
    ['margin.at'],
  )

  // Without the account's server, only its own passages are known to be
  // trusted
  const withoutServer = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.startsWith(PDS) ? 'down' : value,
    ]),
  )
  const untrusted = await readMentions(services(withoutServer).fetch, subject)
  assert.ok(untrusted.shown.every(({ author }) => author === SITE))
})

test('a source that never answers is left out as one that fails', async () => {
  const hanging = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.startsWith(C) ? 'hangs' : value,
    ]),
  )
  const read = await readMentions(services(hanging).fetch, subject, {
    timeout: 20,
  })
  assert.equal(read.mentions, undefined)
  assert.deepEqual(
    read.shown.map(({ source }) => source),
    ['Bluesky'],
  )
  assert.ok(read.unread.length > 0)
  assert.ok(read.unread.every((address) => address.startsWith(C)))
})

test('everything is read when every source answers, if only with a 404', async () => {
  // Nothing is routed for some addresses: they answer 404, which is an answer
  const read = await readMentions(services(routes()).fetch, subject)
  assert.deepEqual(read.unread, [])

  const limited = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.startsWith('https://plc.directory') ? 429 : value,
    ]),
  )
  const refused = await readMentions(services(limited).fetch, subject)
  assert.ok(
    refused.unread.some((address) =>
      address.startsWith('https://plc.directory'),
    ),
  )
})
