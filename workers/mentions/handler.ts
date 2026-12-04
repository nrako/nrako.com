/**
 * The answer to `GET /api/mentions/<slug>`: what points at a post, read for
 * every reader at once. It takes a slug and nothing else, so it relays no
 * address it is given.
 *
 * An answer is kept in the data center's cache for `TTL` seconds. Once it is
 * older, the next request reads the sources again. An answer that read
 * every source is also the post's last good answer, kept in KV whenever it
 * changes; when a source fails, that one is served instead (`stale`), or the
 * partial answer when there is none yet (`partial`). Either is cached for a
 * minute only, so a failing source is not asked again by every reader.
 *
 * Before a refresh reads the sources, the last good answer is cached for that
 * minute too: a refresh the platform stops (its CPU) then leaves an answer
 * behind, and the readers who come while it runs get that one rather than
 * starting another.
 */

import {
  mentionsAnswer,
  mentionsPath,
  mentionsSubjectPath,
  readMentions,
  type Fetch,
  type KnownDomains,
  type KnownServers,
  type MentionsAnswer,
  type MentionsSubject,
} from '../../src/lib/mentions.ts'

/** How long an answer that read every source is served, in seconds */
export const TTL = 5 * 60
/** How long an answer is served when a source failed, in seconds */
export const RETRY = 60
/** How long a reader's browser keeps an answer, in seconds */
export const BROWSER_TTL = 60
/**
 * The requests a refresh may make: the Free plan allows 50 per request,
 * the Cache API's included, and the cache takes three
 */
export const BUDGET = 45

/** How long an account's server is remembered, in seconds */
export const SERVER_TTL = 30 * 24 * 60 * 60

/**
 * The servers of accounts, kept in KV for `SERVER_TTL` by the refresh that
 * found them: a refresh then skips the PLC directory, which answers one
 * account per request. Only the accounts whose records are read are looked
 * up (the site's, the authors of the notes shown) and those whose handle may
 * be a domain of their own. One that refuses or
 * fails is forgotten, and looked up again at the next refresh.
 */
function knownServers({
  store,
  waitUntil,
}: Pick<Deps, 'store' | 'waitUntil'>): KnownServers {
  const key = (did: string) => `server:${did}`
  return {
    get: async (did) => (await store.get(key(did))) ?? undefined,
    set: (did, server) =>
      waitUntil(store.put(key(did), server, { expirationTtl: SERVER_TTL })),
    forget: (did) => waitUntil(store.delete(key(did))),
  }
}

/**
 * The handles each server gives out, kept in KV for `SERVER_TTL` by the
 * refresh that asked: whether an author's handle is a domain of their own
 */
function knownDomains({
  store,
  waitUntil,
}: Pick<Deps, 'store' | 'waitUntil'>): KnownDomains {
  const key = (server: string) => `domains:${server}`
  return {
    get: async (server) => {
      const kept = await store.get(key(server))
      return kept ? (JSON.parse(kept) as string[]) : undefined
    },
    set: (server, suffixes) =>
      waitUntil(
        store.put(key(server), JSON.stringify(suffixes), {
          expirationTtl: SERVER_TTL,
        }),
      ),
  }
}

/** How the answer was made, in the `x-mentions` header */
export type State = 'fresh' | 'cached' | 'stale' | 'partial'

/** The Cache API, as the handler uses it */
export interface EdgeCache {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

/** A KV namespace, as the handler uses it */
export interface Store {
  get(key: string): Promise<string | null>
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>
  delete(key: string): Promise<void>
}

export interface Deps {
  fetch: Fetch
  cache: EdgeCache
  /** Holds the last good answer of each post, by slug, and the servers */
  store: Store
  /** The site's origin, which serves each post's subject */
  site: string
  now: () => Date
  /** Work that may finish after the answer is sent */
  waitUntil: (work: Promise<unknown>) => void
  /** Where a failure is told, for the Worker's logs */
  warn: (message: string) => void
  budget?: number
  /** How long a source has to answer, in milliseconds (`TIMEOUT`) */
  timeout?: number
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/

function notFound() {
  return new Response('Not found', {
    status: 404,
    headers: { 'x-robots-tag': 'noindex' },
  })
}

function json(body: string, state: State, maxAge: number) {
  return new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${maxAge}`,
      'x-mentions': state,
      // What others wrote, for the site's pages: not for a search engine
      'x-robots-tag': 'noindex',
    },
  })
}

/** An answer without the time it was read: what decides that it changed */
function content(answer: MentionsAnswer): string {
  const { readAt: _, ...rest } = answer
  return JSON.stringify(rest)
}

/**
 * A `fetch` that refuses past `budget` requests: the platform would fail
 * the request itself, and this one fails the refresh only, which is told
 */
function budgeted(fetch: Fetch, budget: number, warn: Deps['warn']): Fetch {
  let spent = 0
  return (address) => {
    spent++
    if (spent > budget) {
      warn(`mentions: budget of ${budget} requests spent before ${address}`)
      return Promise.reject(new Error(`Budget spent before ${address}`))
    }
    return fetch(address)
  }
}

/**
 * What is read of a post, from the site: `unknown` for a slug it has no
 * post for, none when it does not answer
 */
async function readSubject(
  fetch: Fetch,
  address: string,
): Promise<MentionsSubject | 'unknown' | undefined> {
  try {
    const response = await fetch(address)
    if (response.status === 404) return 'unknown'
    return response.ok
      ? ((await response.json()) as MentionsSubject)
      : undefined
  } catch {
    return undefined
  }
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const url = new URL(request.url)
  const slug = /^\/api\/mentions\/([^/]+)$/.exec(url.pathname)?.[1]
  if (!slug || !SLUG.test(slug)) return notFound()
  if (request.method !== 'GET') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { allow: 'GET' },
    })
  }

  // The slug alone: a query or a fragment cannot skip the cache
  const key = new Request(new URL(mentionsPath(slug), url.origin).href)
  const cached = await deps.cache.match(key)
  if (cached) {
    const state = (cached.headers.get('x-mentions') ?? 'cached') as State
    return json(await cached.text(), state, BROWSER_TTL)
  }
  /** Caches an answer for `ttl`; one that was `fresh` is `cached` from then on */
  const cache = (body: string, state: State, ttl: number) =>
    deps.cache.put(key, json(body, state === 'fresh' ? 'cached' : state, ttl))

  const fetch = budgeted(deps.fetch, deps.budget ?? BUDGET, deps.warn)
  const subjectPath = mentionsSubjectPath(slug)
  const subject = await readSubject(fetch, new URL(subjectPath, deps.site).href)
  if (subject === 'unknown') return notFound()

  // Served while this refresh runs, and if it never ends
  const kept = await deps.store.get(slug)
  if (kept) await cache(kept, 'stale', RETRY)

  const read = subject
    ? await readMentions(fetch, subject, {
        timeout: deps.timeout,
        servers: knownServers(deps),
        domains: knownDomains(deps),
        now: deps.now(),
        warn: deps.warn,
      })
    : { listed: [], shown: [], waiting: [], unread: [subjectPath] }
  const answer = mentionsAnswer(read, deps.now())
  const body = JSON.stringify(answer)

  if (read.unread.length > 0) {
    deps.warn(`mentions: ${slug}: not read: ${read.unread.join(', ')}`)
    const state = kept ? 'stale' : 'partial'
    deps.waitUntil(cache(kept ?? body, state, RETRY))
    return json(kept ?? body, state, BROWSER_TTL)
  }

  const last = kept && content(JSON.parse(kept) as MentionsAnswer)
  if (last !== content(answer)) deps.waitUntil(deps.store.put(slug, body))
  deps.waitUntil(cache(body, 'fresh', TTL))
  return json(body, 'fresh', BROWSER_TTL)
}
