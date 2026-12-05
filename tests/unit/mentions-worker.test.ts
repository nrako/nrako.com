import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { MentionsAnswer, MentionsSubject } from '../../src/lib/mentions.ts'
import {
  handle,
  RETRY,
  SERVER_TTL,
  TTL,
  type Deps,
  type EdgeCache,
  type Store,
} from '../../workers/mentions/handler.ts'

const SITE = 'https://site.example'
const SITE_DID = 'did:plc:site'
const PDS = 'https://pds.example'
const C = 'https://constellation.microcosm.blue'
const PAGE = `${SITE}/posts/a-post`

const subject: MentionsSubject = {
  siteDid: SITE_DID,
  page: PAGE,
  permalinks: [],
}

/** The sources with one mention of the page, or with Constellation `down` */
function sources({
  down = false,
  mentions = 1,
  pdsStatus = 200,
}: { down?: boolean; mentions?: number; pdsStatus?: number } = {}) {
  const asked: string[] = []
  const fetch = async (address: string) => {
    asked.push(address)
    const { origin, pathname } = new URL(address)
    if (address === `${SITE}/mentions/a-post.json`) {
      return Response.json(subject)
    }
    if (origin === C && down) throw new TypeError('Failed to fetch')
    if (pathname === '/links/all') {
      return Response.json({
        links: mentions
          ? {
              'at.margin.note': {
                '.target.source': { records: mentions },
              },
            }
          : {},
      })
    }
    if (pathname.endsWith('getBacklinks')) {
      return Response.json({
        records: Array.from({ length: mentions }, (_, index) => ({
          did: 'did:plc:someone',
          collection: 'at.margin.note',
          rkey: `3n3nfd3rkfv${index}a`,
        })),
      })
    }
    if (pathname.endsWith('searchPosts')) return Response.json({ posts: [] })
    if (origin === 'https://plc.directory') {
      return Response.json({
        service: [{ id: '#atproto_pds', serviceEndpoint: PDS }],
      })
    }
    if (origin === PDS) {
      return Response.json({ records: [] }, { status: pdsStatus })
    }
    return new Response('', { status: 404 })
  }
  return { fetch, asked }
}

function memoryCache(): EdgeCache & { stored: Map<string, Response> } {
  const stored = new Map<string, Response>()
  return {
    stored,
    match: async (request) => stored.get(request.url)?.clone(),
    put: async (request, response) => {
      stored.set(request.url, response.clone())
    },
  }
}

function memoryStore(): Store & {
  kept: Map<string, string>
  /** How many times the post's last good answer was written */
  writes: number
  expirations: Map<string, number | undefined>
} {
  const kept = new Map<string, string>()
  const expirations = new Map<string, number | undefined>()
  const store = {
    kept,
    expirations,
    writes: 0,
    get: async (key: string) => kept.get(key) ?? null,
    put: async (
      key: string,
      value: string,
      options?: { expirationTtl?: number },
    ) => {
      if (key === 'a-post') store.writes++
      kept.set(key, value)
      expirations.set(key, options?.expirationTtl)
    },
    delete: async (key: string) => {
      kept.delete(key)
    },
  }
  return store
}

/** How long the post's answer is cached for, in seconds */
function cachedFor(cache: ReturnType<typeof memoryCache>) {
  const control = cache.stored
    .get(`${SITE}/api/mentions/a-post`)
    ?.headers.get('cache-control')
  return Number(control?.replace('public, max-age=', ''))
}

/** The handler with its dependencies, which finishes its pending work */
function worker(fetch: Deps['fetch'], overrides: Partial<Deps> = {}) {
  const pending: Promise<unknown>[] = []
  const warnings: string[] = []
  const deps: Deps = {
    fetch,
    cache: memoryCache(),
    store: memoryStore(),
    site: SITE,
    now: () => new Date('2026-12-02T12:00:00Z'),
    waitUntil: (work) => pending.push(work),
    warn: (message) => warnings.push(message),
    ...overrides,
  }
  const ask = async (path: string, method = 'GET') => {
    const response = await handle(
      new Request(`${SITE}${path}`, { method }),
      deps,
    )
    await Promise.all(pending.splice(0))
    return response
  }
  return { ask, deps, warnings }
}

test('an answer is read once, then served from the cache, whatever the query', async () => {
  const { fetch, asked } = sources()
  const { ask, deps } = worker(fetch)

  const first = await ask('/api/mentions/a-post')
  assert.equal(first.headers.get('x-mentions'), 'fresh')
  assert.equal(first.headers.get('cache-control'), 'public, max-age=60')
  const answer = (await first.json()) as MentionsAnswer
  assert.equal(answer.mentions, 1)
  assert.equal(answer.readAt, '2026-12-02T12:00:00.000Z')
  assert.equal('waiting' in answer, false)
  const read = asked.length

  const again = await ask('/api/mentions/a-post?no-cache=1')
  assert.equal(again.headers.get('x-mentions'), 'cached')
  assert.deepEqual(await again.json(), answer)
  assert.equal(asked.length, read)

  const kept = (deps.cache as ReturnType<typeof memoryCache>).stored
  assert.deepEqual([...kept.keys()], [`${SITE}/api/mentions/a-post`])
  assert.equal(
    kept.get(`${SITE}/api/mentions/a-post`)?.headers.get('cache-control'),
    `public, max-age=${TTL}`,
  )
})

test('only a slug is answered, and only a known one reads anything', async () => {
  const { fetch, asked } = sources()
  const { ask } = worker(fetch)

  for (const path of [
    '/api/mentions/',
    '/api/mentions/A-Post',
    '/api/mentions/a-post/more',
    '/api/mentions/..%2Fsecret',
    '/api/other',
  ]) {
    assert.equal((await ask(path)).status, 404, path)
  }
  assert.deepEqual(asked, [])

  assert.equal((await ask('/api/mentions/unknown')).status, 404)
  assert.deepEqual(asked, [`${SITE}/mentions/unknown.json`])

  assert.equal((await ask('/api/mentions/a-post', 'POST')).status, 405)
})

test('the last good answer is kept when it changes, and only then', async () => {
  const store = memoryStore()
  await worker(sources().fetch, { store }).ask('/api/mentions/a-post')
  assert.equal(store.writes, 1)

  // Another data center, the same answer read later: nothing to write
  await worker(sources().fetch, {
    store,
    now: () => new Date('2026-12-02T12:10:00Z'),
  }).ask('/api/mentions/a-post')
  assert.equal(store.writes, 1)

  await worker(sources({ mentions: 2 }).fetch, { store }).ask(
    '/api/mentions/a-post',
  )
  assert.equal(store.writes, 2)
  const kept = JSON.parse(store.kept.get('a-post') ?? '') as MentionsAnswer
  assert.equal(kept.mentions, 2)
})

test('a failing source serves the last good answer, told and retried soon', async () => {
  const store = memoryStore()
  await worker(sources({ mentions: 3 }).fetch, { store }).ask(
    '/api/mentions/a-post',
  )

  const cache = memoryCache()
  const failing = worker(sources({ down: true }).fetch, { store, cache })
  const response = await failing.ask('/api/mentions/a-post')
  assert.equal(response.headers.get('x-mentions'), 'stale')
  assert.equal(((await response.json()) as MentionsAnswer).mentions, 3)
  assert.equal(store.writes, 1)
  assert.match(
    failing.warnings.join('\n'),
    /a-post: not read: https:\/\/constellation/,
  )
  assert.equal(cachedFor(cache), RETRY)
  assert.equal(
    (await failing.ask('/api/mentions/a-post')).headers.get('x-mentions'),
    'stale',
  )
})

test('with no answer kept yet, a failing source serves what could be read', async () => {
  const { ask, deps } = worker(sources({ down: true }).fetch)
  const response = await ask('/api/mentions/a-post')
  assert.equal(response.headers.get('x-mentions'), 'partial')
  const answer = (await response.json()) as MentionsAnswer
  // Bluesky's search answered: what it found is counted, and the list says
  // it may miss some
  assert.equal(answer.mentions, 0)
  assert.equal(answer.incomplete, true)
  assert.deepEqual(answer.listed, [])
  assert.equal((deps.store as ReturnType<typeof memoryStore>).writes, 0)
})

test('no answer is for a search engine', async () => {
  const { ask } = worker(sources().fetch)
  for (const path of ['/api/mentions/a-post', '/api/mentions/no-such-post']) {
    assert.equal((await ask(path)).headers.get('x-robots-tag'), 'noindex')
  }
  // Nor is one served from the cache
  const cached = worker(sources().fetch)
  await cached.ask('/api/mentions/a-post')
  assert.equal(
    (await cached.ask('/api/mentions/a-post')).headers.get('x-robots-tag'),
    'noindex',
  )
})

test('the handles a server gives out are asked once', async () => {
  const store = memoryStore()
  const OTHER = 'did:plc:someone'
  const asked: string[] = []
  const fetch = async (address: string) => {
    asked.push(address)
    const { pathname } = new URL(address)
    if (pathname.endsWith('describeServer')) {
      return Response.json({ availableUserDomains: ['.pds.example'] })
    }
    if (pathname.endsWith('searchPosts')) {
      return Response.json({
        posts: [
          {
            uri: `at://${OTHER}/app.bsky.feed.post/3n3nfd3rkfv2v`,
            author: { did: OTHER, handle: 'someone.example' },
            record: { embed: { external: { uri: PAGE } } },
          },
        ],
      })
    }
    return sources().fetch(address)
  }
  const refresh = async () => {
    const response = await worker(fetch, { store }).ask('/api/mentions/a-post')
    return (await response.json()) as MentionsAnswer
  }
  const first = await refresh()
  // A handle that is a domain of its own: who wrote it shows
  assert.equal(first.listed[0]?.level, 'identity')
  assert.equal(first.listed[0]?.handle, 'someone.example')
  assert.deepEqual(JSON.parse(store.kept.get(`domains:${PDS}`) ?? ''), [
    '.pds.example',
  ])
  assert.equal(store.expirations.get(`domains:${PDS}`), SERVER_TTL)
  asked.length = 0
  await refresh()
  assert.ok(!asked.some((address) => address.includes('describeServer')))
})

test('a refresh that would pass the request budget fails, and says so', async () => {
  const store = memoryStore()
  await worker(sources().fetch, { store }).ask('/api/mentions/a-post')

  const tight = worker(sources().fetch, { store, budget: 3 })
  const response = await tight.ask('/api/mentions/a-post')
  assert.equal(response.headers.get('x-mentions'), 'stale')
  assert.match(tight.warnings.join('\n'), /budget of 3 requests spent/)
})

test('a refresh that never ends leaves the last good answer behind', async () => {
  const store = memoryStore()
  await worker(sources({ mentions: 3 }).fetch, { store }).ask(
    '/api/mentions/a-post',
  )

  // The platform stops the refresh while it reads: it never answers
  const cache = memoryCache()
  const hanging = async (address: string) =>
    address.endsWith('.json')
      ? Response.json(subject)
      : new Promise<Response>(() => {})
  void handle(new Request(`${SITE}/api/mentions/a-post`), {
    ...worker(hanging, { store, cache }).deps,
    timeout: 50,
  })
  await new Promise((resolve) => setTimeout(resolve, 10))

  const { fetch, asked } = sources()
  const next = await worker(fetch, { store, cache }).ask('/api/mentions/a-post')
  assert.equal(next.headers.get('x-mentions'), 'stale')
  assert.equal(((await next.json()) as MentionsAnswer).mentions, 3)
  assert.deepEqual(asked, [])
  assert.equal(cachedFor(cache), RETRY)
})

test('a refresh that reads everything replaces the answer it left behind', async () => {
  const store = memoryStore()
  const cache = memoryCache()
  await worker(sources({ mentions: 3 }).fetch, { store }).ask(
    '/api/mentions/a-post',
  )
  const response = await worker(sources({ mentions: 4 }).fetch, {
    store,
    cache,
  }).ask('/api/mentions/a-post')
  assert.equal(response.headers.get('x-mentions'), 'fresh')
  assert.equal(((await response.json()) as MentionsAnswer).mentions, 4)
  assert.equal(cachedFor(cache), TTL)
})

/** The addresses of the directory a refresh asked */
async function refreshAsking(store: Store, options = {}) {
  const { fetch, asked } = sources(options)
  await worker(fetch, { store }).ask('/api/mentions/a-post')
  return asked.filter((address) => address.startsWith('https://plc.directory'))
}

test("an account's server is asked of the directory once", async () => {
  const store = memoryStore()
  assert.equal((await refreshAsking(store)).length, 1)
  assert.deepEqual(await refreshAsking(store), [])
  assert.equal(store.kept.get(`server:${SITE_DID}`), PDS)
  assert.equal(store.expirations.get(`server:${SITE_DID}`), SERVER_TTL)
})

test('a server that refuses is forgotten, and looked up again', async () => {
  const store = memoryStore()
  await refreshAsking(store)

  // The account moved: its former server refuses
  assert.deepEqual(await refreshAsking(store, { pdsStatus: 400 }), [])
  assert.equal(store.kept.has(`server:${SITE_DID}`), false)

  assert.equal((await refreshAsking(store)).length, 1)
})
