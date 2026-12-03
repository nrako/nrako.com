/**
 * What points at a post from the AT Protocol: how many records mention it
 * and recommend it, and the passages others picked out of it, of which only
 * those of trusted accounts are shown. Read by the mentions Worker
 * (`workers/mentions/`) for a post's page, and by the command.
 *
 * Every request goes through the `fetch` given, so the Worker, the command
 * and the tests share the rules. A source that cannot be read is left out,
 * and named in `unread`.
 */

import { textDirectives, type TextDirective } from './textDirectives.ts'

export type Fetch = (url: string) => Promise<Response>

/** The index of every link between records */
export const CONSTELLATION = 'https://constellation.microcosm.blue'
/** The only host of Bluesky's search that answers without a sign-in */
export const BLUESKY_SEARCH = 'https://api.bsky.app'
/** Bluesky's public API, for who an account is */
export const BLUESKY_PUBLIC = 'https://public.api.bsky.app'
/** The directory of `did:plc` identities */
export const PLC_DIRECTORY = 'https://plc.directory'

const MARGIN_NOTE = 'at.margin.note'
const RECOMMEND = 'site.standard.graph.recommend'
/**
 * What points at a document without mentioning it: a recommendation, which
 * is counted apart, and the reads that apps keep of what was read
 */
const NOT_MENTIONS = new Set([
  RECOMMEND,
  'app.standard-reader.read',
  'community.lexicon.rss.readState',
])
const FOLLOW = 'app.bsky.graph.follow'
const LIKES = ['app.bsky.feed.like', 'at.margin.like']

/** The site's endpoint that answers what points at a post */
export function mentionsPath(slug: string): string {
  return `/api/mentions/${slug}`
}

/** The prerendered subject of a post, which that endpoint reads */
export function mentionsSubjectPath(slug: string): string {
  return `/mentions/${slug}.json`
}

/**
 * Where everything that points at a page is listed, by app and with what
 * was written, validated or not: Skyreader's page of the address
 */
export function seeAllUrl(page: string): string {
  return `https://read.skyreader.app/${page}`
}

/** What is read of one post */
export interface MentionsSubject {
  /** The account of the site, whose follows and likes decide */
  siteDid: string
  /** The post's page, as an absolute address */
  page: string
  /** The permalinks of its versions, as absolute addresses */
  permalinks: string[]
  /** Its standard.site document, which a recommendation points at */
  documentUri?: string
  /** Its announcement on Bluesky: replies to it are in the reactions */
  announcementUri?: string
}

/** A record that picks passages out of the post */
export interface Entry {
  /** The record's `at://` address */
  uri: string
  source: 'Bluesky' | 'margin.at'
  /** Its author's DID */
  author: string
  handle?: string
  displayName?: string
  avatar?: string
  createdAt?: string
  /** The passages, as a text fragment names them */
  passages: TextDirective[]
  /**
   * The address its passages are of, without its fragment: the post's page
   * or the permalink of a version, which a link to them opens
   */
  address?: string
  /** What its author wrote, when it has been read */
  text?: string
  /** Where it is read, off the site */
  url: string
  /**
   * Its passages are also marked in the post's text: the site's own, and
   * those of a record the site's account likes. Only of a passage shown.
   */
  marked?: true
  /** The site's account likes it: someone else's record */
  liked?: true
}

/** Who an account is, as Bluesky knows it */
export type Profile = Pick<Entry, 'handle' | 'displayName' | 'avatar'>

/** Who the site's account trusts, from its own records */
export interface Trust {
  follows: Set<string>
  /** The records it likes, by `at://` address */
  liked: Set<string>
}

export interface Mentions {
  /**
   * Records that point at the page, a version or the document, but for
   * recommendations and reads; none: unread
   */
  mentions?: number
  /** Recommendations of the document; none: unread */
  recommendations?: number
  /** Passages of trusted accounts, newest first */
  shown: Entry[]
  /** The site's account, when it likes a record shown */
  site?: Profile
  /** Passages that wait for a like, newest first */
  waiting: Entry[]
  /**
   * The addresses that did not answer: no connection, no answer in time, a
   * server error or a refusal to answer now (429). Another 4xx is an
   * answer. Empty when everything was read.
   */
  unread: string[]
}

/** What the site's endpoint sends a post's page: what it shows */
export interface MentionsAnswer {
  mentions?: number
  recommendations?: number
  shown: Entry[]
  /** The site's account, when it likes a record shown */
  site?: Profile
  /** When the sources were read, as an ISO date */
  readAt: string
}

/** The answer a page gets of what was read at `readAt` */
export function mentionsAnswer(
  { mentions, recommendations, shown, site }: Mentions,
  readAt: Date,
): MentionsAnswer {
  return {
    mentions,
    recommendations,
    shown,
    ...(site && { site }),
    readAt: readAt.toISOString(),
  }
}

/** At most this many pages of a list are read, as a guard */
const MAX_PAGES = 10

function url(base: string, path: string, query: Record<string, string>) {
  const address = new URL(path, base)
  address.search = new URLSearchParams(query).toString()
  return address.href
}

/**
 * The JSON an address answers, as the code expects it, read once whoever
 * asks again; undefined when the source fails or answers no JSON
 */
export type Read = <T>(address: string) => Promise<T | undefined>

/** Every page of a list that answers with a cursor */
async function pages<Page extends { cursor?: string | null }, T>(
  read: (cursor?: string) => Promise<Page | undefined>,
  items: (page: Page) => T[],
): Promise<T[] | undefined> {
  const all: T[] = []
  let cursor: string | undefined
  for (let index = 0; index < MAX_PAGES; index++) {
    const page = await read(cursor)
    if (!page) return index === 0 ? undefined : all
    all.push(...items(page))
    if (!page.cursor) break
    cursor = page.cursor
  }
  return all
}

/** The addresses that stand for the post: its page and its versions */
export function targets(subject: MentionsSubject): string[] {
  return [...new Set([subject.page, ...subject.permalinks])]
}

/** The parts of an `at://` address */
export function parseAtUri(uri: string) {
  const [did = '', collection = '', rkey = ''] = uri
    .replace(/^at:\/\//, '')
    .split('/')
  return { did, collection, rkey }
}

const TID_ALPHABET = '234567abcdefghijklmnopqrstuvwxyz'

/**
 * When a record key that is a TID was made, in milliseconds; undefined for
 * another key. Most records' keys are TIDs.
 */
export function tidTime(rkey: string): number | undefined {
  if (!/^[2-7a-j][2-7a-z]{12}$/.test(rkey)) return undefined
  let value = 0n
  for (const character of rkey) {
    value = value * 32n + BigInt(TID_ALPHABET.indexOf(character))
  }
  return Number(value >> 10n) / 1000
}

type Links = Record<string, Record<string, { records: number }>>

/**
 * The records of the collections that count that point at the targets, by their `at://` address: each counted once, whatever the paths
 * it links from (a Bluesky post links from its text and its card) and the
 * targets it links to
 */
export async function linkingRecords(
  read: Read,
  targetsToRead: string[],
  counts: (collection: string) => boolean = () => true,
): Promise<Set<string> | undefined> {
  const records = new Set<string>()
  let answered = false
  await Promise.all(
    targetsToRead.map(async (target) => {
      const all = await read<{ links: Links }>(
        url(CONSTELLATION, '/links/all', { target }),
      )
      if (!all) return
      answered = true
      for (const [collection, paths] of Object.entries(all.links)) {
        if (!counts(collection)) continue
        for (const [path, count] of Object.entries(paths)) {
          if (count.records === 0) continue
          const linking = await pages(
            (cursor) =>
              read<{
                records: { did: string; collection: string; rkey: string }[]
                cursor?: string | null
              }>(
                url(CONSTELLATION, '/xrpc/blue.microcosm.links.getBacklinks', {
                  subject: target,
                  // The index names a path from its first dot, a source
                  // without it
                  source: `${collection}:${path.replace(/^\./, '')}`,
                  limit: '100',
                  ...(cursor && { cursor }),
                }),
              ),
            (page) => page.records,
          )
          linking?.forEach(({ did, collection: kind, rkey }) =>
            records.add(`at://${did}/${kind}/${rkey}`),
          )
        }
      }
    }),
  )
  return answered ? records : undefined
}

interface BlueskyPost {
  uri: string
  author: {
    did: string
    handle: string
    displayName?: string
    avatar?: string
  }
  record: {
    text?: string
    createdAt?: string
    reply?: { root?: { uri: string }; parent?: { uri: string } }
    facets?: { features?: { $type?: string; uri?: string }[] }[]
    embed?: { external?: { uri?: string } }
  }
}

/** The addresses a Bluesky post links to, in its text and its card */
function postLinks(post: BlueskyPost): string[] {
  const inText =
    post.record.facets?.flatMap(
      (facet) =>
        facet.features?.flatMap((feature) =>
          feature.$type === 'app.bsky.richtext.facet#link' && feature.uri
            ? [feature.uri]
            : [],
        ) ?? [],
    ) ?? []
  const card = post.record.embed?.external?.uri
  return [...new Set([...inText, ...(card ? [card] : [])])]
}

/** The passages a link names in one of the targets */
export function linkedPassages(
  links: string[],
  targetsToMatch: string[],
): TextDirective[] {
  const passages = links.flatMap((link) => {
    const at = link.indexOf('#')
    if (at === -1 || !targetsToMatch.includes(link.slice(0, at))) return []
    return textDirectives(link.slice(at + 1))
  })
  // The same words, linked twice, are one passage
  const seen = new Set<string>()
  return passages.filter((passage) => {
    const key = JSON.stringify(passage)
    return !seen.has(key) && Boolean(seen.add(key))
  })
}

/** The first of the targets a link names a passage of */
export function linkedAddress(
  links: string[],
  targetsToMatch: string[],
): string | undefined {
  for (const link of links) {
    const at = link.indexOf('#')
    if (at === -1) continue
    const address = link.slice(0, at)
    if (
      targetsToMatch.includes(address) &&
      textDirectives(link.slice(at + 1)).length > 0
    ) {
      return address
    }
  }
  return undefined
}

/** The Bluesky posts that link to a passage of the post */
export async function blueskyPassages(
  read: Read,
  subject: MentionsSubject,
): Promise<Entry[]> {
  const addresses = targets(subject)
  const entries = new Map<string, Entry>()
  await Promise.all(
    addresses.map(async (target) => {
      const posts = await pages(
        (cursor) =>
          read<{ posts: BlueskyPost[]; cursor?: string }>(
            url(BLUESKY_SEARCH, '/xrpc/app.bsky.feed.searchPosts', {
              q: '*',
              url: target,
              limit: '100',
              ...(cursor && { cursor }),
            }),
          ),
        (page) => page.posts,
      )
      for (const post of posts ?? []) {
        if (entries.has(post.uri)) continue
        // Already in the reactions
        const reply = post.record.reply
        if (
          subject.announcementUri &&
          (reply?.root?.uri === subject.announcementUri ||
            reply?.parent?.uri === subject.announcementUri)
        ) {
          continue
        }
        const links = postLinks(post)
        const passages = linkedPassages(links, addresses)
        if (passages.length === 0) continue
        const { rkey } = parseAtUri(post.uri)
        entries.set(post.uri, {
          uri: post.uri,
          source: 'Bluesky',
          author: post.author.did,
          handle: post.author.handle,
          displayName: post.author.displayName,
          avatar: post.author.avatar,
          createdAt: post.record.createdAt,
          passages,
          address: linkedAddress(links, addresses),
          text: post.record.text,
          url: `https://bsky.app/profile/${post.author.did}/post/${rkey}`,
        })
      }
    }),
  )
  return [...entries.values()]
}

/**
 * The margin.at notes that point at the post, as Constellation knows them:
 * their author and address, not yet what they say.
 */
export async function marginNotes(
  read: Read,
  subject: MentionsSubject,
): Promise<string[]> {
  const uris = new Set<string>()
  await Promise.all(
    targets(subject).map(async (target) => {
      // Only where the index has notes at all
      const all = await read<{ links: Links }>(
        url(CONSTELLATION, '/links/all', { target }),
      )
      if (all && !all.links[MARGIN_NOTE]) return
      const records = await pages(
        (cursor) =>
          read<{
            records: { did: string; rkey: string }[]
            cursor?: string | null
          }>(
            url(CONSTELLATION, '/xrpc/blue.microcosm.links.getBacklinks', {
              subject: target,
              source: `${MARGIN_NOTE}:target.source`,
              limit: '100',
              ...(cursor && { cursor }),
            }),
          ),
        (page) => page.records,
      )
      for (const { did, rkey } of records ?? []) {
        uris.add(`at://${did}/${MARGIN_NOTE}/${rkey}`)
      }
    }),
  )
  return [...uris]
}

/**
 * Where the servers of accounts are remembered between readings, by DID:
 * a server rarely moves, and every read of an account's records waits for
 * it
 */
export interface KnownServers {
  get(did: string): Promise<string | undefined>
  set(did: string, server: string): void
  /** A server that refused or failed: the account may have moved */
  forget(did: string): void
}

/** The server that holds an account's repository */
export async function findServer(
  read: Read,
  did: string,
): Promise<string | undefined> {
  const document = did.startsWith('did:plc:')
    ? await read<{ service?: { id: string; serviceEndpoint: unknown }[] }>(
        `${PLC_DIRECTORY}/${did}`,
      )
    : did.startsWith('did:web:')
      ? await read<{ service?: { id: string; serviceEndpoint: unknown }[] }>(
          `https://${did.slice('did:web:'.length)}/.well-known/did.json`,
        )
      : undefined
  const server = document?.service?.find(({ id }) =>
    id.endsWith('#atproto_pds'),
  )
  return typeof server?.serviceEndpoint === 'string'
    ? server.serviceEndpoint
    : undefined
}

interface MarginNote {
  target?: {
    source?: string
    selector?: {
      type?: string
      exact?: string
      prefix?: string
      suffix?: string
    }
  }
  body?: { value?: string }
  createdAt?: string
}

/** A margin.at note read from its author's server; none if it picks nothing */
export async function readMarginNote(
  read: Read,
  uri: string,
  find: (did: string) => Promise<string | undefined>,
): Promise<Entry | undefined> {
  const { did, collection, rkey } = parseAtUri(uri)
  const server = await find(did)
  if (!server) return undefined
  const record = await read<{ value: MarginNote }>(
    url(server, '/xrpc/com.atproto.repo.getRecord', {
      repo: did,
      collection,
      rkey,
    }),
  )
  const selector = record?.value.target?.selector
  if (selector?.type !== 'TextQuoteSelector' || !selector.exact) {
    return undefined
  }
  // A note quotes the passage whole: its first words and its last would
  // name it as well, but not as it reads
  return {
    uri,
    source: 'margin.at',
    author: did,
    createdAt: record?.value.createdAt,
    passages: [
      {
        prefix: selector.prefix && lastWords(selector.prefix),
        start: selector.exact,
        suffix: selector.suffix && firstWords(selector.suffix),
      },
    ],
    address: record?.value.target?.source?.split('#')[0],
    text: record?.value.body?.value,
    url: `https://margin.at/at/${did}/${rkey}`,
  }
}

/**
 * The context of a passage, cut to a few words: a text directive's prefix
 * and suffix are matched within one block, which margin.at's context may
 * run past.
 */
function lastWords(text: string): string | undefined {
  const words = text.split(/\s+/).filter(Boolean).slice(-3)
  return words.length > 0 ? words.join(' ') : undefined
}

function firstWords(text: string): string | undefined {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(' ')
    .replace(/[.,;:!?]+$/, '')
  return words || undefined
}

/** The accounts the site's account follows */
export async function readFollows(
  read: Read,
  server: string,
  did: string,
): Promise<Set<string>> {
  const follows = await pages(
    (cursor) =>
      read<{
        records: { value: { subject?: string } }[]
        cursor?: string
      }>(
        url(server, '/xrpc/com.atproto.repo.listRecords', {
          repo: did,
          collection: FOLLOW,
          limit: '100',
          ...(cursor && { cursor }),
        }),
      ),
    (page) => page.records,
  )
  return new Set(
    follows?.flatMap(({ value }) => (value.subject ? [value.subject] : [])),
  )
}

/** A like made before what it likes is unlikely; a day allows for clocks */
const CLOCK_SLACK = 24 * 60 * 60 * 1000

/**
 * The records the site's account likes, on Bluesky and on margin.at, read
 * newest first and no further back than `since` (milliseconds): a like is
 * younger than what it likes. Without `since`, as far as the guard goes.
 */
export async function readLikes(
  read: Read,
  server: string,
  did: string,
  since?: number,
): Promise<Set<string>> {
  const liked = new Set<string>()
  for (const collection of LIKES) {
    let cursor: string | undefined
    for (let index = 0; index < MAX_PAGES; index++) {
      const page = await read<{
        records: { uri: string; value: { subject?: { uri?: string } } }[]
        cursor?: string
      }>(
        url(server, '/xrpc/com.atproto.repo.listRecords', {
          repo: did,
          collection,
          limit: '100',
          ...(cursor && { cursor }),
        }),
      )
      if (!page) break
      let older = false
      for (const record of page.records) {
        const subject = record.value.subject?.uri
        if (subject) liked.add(subject)
        const made = tidTime(parseAtUri(record.uri).rkey)
        if (since !== undefined && made !== undefined && made < since) {
          older = true
        }
      }
      if (older || !page.cursor || page.records.length === 0) break
      cursor = page.cursor
    }
  }
  return liked
}

/** Whether a record's words may show on the site */
export function isTrusted(
  record: { uri: string; author: string },
  siteDid: string,
  trust: Trust,
): boolean {
  return (
    record.author === siteDid ||
    trust.follows.has(record.author) ||
    trust.liked.has(record.uri)
  )
}

/**
 * Whether a shown record's passages are also marked in the post's text: the
 * site's own, and anyone else's only while the site's account likes it,
 * a followed account's included
 */
export function isMarked(
  record: { uri: string; author: string },
  siteDid: string,
  trust: Trust,
): boolean {
  return record.author === siteDid || trust.liked.has(record.uri)
}

/** Who these accounts are, as Bluesky knows them */
async function profiles(
  read: Read,
  dids: string[],
): Promise<Map<string, Profile>> {
  const known = new Map<string, Profile>()
  for (let index = 0; index < dids.length; index += 25) {
    const query = new URLSearchParams()
    dids.slice(index, index + 25).forEach((did) => query.append('actors', did))
    const answer = await read<{
      profiles: {
        did: string
        handle: string
        displayName?: string
        avatar?: string
      }[]
    }>(`${BLUESKY_PUBLIC}/xrpc/app.bsky.actor.getProfiles?${query}`)
    for (const { did, handle, displayName, avatar } of answer?.profiles ?? []) {
      known.set(did, { handle, displayName, avatar })
    }
  }
  return known
}

/** How long a source has to answer before it is left out, in milliseconds */
export const TIMEOUT = 10_000

/**
 * Why an address gave no answer: `unread` when the source could not answer
 * now, `refused` when it answered that it would not (a 4xx but 429)
 */
type Trouble = 'unread' | 'refused'

/** Whether an answer says the source could not answer now */
function failed(status: number): boolean {
  return status >= 500 || status === 429
}

/**
 * Reads each address once, whoever asks again, and gives up on a source
 * that does not answer in time: one that hangs is left out as one that
 * fails is, and the rest shows. What gave no answer is told in `troubles`.
 * Each answer is read and parsed once: the Worker pays the CPU of every
 * body it reads, and a body left unread holds one of the six connections
 * workerd keeps waiting.
 */
function readingOnce(
  fetch: Fetch,
  timeout: number,
  troubles: Map<string, Trouble>,
): Read {
  const answers = new Map<string, Promise<unknown>>()
  return <T>(address: string) => {
    let answer = answers.get(address)
    if (!answer) {
      let timer: ReturnType<typeof setTimeout> | undefined
      answer = Promise.race([
        fetch(address).then(async (response) => {
          if (!response.ok) {
            troubles.set(
              address,
              failed(response.status) ? 'unread' : 'refused',
            )
            await response.body?.cancel()
            return undefined
          }
          return JSON.parse(await response.text()) as unknown
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`No answer from ${address}`)),
            timeout,
          )
        }),
      ])
        .catch((error: unknown) => {
          // A body that is not JSON is an answer, if a useless one
          if (!(error instanceof SyntaxError)) troubles.set(address, 'unread')
          return undefined
        })
        .finally(() => clearTimeout(timer))
      answers.set(address, answer)
    }
    return answer as Promise<T | undefined>
  }
}

const newestFirst = (a: Entry, b: Entry) =>
  (b.createdAt ?? '').localeCompare(a.createdAt ?? '')

/**
 * Everything the page shows of what points at the post. `readWaiting` also
 * reads the words of the margin.at notes that wait for a like, which the
 * page never does: it only needs to know that they are there.
 */
export async function readMentions(
  fetchOnce: Fetch,
  subject: MentionsSubject,
  {
    readWaiting = false,
    timeout = TIMEOUT,
    servers,
  }: {
    readWaiting?: boolean
    timeout?: number
    /** Servers found by an earlier reading, which are not asked again */
    servers?: KnownServers
  } = {},
): Promise<Mentions> {
  const troubles = new Map<string, Trouble>()
  const read = readingOnce(fetchOnce, timeout, troubles)
  // The servers taken from what was remembered, to forget those that fail
  const remembered = new Map<string, string>()
  const find = async (did: string) => {
    const known = await servers?.get(did)
    if (known) {
      remembered.set(did, known)
      return known
    }
    const server = await findServer(read, did)
    if (server) servers?.set(did, server)
    return server
  }
  const { documentUri } = subject
  const [mentioning, ofDocument, recommending, bluesky, notes, server] =
    await Promise.all([
      linkingRecords(read, targets(subject)),
      // A Bluesky post's card names the document it links to, whatever the
      // address it links with (a query, a trailing slash)
      documentUri
        ? linkingRecords(
            read,
            [documentUri],
            (collection) => !NOT_MENTIONS.has(collection),
          )
        : Promise.resolve(undefined),
      documentUri
        ? linkingRecords(
            read,
            [documentUri],
            (collection) => collection === RECOMMEND,
          )
        : Promise.resolve(undefined),
      blueskyPassages(read, subject),
      marginNotes(read, subject),
      find(subject.siteDid),
    ])

  const candidates = [
    ...bluesky,
    ...notes.map((uri) => ({ uri, author: parseAtUri(uri).did })),
  ]
  const follows = server
    ? await readFollows(read, server, subject.siteDid)
    : new Set<string>()
  // A followed account's record shows without a like, and is marked with
  // one: every record but the site's own needs its likes read
  const needLike = candidates.filter(({ author }) => author !== subject.siteDid)
  const times = needLike.map(
    ({ uri }) => tidTime(parseAtUri(uri).rkey) ?? Number.NEGATIVE_INFINITY,
  )
  const liked =
    server && needLike.length > 0
      ? await readLikes(
          read,
          server,
          subject.siteDid,
          times.some((time) => time === Number.NEGATIVE_INFINITY)
            ? undefined
            : Math.min(...times) - CLOCK_SLACK,
        )
      : new Set<string>()
  const trust: Trust = { follows, liked }

  const trusted = (record: { uri: string; author: string }) =>
    isTrusted(record, subject.siteDid, trust)
  const notesToRead = notes.filter(
    (uri) => readWaiting || trusted({ uri, author: parseAtUri(uri).did }),
  )
  const readNotes = (
    await Promise.all(notesToRead.map((uri) => readMarginNote(read, uri, find)))
  ).filter((entry): entry is Entry => entry !== undefined)

  // A like shows the site's account beside the record: asked with the rest
  const likes = candidates.some(
    ({ uri, author }) => author !== subject.siteDid && liked.has(uri),
  )
  // margin.at names no one: Bluesky does, for the same account
  const who = await profiles(read, [
    ...new Set([
      ...readNotes.map(({ author }) => author),
      ...(likes ? [subject.siteDid] : []),
    ]),
  ])
  for (const note of readNotes) Object.assign(note, who.get(note.author))

  const entries = [...bluesky, ...readNotes]
  const waitingNotes = readWaiting
    ? []
    : notes
        .filter((uri) => !notesToRead.includes(uri))
        .map((uri): Entry => ({
          uri,
          source: 'margin.at',
          author: parseAtUri(uri).did,
          passages: [],
          url: `https://margin.at/at/${parseAtUri(uri).did}/${parseAtUri(uri).rkey}`,
        }))

  const troubled = new Set(
    [...troubles.keys()].map((address) => new URL(address).origin),
  )
  for (const [did, server] of remembered) {
    if (troubled.has(new URL(server).origin)) servers?.forget(did)
  }

  const shown = entries.filter(trusted).sort(newestFirst)
  for (const entry of shown) {
    if (isMarked(entry, subject.siteDid, trust)) entry.marked = true
    if (entry.author !== subject.siteDid && trust.liked.has(entry.uri)) {
      entry.liked = true
    }
  }

  return {
    mentions:
      mentioning || ofDocument
        ? new Set([...(mentioning ?? []), ...(ofDocument ?? [])]).size
        : undefined,
    recommendations: recommending?.size,
    shown,
    ...(shown.some((entry) => entry.liked) && {
      site: who.get(subject.siteDid) ?? {},
    }),
    waiting: [
      ...entries.filter((entry) => !trusted(entry)),
      ...waitingNotes,
    ].sort(newestFirst),
    unread: [...troubles]
      .filter(([, trouble]) => trouble === 'unread')
      .map(([address]) => address),
  }
}
