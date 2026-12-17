import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  annotations,
  BLUESKY_MODERATION,
  hasOwnDomain,
  levelOf,
  linkedAddress,
  linkedPassages,
  NOT_PUBLIC,
  readMentions,
  searchDomain,
  NOTES_READ,
  textParts,
  withoutLinks,
  tidTime,
  type Author,
  type Fetch,
  type LevelContext,
  type MentionsSubject,
  type Read,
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
const SEARCH = `https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${new URLSearchParams({ q: '*', domain: 'example.com', limit: '100' })}`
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
    // A note of each on the page; Bluesky's posts are the search's
    [`${C}/links/all?${q({ target: PAGE })}`]: {
      links: {
        'app.bsky.feed.post': {
          '.embed.external.uri': { records: 2, distinct_dids: 2 },
        },
        'at.margin.note': {
          '.target.source': { records: 2, distinct_dids: 2 },
        },
      },
    },
    [`${C}/links/all?${q({ target: VERSION })}`]: { links: {} },
    [`${C}/links/all?${q({ target: DOCUMENT })}`]: {
      links: {
        'app.standard-reader.read': {
          '.subject': { records: 4, distinct_dids: 4 },
        },
        'site.standard.graph.recommend': {
          '.document': { records: 3, distinct_dids: 2 },
        },
        'app.bsky.feed.post': {
          '.embed.external.associatedRefs[com.atproto.repo.strongRef].uri': {
            records: 2,
            distinct_dids: 2,
          },
        },
      },
    },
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
          { did: SITE, collection: 'at.margin.note', rkey: KEY },
          { did: STRANGER, collection: 'at.margin.note', rkey: KEY },
        ],
      },
    [SEARCH]: {
      posts: [
        post(SITE, 'announce', PAGE),
        post(FRIEND, KEY, passage),
        post(FRIEND, 'reply', passage, {
          reply: {
            root: { uri: ANNOUNCEMENT },
            parent: { uri: ANNOUNCEMENT },
          },
        }),
        post(STRANGER, KEY, `${VERSION}#:~:text=another-,passage,-here`),
        // A query and a fragment: the page all the same
        post(STRANGER, 'withquery', `${PAGE}?x=1#:~:text=queried`),
        // Another page of the site
        post(STRANGER, 'elsewhere', 'https://example.com/posts/another'),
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
const strangerQueried = `at://${STRANGER}/app.bsky.feed.post/withquery`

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

test('the passages of a link are those of the post, whatever its query, each once', () => {
  assert.deepEqual(
    linkedPassages(
      [
        `${PAGE}#:~:text=one`,
        `${PAGE}#:~:text=one`,
        `${PAGE}/?utm_source=x#:~:text=a%20slash`,
        `${PAGE}-not#:~:text=another%20page`,
        'https://elsewhere.example/#:~:text=elsewhere',
        `${PAGE}#a-section`,
        `${VERSION}#:~:text=two`,
      ],
      [PAGE, VERSION],
    ).map(({ start }) => start),
    ['one', 'a slash', 'two'],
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
  assert.equal(linkedAddress([`${PAGE}?x=1#:~:text=a`], [PAGE]), PAGE)
})

test('every mention is listed once, Bluesky posts by one search of the domain', async () => {
  const { fetch, asked } = services(routes())
  const mentions = await readMentions(fetch, subject)
  // Five posts that link the page or a version, a query included, but not
  // another page of the site, and two notes
  assert.equal(mentions.mentions, 7)
  assert.equal(mentions.listed.length, 7)
  assert.ok(mentions.listed.some(({ uri }) => uri.endsWith('/withquery')))
  // A read is not a recommendation; one account can write two
  assert.equal(mentions.recommendations, 3)
  // Nor is it a mention: its records are not even listed
  assert.ok(!asked.some((address) => address.includes('standard-reader')))
  // Bluesky is asked once, and the index only for other apps
  assert.deepEqual(
    asked.filter((address) => address.includes('searchPosts')),
    [SEARCH],
  )
  assert.ok(
    !asked.some(
      (address) =>
        address.includes('getBacklinks') &&
        address.includes('app.bsky.feed.post'),
    ),
  )
})

test("only the site's, a followed account's and a liked record's passages show", async () => {
  const { fetch, asked } = services(routes())
  const { listed, waiting } = await readMentions(fetch, subject)
  const shown = annotations(listed)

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
    friend?.passages?.map(({ start }) => start),
    ['the passage'],
  )
  assert.equal(friend?.address, PAGE)

  // A reply to the announcement is in the reactions; the announcement names
  // no passage. A link with a query names the page's passage
  assert.deepEqual(
    waiting.map(({ uri }) => uri).sort(),
    [strangerPost, strangerNote, strangerQueried].sort(),
  )
  assert.equal(
    waiting.find(({ uri }) => uri === strangerQueried)?.address,
    PAGE,
  )
  // The page never reads the words of a note that waits
  assert.ok(
    !asked.some((address) =>
      address.includes(`repo=${encodeURIComponent(STRANGER)}`),
    ),
  )
  assert.equal(waiting.find(({ uri }) => uri === strangerNote)?.text, undefined)
})

test("the site's own reply to the announcement annotates the post", async () => {
  const search = routes()[SEARCH] as { posts: unknown[] }
  const own = post(SITE, 'ownreply', `${PAGE}#:~:text=my%20words`, {
    reply: { root: { uri: ANNOUNCEMENT }, parent: { uri: ANNOUNCEMENT } },
  })
  const { listed } = await readMentions(
    services(routes({ [SEARCH]: { posts: [...search.posts, own] } })).fetch,
    subject,
  )
  const shown = annotations(listed)
  const mine = shown.find(({ uri }) => uri === own.uri)
  assert.deepEqual(
    mine?.passages?.map(({ start }) => start),
    ['my words'],
  )
  assert.equal(listed.find(({ uri }) => uri === own.uri)?.marked, true)
  // A followed account's reply is still the reactions'
  assert.ok(
    !shown.some(({ uri }) => uri === `at://${FRIEND}/app.bsky.feed.post/reply`),
  )
})

test('a reply to the announcement the site likes annotates the post', async () => {
  const reply = `at://${FRIEND}/app.bsky.feed.post/reply`
  const { listed } = await readMentions(
    services(
      routes({
        [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
          {
            records: [
              {
                uri: `at://${SITE}/app.bsky.feed.like/${KEY}`,
                value: { subject: { uri: reply } },
              },
            ],
          },
      }),
    ).fetch,
    subject,
  )
  const liked = annotations(listed).find(({ uri }) => uri === reply)
  assert.deepEqual(
    liked?.passages?.map(({ start }) => start),
    ['the passage'],
  )
  assert.equal(liked?.marked, true)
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
  const { listed, waiting, site } = await readMentions(
    services(liked).fetch,
    subject,
  )
  const shown = annotations(listed)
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

test('a list ends at a page shorter than asked for', async () => {
  const like = (rkey: string) => ({
    uri: `at://${SITE}/app.bsky.feed.like/${rkey}`,
    value: { subject: { uri: `at://${FRIEND}/app.bsky.feed.post/${rkey}` } },
  })
  const { fetch, asked } = services(
    routes({
      [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
        {
          records: Array.from({ length: 100 }, (_, index) => like(`k${index}`)),
          cursor: 'next',
        },
      [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100', cursor: 'next' })}`]:
        { records: [like(OLD_KEY)], cursor: 'last' },
    }),
  )
  await readMentions(fetch, subject)
  assert.ok(asked.some((address) => address.includes('cursor=next')))
  assert.ok(!asked.some((address) => address.includes('cursor=last')))
})

test("no like is read when every passage is the site's own", async () => {
  const { fetch, asked } = services(
    routes({
      [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
        { records: [rec(SITE, KEY, 'at.margin.note')] },
      [SEARCH]: { posts: [post(SITE, 'announce', PAGE)] },
    }),
  )
  const shown = annotations((await readMentions(fetch, subject)).listed)
  assert.equal(shown[0]?.marked, true)
  assert.ok(!asked.some((address) => address.includes('like')))
})

const friendPost = `at://${FRIEND}/app.bsky.feed.post/${KEY}`

test("the site's own passages are marked without a like, a followed account's only with one", async () => {
  const { fetch, asked } = services(routes())
  const shown = annotations((await readMentions(fetch, subject)).listed)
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
  // The likes are read for the followed account's passage all the same
  assert.ok(asked.some((address) => address.includes('app.bsky.feed.like')))

  const liked = routes({
    [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
      { records: [rec(SITE, KEY, 'at.margin.note')] },
    [SEARCH]: {
      posts: [
        post(SITE, 'announce', PAGE),
        post(FRIEND, KEY, `${PAGE}#:~:text=the%20passage`),
      ],
    },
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
    annotations(withLike.listed).find((entry) => entry.uri === friendPost)
      ?.marked,
    true,
  )
  assert.equal(
    annotations(withLike.listed).find((entry) => entry.uri === friendPost)
      ?.liked,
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
  // What the search found is counted
  assert.equal(unindexed.mentions, 5)
  assert.ok(unindexed.unread.length > 0)
  assert.ok(unindexed.unread.every((address) => address.startsWith(C)))
  assert.equal(unindexed.recommendations, undefined)
  assert.deepEqual(
    annotations(unindexed.listed).map(({ app }) => app),
    ['Bluesky'],
  )

  const withoutSearch = Object.fromEntries(
    Object.entries(routes()).map(([key, value]) => [
      key,
      key.includes('searchPosts') ? 503 : value,
    ]),
  )
  const unsearched = await readMentions(services(withoutSearch).fetch, subject)
  assert.equal(unsearched.mentions, 2)
  assert.ok(unsearched.unread.length > 0)
  assert.ok(
    unsearched.unread.every((address) => address.includes('searchPosts')),
  )
  assert.deepEqual(
    annotations(unsearched.listed).map(({ app }) => app),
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
  assert.ok(
    annotations(untrusted.listed).every(({ author }) => author === SITE),
  )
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
  assert.equal(read.mentions, 5)
  assert.deepEqual(
    annotations(read.listed).map(({ app }) => app),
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

// The four levels: what the site's account knows of a mention's author

const NOW = new Date('2026-12-04T12:00:00Z')
const recordOf = (author: string, rkey = KEY, labels?: Author['labels']) => ({
  uri: `at://${author}/app.bsky.feed.post/${rkey}`,
  author,
  labels,
})
const knowing = (overrides: Partial<LevelContext['trust']> = {}) => ({
  siteDid: SITE,
  trust: {
    follows: new Set([FRIEND]),
    liked: new Set<string>(),
    blocks: new Set<string>(),
    ...overrides,
  },
  ownDomains: new Set<string>(),
  now: NOW,
})
const fresh: Author = { did: STRANGER, createdAt: '2026-12-04T10:00:00Z' }

test('a mention is whole by what the site does: its own, a follow, a like', () => {
  assert.equal(levelOf(recordOf(SITE), undefined, knowing()).level, 'whole')
  assert.equal(levelOf(recordOf(FRIEND), undefined, knowing()).level, 'whole')
  const liked = recordOf(STRANGER)
  assert.equal(levelOf(liked, fresh, knowing()).level, 'link')
  assert.equal(
    levelOf(liked, fresh, knowing({ liked: new Set([liked.uri]) })).level,
    'whole',
  )
  // Any record of an author one of whose records is liked
  assert.equal(
    levelOf(
      recordOf(STRANGER, 'another'),
      fresh,
      knowing({ liked: new Set([liked.uri]) }),
    ).level,
    'whole',
  )
})

test('a block and a label of Bluesky’s moderation leave a mention out', () => {
  const blocked = knowing({
    follows: new Set([STRANGER]),
    blocks: new Set([STRANGER]),
    liked: new Set([recordOf(STRANGER).uri]),
  })
  assert.equal(levelOf(recordOf(STRANGER), fresh, blocked).level, 'out')
  const moderation = [{ src: BLUESKY_MODERATION, val: 'spam' }]
  assert.equal(
    levelOf(recordOf(FRIEND, KEY, moderation), undefined, knowing()).level,
    'out',
  )
  assert.equal(
    levelOf(recordOf(FRIEND), { did: FRIEND, labels: moderation }, knowing())
      .level,
    'out',
  )
  // Taken back by moderation
  assert.equal(
    levelOf(
      recordOf(FRIEND, KEY, [{ ...moderation[0]!, neg: true }]),
      undefined,
      knowing(),
    ).level,
    'whole',
  )
})

test('a label its author set hides what was written, not who, until it is liked', () => {
  const labelled = recordOf(FRIEND, KEY, [{ src: FRIEND, val: 'sexual' }])
  assert.deepEqual(levelOf(labelled, undefined, knowing()), {
    level: 'identity',
    labelled: ['sexual'],
  })
  // An account the site does not know stays a link, labelled too
  const stranger = recordOf(STRANGER, KEY, [{ src: STRANGER, val: 'sexual' }])
  assert.deepEqual(levelOf(stranger, undefined, knowing()), {
    level: 'link',
    labelled: ['sexual'],
  })
  assert.equal(
    levelOf(labelled, undefined, knowing({ liked: new Set([labelled.uri]) }))
      .level,
    'whole',
  )
})

test('an author who is not public is never more than a link', () => {
  const hidden: Author = {
    did: FRIEND,
    labels: [{ src: FRIEND, val: NOT_PUBLIC }],
  }
  const liked = knowing({ liked: new Set([recordOf(FRIEND).uri]) })
  assert.deepEqual(levelOf(recordOf(FRIEND), hidden, liked), {
    level: 'link',
    notPublic: true,
  })
})

test('a verified account, a domain of its own or three months show who', () => {
  const identity = (author: Author, ownDomains = new Set<string>()) =>
    levelOf(recordOf(STRANGER), author, { ...knowing(), ownDomains }).level
  assert.equal(identity(fresh), 'link')
  assert.equal(
    identity({ ...fresh, verification: { verifiedStatus: 'valid' } }),
    'identity',
  )
  assert.equal(
    identity({ ...fresh, verification: { verifiedStatus: 'invalid' } }),
    'link',
  )
  assert.equal(identity(fresh, new Set([STRANGER])), 'identity')
  assert.equal(
    identity({ did: STRANGER, createdAt: '2026-09-04T12:00:00Z' }),
    'identity',
  )
  assert.equal(
    identity({ did: STRANGER, createdAt: '2026-09-05T12:00:00Z' }),
    'link',
  )
  // A link says when its account is new, and not when its age is unknown
  const stranger = recordOf(STRANGER)
  assert.deepEqual(levelOf(stranger, fresh, knowing()), {
    level: 'link',
    recent: true,
  })
  assert.deepEqual(levelOf(stranger, { did: STRANGER }, knowing()), {
    level: 'link',
  })
})

test('a handle is a domain of its own when its server gives out none like it', async () => {
  const asked: string[] = []
  const read: Read = async <T>(address: string) => {
    asked.push(address)
    return { availableUserDomains: ['.host.example'] } as T
  }
  const server = async () => PDS
  assert.equal(await hasOwnDomain(read, 'someone.bsky.social', server), false)
  assert.deepEqual(asked, [])
  assert.equal(await hasOwnDomain(read, 'someone.host.example', server), false)
  assert.equal(await hasOwnDomain(read, 'someone.example', server), true)
  assert.equal(await hasOwnDomain(read, 'handle.invalid', server), false)
  assert.equal(
    await hasOwnDomain(read, 'someone.example', async () => undefined),
    undefined,
  )
})

test('what the page lists of a mention depends on its level', async () => {
  const OLD = 'did:plc:old'
  const HIDDEN = 'did:plc:hidden'
  const liked = `at://${STRANGER}/app.bsky.feed.post/withquery`
  const hiddenPost = `at://${HIDDEN}/app.bsky.feed.post/${KEY}`
  const read = await readMentions(
    services(
      routes({
        [SEARCH]: {
          posts: [
            post(STRANGER, KEY, `${PAGE}#:~:text=first`),
            post(STRANGER, 'withquery', `${PAGE}?x=1#:~:text=queried`),
            {
              ...post(OLD, KEY, PAGE),
              likeCount: 4,
              replyCount: 0,
              quoteCount: 2,
              author: {
                did: OLD,
                handle: 'old.bsky.social',
                displayName: 'Old',
                createdAt: '2024-01-01T00:00:00Z',
              },
            },
            {
              ...post(HIDDEN, KEY, `${PAGE}#:~:text=hidden%20words`),
              author: {
                did: HIDDEN,
                handle: 'hidden.example',
                labels: [{ src: HIDDEN, val: NOT_PUBLIC }],
              },
            },
            {
              ...post('did:plc:newcomer', KEY, PAGE),
              author: {
                did: 'did:plc:newcomer',
                handle: 'newcomer.bsky.social',
                createdAt: '2026-11-20T00:00:00Z',
              },
            },
            {
              ...post('did:plc:spam', KEY, PAGE),
              labels: [{ src: BLUESKY_MODERATION, val: 'spam' }],
            },
          ],
        },
        [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.feed.like', limit: '100' })}`]:
          {
            records: [
              { value: { subject: { uri: liked } } },
              { value: { subject: { uri: hiddenPost } } },
            ],
          },
        [`${PDS}/xrpc/com.atproto.repo.listRecords?${q({ repo: SITE, collection: 'app.bsky.graph.block', limit: '100' })}`]:
          { records: [{ value: { subject: 'did:plc:blocked' } }] },
        [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
          { records: [rec('did:plc:blocked', KEY, 'at.margin.note')] },
      }),
    ).fetch,
    subject,
    { now: NOW },
  )
  const at = (uri: string) => read.listed.find((entry) => entry.uri === uri)

  // Left out, and not counted: moderation's label, a block
  assert.equal(read.mentions, 5)
  assert.equal(at(`at://did:plc:spam/app.bsky.feed.post/${KEY}`), undefined)
  assert.equal(at(`at://did:plc:blocked/at.margin.note/${KEY}`), undefined)

  // An author one of whose records is liked: the other shows whole too,
  // under the post, and is marked only where liked
  const other = at(strangerPost)
  assert.equal(other?.level, 'whole')
  assert.equal(other?.text, 'Words of stranger')
  assert.equal(other?.app, 'Bluesky')
  assert.equal(other?.url, `https://bsky.app/profile/${STRANGER}/post/${KEY}`)
  const shown = (uri: string) =>
    annotations(read.listed).find((entry) => entry.uri === uri)
  assert.equal(shown(strangerPost)?.marked, undefined)
  assert.equal(shown(liked)?.marked, true)
  assert.equal(shown(liked)?.address, PAGE)
  // The page says which records the site's account likes
  assert.equal(at(liked)?.liked, true)
  assert.equal(other?.liked, undefined)

  // Three months old: who, and what they wrote
  const old = at(`at://${OLD}/app.bsky.feed.post/${KEY}`)
  assert.equal(old?.level, 'identity')
  assert.equal(old?.displayName, 'Old')
  assert.equal(old?.text, 'Words of old')
  // What Bluesky counted of it, but zero
  assert.deepEqual(old?.counts, { likes: 4, quotes: 2 })

  // A new account: a link, said to be new, with the first letters of its
  // handle and nothing more of it
  const newcomer = at(`at://did:plc:newcomer/app.bsky.feed.post/${KEY}`)
  assert.equal(newcomer?.level, 'link')
  assert.equal(newcomer?.recent, true)
  assert.equal(newcomer?.handleStart, 'new')
  assert.equal(newcomer?.author, undefined)
  assert.equal(newcomer?.handle, undefined)

  // Not public, liked: a link, said to be one, and an anonymous passage,
  // marked in the text: nothing of who wrote it, nor what they wrote
  const hidden = at(hiddenPost)
  assert.deepEqual(
    { ...hidden, createdAt: undefined, passages: undefined },
    {
      uri: hiddenPost,
      kind: 'app.bsky.feed.post',
      app: 'Bluesky',
      url: `https://bsky.app/profile/${HIDDEN}/post/${KEY}`,
      createdAt: undefined,
      level: 'link',
      notPublic: true,
      liked: true,
      passages: undefined,
      address: PAGE,
      annotation: true,
      marked: true,
    },
  )
  assert.deepEqual(
    hidden?.passages?.map(({ start }) => start),
    ['hidden words'],
  )
})

test('a link only says the app, the date and where to read it', async () => {
  const read = await readMentions(services(routes()).fetch, subject, {
    now: NOW,
  })
  const note = read.listed.find(({ uri }) => uri === strangerNote)
  assert.deepEqual(note, {
    uri: strangerNote,
    kind: 'at.margin.note',
    app: 'margin.at',
    url: `https://margin.at/at/${STRANGER}/${KEY}`,
    createdAt: new Date(tidTime(KEY) ?? 0).toISOString(),
    level: 'link',
  })
})

test('the search is one request, and a full page asks the older ones by date', async () => {
  const asked: string[] = []
  const warnings: string[] = []
  const page = (count: number, at: string) => ({
    posts: Array.from({ length: count }, (_, index) => ({
      uri: `at://${STRANGER}/app.bsky.feed.post/${at}${index}`,
      indexedAt: `2026-12-0${at}T00:00:00Z`,
      author: { did: STRANGER, handle: 'stranger.example' },
      record: {},
    })),
  })
  const read: Read = async <T>(address: string) => {
    asked.push(address)
    return (address.includes('until=') ? page(3, '1') : page(100, '2')) as T
  }
  const posts = await searchDomain(read, 'example.com', (message) =>
    warnings.push(message),
  )
  assert.equal(posts?.length, 103)
  assert.equal(asked.length, 2)
  const older = new URL(asked[1]!).searchParams
  assert.equal(older.get('q'), 'example.com')
  assert.equal(older.get('domain'), 'example.com')
  assert.equal(older.get('until'), '2026-12-02T00:00:00Z')
  assert.match(warnings.join(), /100 posts link example.com/)
})

test('a link to another site the site does not vouch for is the start of its host', () => {
  assert.deepEqual(
    withoutLinks([
      { text: 'Read ' },
      {
        text: 'nrako.com/posts/hello',
        link: 'https://nrako.com/posts/hello',
        site: true,
      },
      { text: ' and ' },
      { text: 'example.com/a...', link: 'https://www.example.com/a/path?q=1' },
      { text: ', ' },
      { text: 't.co/abc', link: 'https://t.co/abc' },
    ]),
    [
      { text: 'Read ' },
      {
        text: 'nrako.com/posts/hello',
        link: 'https://nrako.com/posts/hello',
        site: true,
      },
      { text: ' and ' },
      { text: 'www.examp…' },
      { text: ', ' },
      { text: 't.co…' },
    ],
  )
})

test('the text of a Bluesky post keeps its links whole, by their facets', () => {
  // "é" is two bytes: the facets count bytes, not characters
  const text = 'Lu é nrako.com/posts/hello-... et example.org'
  const bytes = (part: string) => new TextEncoder().encode(part).length
  const start = bytes('Lu é ')
  const end = start + bytes('nrako.com/posts/hello-...')
  const link = (byteStart: number, byteEnd: number, uri: string) => ({
    index: { byteStart, byteEnd },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
  })
  assert.deepEqual(
    textParts(
      text,
      [
        link(end + bytes(' et '), bytes(text), 'https://example.org/'),
        link(start, end, 'https://www.nrako.com/posts/hello-again-open-web'),
      ],
      'nrako.com',
    ),
    [
      { text: 'Lu é ' },
      {
        text: 'nrako.com/posts/hello-...',
        link: 'https://www.nrako.com/posts/hello-again-open-web',
        site: true,
      },
      { text: ' et ' },
      { text: 'example.org', link: 'https://example.org/' },
    ],
  )
  // No link, or none that is the web's: the text alone
  assert.equal(textParts('Words', undefined, 'nrako.com'), undefined)
  assert.equal(
    textParts('Words', [link(0, 5, 'at://did:plc:x/a.b/c')], 'nrako.com'),
    undefined,
  )
})

test('a note of margin.at says what margin.at counted of it, from Constellation', async () => {
  const siteNote = `at://${SITE}/at.margin.note/${KEY}`
  const read = await readMentions(
    services(
      routes({
        [`${C}/links/all?${q({ target: siteNote })}`]: {
          links: {
            'at.margin.like': {
              '.subject.uri': { records: 2, distinct_dids: 2 },
            },
            'at.margin.reply': {
              '.parent.uri': { records: 1, distinct_dids: 1 },
              '.root.uri': { records: 3, distinct_dids: 2 },
            },
          },
        },
        [`${C}/links/all?${q({ target: strangerNote })}`]: { links: {} },
      }),
    ).fetch,
    subject,
    { now: NOW },
  )
  const at = (uri: string) => read.listed.find((entry) => entry.uri === uri)
  // Its likes and its direct replies
  assert.deepEqual(at(siteNote)?.counts, { likes: 2, replies: 1 })
  // Read, and none: zeros, not unknown
  assert.deepEqual(at(strangerNote)?.counts, {})
})

test('the notes of known accounts are read up to a number, the newest first', async () => {
  const OLD = 'did:plc:old'
  // One more than a refresh reads, beside the site's own, which is read
  const keys = Array.from(
    { length: NOTES_READ },
    (_, index) => `3n3nfd3rkf${String(index).padStart(2, '0')}a`,
  )
  const note = (key: string) => `at://${OLD}/at.margin.note/${key}`
  const { fetch, asked } = services(
    routes({
      [`${C}/xrpc/blue.microcosm.links.getBacklinks?${q({ subject: PAGE, source: 'at.margin.note:target.source', limit: '100' })}`]:
        {
          records: [
            rec(SITE, KEY, 'at.margin.note'),
            ...keys.map((key) => rec(OLD, key, 'at.margin.note')),
          ],
        },
      [`https://plc.directory/${OLD}`]: {
        service: [{ id: '#atproto_pds', serviceEndpoint: PDS }],
      },
      [`${PDS}/xrpc/com.atproto.repo.getRecord`]: {
        value: {
          target: { source: PAGE },
          body: { value: 'Words of a note' },
          createdAt: '2026-12-01T22:00:00Z',
        },
      },
      'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles': {
        profiles: [
          { did: SITE, handle: 'site.example' },
          {
            did: OLD,
            handle: 'old.example',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      },
    }),
  )
  const read = await readMentions(fetch, subject, { now: NOW })
  const at = (uri: string) => read.listed.find((entry) => entry.uri === uri)
  const records = asked.filter((address) => address.includes('getRecord'))
  assert.equal(records.length, NOTES_READ)
  // The oldest is listed with who wrote it, without what it says
  const [oldest, ...newer] = keys
  assert.equal(at(note(oldest ?? ''))?.level, 'identity')
  assert.equal(at(note(oldest ?? ''))?.handle, 'old.example')
  assert.equal(at(note(oldest ?? ''))?.text, undefined)
  for (const key of newer) {
    assert.equal(at(note(key))?.text, 'Words of a note')
  }
})

test('a note of margin.at of the whole page is listed, and is no passage', async () => {
  const siteNote = `at://${SITE}/at.margin.note/${KEY}`
  const read = await readMentions(
    services(
      routes({
        [`${PDS}/xrpc/com.atproto.repo.getRecord?${q({ repo: SITE, collection: 'at.margin.note', rkey: KEY })}`]:
          {
            value: {
              target: { source: PAGE },
              motivation: 'bookmarking',
              createdAt: '2026-12-01T23:00:00Z',
            },
          },
      }),
    ).fetch,
    subject,
    { now: NOW },
  )
  const listed = read.listed.find(({ uri }) => uri === siteNote)
  assert.equal(listed?.level, 'whole')
  assert.equal(listed?.motivation, 'bookmarking')
  assert.equal(listed?.passages, undefined)
  assert.equal(
    annotations(read.listed).some(({ uri }) => uri === siteNote),
    false,
  )
})
