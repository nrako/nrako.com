/**
 * What points at a post from the AT Protocol: every record that mentions it,
 * shown as far as its author's level allows (`levelOf`), the recommendations
 * of its document, and the passages others picked out of it. Read by the
 * mentions Worker (`workers/mentions/`) for a post's pages, and by the
 * command.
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
const BLUESKY_POST = 'app.bsky.feed.post'
const FOLLOW = 'app.bsky.graph.follow'
const BLOCK = 'app.bsky.graph.block'
const LIKES = ['app.bsky.feed.like', 'at.margin.like']

/** Bluesky's moderation service, whose labels leave a mention out */
export const BLUESKY_MODERATION = 'did:plc:ar7c4by46qjdydhdevvrndac'
/** The label of an author who asks not to be shown to signed-out readers */
export const NOT_PUBLIC = '!no-unauthenticated'
/** How old an account is to show who it is, in months */
export const IDENTITY_MONTHS = 3
/** The handles Bluesky's own servers give out */
const BLUESKY_HANDLES = '.bsky.social'
/** How many accounts' servers are asked their handles, a refresh */
export const DOMAIN_CHECKS = 5

/** The site's endpoint that answers what points at a post */
export function mentionsPath(slug: string): string {
  return `/api/mentions/${slug}`
}

/** The prerendered subject of a post, which that endpoint reads */
export function mentionsSubjectPath(slug: string): string {
  return `/mentions/${slug}.json`
}

/** The site's page that lists every mention of a post */
export function mentionsPagePath(slug: string): string {
  return `/posts/${slug}/mentions`
}

/**
 * The apps the site links a record to, by its collection: a record of
 * another app is listed by its collection, without a link. Semble and
 * Leaflet are named; their address of a record is not known for sure.
 */
const APPS: Record<
  string,
  { name: string; url?: (did: string, rkey: string) => string }
> = {
  [BLUESKY_POST]: {
    name: 'Bluesky',
    url: (did, rkey) => `https://bsky.app/profile/${did}/post/${rkey}`,
  },
  [MARGIN_NOTE]: {
    name: 'margin.at',
    url: (did, rkey) => `https://margin.at/at/${did}/${rkey}`,
  },
  'network.cosmik.card': { name: 'Semble' },
  'pub.leaflet.comment': { name: 'Leaflet' },
}

/** The app of a record and where it is read, as the site knows them */
export function recordApp(uri: string): { app?: string; url?: string } {
  const { did, collection, rkey } = parseAtUri(uri)
  const known = APPS[collection]
  return {
    ...(known && { app: known.name }),
    ...(known?.url && { url: known.url(did, rkey) }),
  }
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
  /** That text with its links, when it has any */
  parts?: TextPart[]
  /** Where it is read, off the site */
  url: string
  /**
   * What a margin.at note is for, as the W3C annotation model names it:
   * `highlighting`, `bookmarking`, `commenting`…
   */
  motivation?: string
}

/**
 * A piece of a record's text: its words, or a link, whole, where the text
 * may show it shortened. `site` for a link to the site itself.
 */
export interface TextPart {
  text: string
  link?: string
  site?: true
}

/**
 * A Bluesky post's text cut at its links (its facets, by UTF-8 bytes), each
 * link whole; undefined for a text without links
 */
export function textParts(
  text: string,
  facets: BlueskyPost['record']['facets'],
  siteHost: string,
): TextPart[] | undefined {
  const links = (facets ?? [])
    .flatMap(({ index, features }) => {
      const uri = features?.find(
        (feature) => feature.$type === 'app.bsky.richtext.facet#link',
      )?.uri
      return index && uri && /^https?:\/\//.test(uri) ? [{ ...index, uri }] : []
    })
    .sort((a, b) => a.byteStart - b.byteStart)
  if (links.length === 0) return undefined
  const bytes = new TextEncoder().encode(text)
  const decode = (from: number, to: number) =>
    new TextDecoder().decode(bytes.slice(from, to))
  const parts: TextPart[] = []
  let at = 0
  for (const { byteStart, byteEnd, uri } of links) {
    if (byteStart < at || byteEnd > bytes.length) continue
    if (byteStart > at) parts.push({ text: decode(at, byteStart) })
    const site = new URL(uri).hostname.replace(/^www\./, '') === siteHost
    parts.push({
      text: decode(byteStart, byteEnd),
      link: uri,
      ...(site && { site }),
    })
    at = byteEnd
  }
  if (at < bytes.length) parts.push({ text: decode(at, bytes.length) })
  return parts
}

/** How much of a link's host shows when the site does not vouch for it */
const HOST_START = 9

/**
 * The parts without their links to other sites: of each, the start of its
 * host as text (`www.examp…`), so that an address the site does not stand
 * by is neither followed nor read whole
 */
export function withoutLinks(parts: TextPart[]): TextPart[] {
  return parts.map((part) =>
    part.link && !part.site
      ? { text: `${new URL(part.link).hostname.slice(0, HOST_START)}…` }
      : part,
  )
}

/** A label, as Bluesky's views carry them */
export interface Label {
  src: string
  val: string
  neg?: boolean
}

/** An account, as Bluesky's views and profiles describe it */
export interface Author {
  did: string
  handle?: string
  displayName?: string
  avatar?: string
  labels?: Label[]
  /** When Bluesky's index first saw the account: not the account's claim */
  createdAt?: string
  verification?: { verifiedStatus?: string; trustedVerifierStatus?: string }
}

/**
 * How much of a mention shows, by what the site's account knows of its
 * author: nothing, the link, who wrote it, or what they wrote
 */
export type Level = 'out' | 'link' | 'identity' | 'whole'

/** A mention, as the site's page lists it */
export interface Listed {
  /** The record's `at://` address */
  uri: string
  /** Its collection, the name of an app the site does not know */
  kind: string
  /** The app the site knows it as */
  app?: string
  /** Where it is read, built by the site; none for an app it does not know */
  url?: string
  createdAt?: string
  level: Exclude<Level, 'out'>
  /** Its author asks not to be shown to signed-out readers */
  notPublic?: true
  /** Its author's account is younger than `IDENTITY_MONTHS` */
  recent?: true
  /** The site's account likes it: someone else's record */
  liked?: true
  /**
   * What a margin.at note is for, as the W3C annotation model names it:
   * `highlighting`, `bookmarking`, `commenting`…
   */
  motivation?: string
  /**
   * What was counted of it, but zero: what draws attention. A Bluesky
   * post's, from the search; a margin.at note's, from Constellation, and
   * none when it was not read
   */
  counts?: Counts
  /**
   * The first three letters of its author's handle, for a link: the
   * mentions of one account read as one without naming it
   */
  handleStart?: string
  /** The labels its author gave it (`porn`, `sexual`…): not read until liked */
  labelled?: string[]
  /** Who wrote it: from the `identity` level */
  author?: string
  handle?: string
  displayName?: string
  avatar?: string
  /**
   * What its author wrote, from the `identity` level, but under a label.
   * Its links to other sites are whole only when the site's account stands
   * by the record (its own, a followed account's, a liked one): else the
   * start of their host, as text
   */
  text?: string
  parts?: TextPart[]
  /** The words of the post it picks out, as a text fragment names them */
  passages?: TextDirective[]
  /**
   * The address its passages are of, without its fragment: the post's page
   * or the permalink of a version, which a link to them opens
   */
  address?: string
  /**
   * An annotation: its passages show under the post. Of the `whole` level,
   * and a liked record of an author who is not public, which then has its
   * passages and its link without who wrote it; never a reply to the
   * announcement, whose passages are in the reactions
   */
  annotation?: true
  /**
   * An annotation whose passages are also marked in the post's text: the
   * site's own, and a record the site's account likes
   */
  marked?: true
}

/** The annotations among the mentions listed, in their order */
export function annotations(listed: Listed[] | undefined): Listed[] {
  return listed?.filter(({ annotation }) => annotation) ?? []
}

/** Who an account is, as Bluesky knows it */
export type Profile = Pick<Entry, 'handle' | 'displayName' | 'avatar'>

/** What the site's account says of others, by its own public records */
export interface Trust {
  follows: Set<string>
  /** The records it likes, by `at://` address */
  liked: Set<string>
  /** The accounts it blocks */
  blocks: Set<string>
}

export interface Mentions {
  /**
   * The mentions listed: records that point at the page, a version or the
   * document, but for recommendations, reads and those left out; none:
   * unread
   */
  mentions?: number
  /** Recommendations of the document; none: unread */
  recommendations?: number
  /** Every mention but those left out, newest first */
  listed: Listed[]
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

/** What the site's endpoint sends a post's pages: what they show */
export interface MentionsAnswer {
  mentions?: number
  recommendations?: number
  listed: Listed[]
  /** The site's account, when it likes a record shown */
  site?: Profile
  /** A source did not answer: the list may be incomplete */
  incomplete?: true
  /** When the sources were read, as an ISO date */
  readAt: string
}

/** The answer a page gets of what was read at `readAt` */
export function mentionsAnswer(
  { mentions, recommendations, listed, site, unread }: Mentions,
  readAt: Date,
): MentionsAnswer {
  return {
    mentions,
    recommendations,
    listed,
    ...(site && { site }),
    ...(unread.length > 0 && { incomplete: true }),
    readAt: readAt.toISOString(),
  }
}

/** At most this many pages of a list are read, as a guard */
const MAX_PAGES = 10
/** The items asked for a page: a shorter page is the last */
const PAGE_SIZE = 100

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
    const found = items(page)
    all.push(...found)
    if (!page.cursor || found.length < PAGE_SIZE) break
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

export type Links = Record<string, Record<string, { records: number }>>

/**
 * The margin.at notes a refresh reads from their authors' servers, those of
 * known accounts after those shown whole, which are all read
 */
export const NOTES_READ = 15

/** The margin.at notes whose likes and replies a refresh counts */
export const NOTE_COUNTS = 10

/**
 * What margin.at counts of a note, from what links to it: its likes
 * (`at.margin.like`, by `subject`) and its replies (`at.margin.reply`, by
 * `parent`), as margin.at's lexicons define them. Empty when there is none.
 */
export function marginCounts(links: Links): Counts {
  const likes = links['at.margin.like']?.['.subject.uri']?.records ?? 0
  const replies = links['at.margin.reply']?.['.parent.uri']?.records ?? 0
  return {
    ...(likes > 0 && { likes }),
    ...(replies > 0 && { replies }),
  }
}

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
                  limit: String(PAGE_SIZE),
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

export interface BlueskyPost {
  uri: string
  author: Author & { did: string; handle: string }
  /** Labels of the post: its author's and moderation's */
  labels?: Label[]
  indexedAt?: string
  likeCount?: number
  replyCount?: number
  repostCount?: number
  quoteCount?: number
  record: {
    text?: string
    createdAt?: string
    reply?: { root?: { uri: string }; parent?: { uri: string } }
    facets?: {
      index?: { byteStart: number; byteEnd: number }
      features?: { $type?: string; uri?: string }[]
    }[]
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

/**
 * An address as the site serves it, without its query and its fragment:
 * `www.`, a trailing slash and `.html` lead to the same page. Undefined for
 * what is no `http(s)` address.
 */
export function pageOf(link: string): string | undefined {
  let address: URL
  try {
    address = new URL(link)
  } catch {
    return undefined
  }
  if (!/^https?:$/.test(address.protocol)) return undefined
  const host = address.hostname.replace(/^www\./, '')
  const path = address.pathname.replace(/\.html$/, '').replace(/\/+$/, '')
  return `${host}${path}`
}

/** The target a link leads to, whatever its query and its fragment */
function targetOf(link: string, targetsToMatch: string[]): string | undefined {
  const page = pageOf(link)
  return page === undefined
    ? undefined
    : targetsToMatch.find((target) => pageOf(target) === page)
}

/** The passages a link names in one of the targets */
export function linkedPassages(
  links: string[],
  targetsToMatch: string[],
): TextDirective[] {
  const passages = links.flatMap((link) => {
    const at = link.indexOf('#')
    if (at === -1 || !targetOf(link, targetsToMatch)) return []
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
    if (at === -1 || textDirectives(link.slice(at + 1)).length === 0) continue
    const target = targetOf(link, targetsToMatch)
    if (target) return target
  }
  return undefined
}

/** The search answers at most this many posts, and no next page unsigned */
const SEARCH_LIMIT = 100

/**
 * Every Bluesky post that links the site's domain, newest first: one
 * answer for every post of the site. Without sign-in the search refuses a
 * cursor; when the page is full, the older ones are asked by date, with a
 * term, as a best effort. Undefined when the search did not answer.
 */
export async function searchDomain(
  read: Read,
  domain: string,
  warn: (message: string) => void = () => {},
): Promise<BlueskyPost[] | undefined> {
  const search = (query: Record<string, string>) =>
    read<{ posts: BlueskyPost[] }>(
      url(BLUESKY_SEARCH, '/xrpc/app.bsky.feed.searchPosts', {
        ...query,
        domain,
        limit: String(SEARCH_LIMIT),
      }),
    )
  const newest = await search({ q: '*' })
  if (!newest) return undefined
  const last = newest.posts.at(-1)
  if (newest.posts.length < SEARCH_LIMIT || !last) return newest.posts
  warn(`mentions: ${SEARCH_LIMIT} posts link ${domain}: older ones by date`)
  const until = last.indexedAt ?? last.record.createdAt
  const older = until
    ? await search({ q: domain, until, sort: 'latest' })
    : undefined
  const seen = new Set(newest.posts.map(({ uri }) => uri))
  return [
    ...newest.posts,
    ...(older?.posts.filter(({ uri }) => !seen.has(uri)) ?? []),
  ]
}

/** What Bluesky counted of a post when it was read, but zero */
export interface Counts {
  likes?: number
  replies?: number
  reposts?: number
  quotes?: number
}

/** A post's counts, those that are not zero; none when all are */
export function countsOf(post: BlueskyPost): Counts | undefined {
  const counts: Counts = Object.fromEntries(
    (
      [
        ['likes', post.likeCount],
        ['replies', post.replyCount],
        ['reposts', post.repostCount],
        ['quotes', post.quoteCount],
      ] as const
    ).filter(([, count]) => typeof count === 'number' && count > 0),
  )
  return Object.keys(counts).length > 0 ? counts : undefined
}

/** A Bluesky post that links the post, and what it says of its author */
interface FoundPost {
  counts?: Counts
  entry: Entry
  author: Author
  labels?: Label[]
  /** A reply to the announcement: its passages are in the reactions */
  inReactions: boolean
}

/** The Bluesky posts among those found that link the post or a version */
export function blueskyMentions(
  posts: BlueskyPost[],
  subject: MentionsSubject,
): FoundPost[] {
  const addresses = targets(subject)
  const found = new Map<string, FoundPost>()
  for (const post of posts) {
    const links = postLinks(post)
    if (found.has(post.uri)) continue
    if (!links.some((link) => targetOf(link, addresses))) continue
    const reply = post.record.reply
    found.set(post.uri, {
      entry: {
        uri: post.uri,
        source: 'Bluesky',
        author: post.author.did,
        handle: post.author.handle,
        displayName: post.author.displayName,
        avatar: post.author.avatar,
        createdAt: post.record.createdAt,
        passages: linkedPassages(links, addresses),
        address: linkedAddress(links, addresses),
        text: post.record.text,
        parts: textParts(
          post.record.text ?? '',
          post.record.facets,
          new URL(subject.page).hostname.replace(/^www\./, ''),
        ),
        url: recordApp(post.uri).url ?? '',
      },
      author: post.author,
      labels: post.labels,
      counts: countsOf(post),
      inReactions: Boolean(
        subject.announcementUri &&
        (reply?.root?.uri === subject.announcementUri ||
          reply?.parent?.uri === subject.announcementUri),
      ),
    })
  }
  return [...found.values()]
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
  const address = did.startsWith('did:plc:')
    ? `${PLC_DIRECTORY}/${did}`
    : did.startsWith('did:web:')
      ? `https://${did.slice('did:web:'.length)}/.well-known/did.json`
      : undefined
  const document =
    address === undefined
      ? undefined
      : await read<{ service?: { id: string; serviceEndpoint: unknown }[] }>(
          address,
        )
  const server = document?.service?.find(({ id }) =>
    id.endsWith('#atproto_pds'),
  )
  return typeof server?.serviceEndpoint === 'string'
    ? server.serviceEndpoint
    : undefined
}

/** A note of margin.at, as its record (`at.margin.note`) has it */
export interface MarginNote {
  target?: {
    source?: string
    /** The page's title, as the note's author's browser read it */
    title?: string
    selector?: {
      type?: string
      exact?: string
      prefix?: string
      suffix?: string
    }
  }
  body?: { value?: string }
  /** What the note is for, as the W3C annotation model names it */
  motivation?: string
  createdAt?: string
}

/**
 * A margin.at note read from its author's server: its passage, or none for
 * a note of the whole page (a bookmark)
 */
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
  // An answer without a record, as a server may give for one it deleted
  if (!record?.value) return undefined
  const passage = notePassage(record.value)
  return {
    uri,
    source: 'margin.at',
    author: did,
    createdAt: record.value.createdAt,
    passages: passage ? [passage] : [],
    ...(record.value.motivation && { motivation: record.value.motivation }),
    address: record.value.target?.source?.split('#')[0],
    text: record.value.body?.value,
    url: recordApp(uri).url ?? '',
  }
}

/** What a margin.at note is when it is no annotation */
export type NoteKind = 'highlight' | 'bookmark'

/** What a note of each kind says it is */
export const NOTE_KINDS: Record<NoteKind, string> = {
  highlight: 'Highlighted',
  bookmark: 'Bookmarked',
}

/**
 * What a margin.at note is when it is no annotation: by its motivation,
 * else a passage with no words of its author's.
 */
export function noteKind(
  note: { motivation?: string; text?: string },
  hasPassages: boolean,
): NoteKind | undefined {
  if (note.motivation === 'bookmarking') return 'bookmark'
  if (note.motivation === 'highlighting') return 'highlight'
  if (!note.motivation && !note.text && hasPassages) return 'highlight'
  return undefined
}

/**
 * What a reader does to a margin.at note where it is read: a highlight is
 * annotated, anything else replied to
 */
export function noteAction(kind: NoteKind | undefined): string {
  return kind === 'highlight' ? 'Annotate' : 'Reply'
}

/**
 * The passage a margin.at note picks out of its page, as a text directive,
 * or none for a note of the whole page (a bookmark). A note quotes the
 * passage whole: its first words and its last would name it as well, but
 * not as it reads.
 */
export function notePassage(note: MarginNote): TextDirective | undefined {
  const selector = note.target?.selector
  if (selector?.type !== 'TextQuoteSelector' || !selector.exact) {
    return undefined
  }
  return {
    prefix: selector.prefix && lastWords(selector.prefix),
    start: selector.exact,
    suffix: selector.suffix && firstWords(selector.suffix),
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

/** The records of a collection in an account's repository, as far as the guard goes */
function listRecords<Value>(
  read: Read,
  server: string,
  did: string,
  collection: string,
): Promise<{ value: Value }[] | undefined> {
  return pages(
    (cursor) =>
      read<{ records: { value: Value }[]; cursor?: string }>(
        url(server, '/xrpc/com.atproto.repo.listRecords', {
          repo: did,
          collection,
          limit: String(PAGE_SIZE),
          ...(cursor && { cursor }),
        }),
      ),
    (page) => page.records,
  )
}

/** The accounts the site's account follows, or blocks */
export async function readSubjects(
  read: Read,
  server: string,
  did: string,
  collection: typeof FOLLOW | typeof BLOCK,
): Promise<Set<string>> {
  const records = await listRecords<{ subject?: string }>(
    read,
    server,
    did,
    collection,
  )
  return new Set(
    records?.flatMap(({ value }) => (value.subject ? [value.subject] : [])),
  )
}

/**
 * The records the site's account likes, on Bluesky and on margin.at, the
 * newest first, as far as the guard goes: their authors are known too
 */
export async function readLikes(
  read: Read,
  server: string,
  did: string,
): Promise<Set<string>> {
  const liked = new Set<string>()
  for (const collection of LIKES) {
    const records = await listRecords<{ subject?: { uri?: string } }>(
      read,
      server,
      did,
      collection,
    )
    for (const { value } of records ?? []) {
      if (value.subject?.uri) liked.add(value.subject.uri)
    }
  }
  return liked
}

/** Whether Bluesky's moderation labelled it */
function moderated(labels: Label[] = []): boolean {
  return labels.some(({ src, neg }) => src === BLUESKY_MODERATION && !neg)
}

/** Whether an account asks not to be shown to signed-out readers */
export function isNotPublic(author?: Author): boolean {
  return Boolean(
    author?.labels?.some(({ val, neg }) => val === NOT_PUBLIC && !neg),
  )
}

/** Whether an account is verified, as Bluesky's embed decides it */
function verified(author?: Author): boolean {
  const { verifiedStatus, trustedVerifierStatus } = author?.verification ?? {}
  return verifiedStatus === 'valid' || trustedVerifierStatus === 'valid'
}

/** Whether Bluesky's index has known an account for `IDENTITY_MONTHS` */
function oldEnough(author: Author | undefined, now: Date): boolean {
  if (!author?.createdAt) return false
  const since = new Date(author.createdAt)
  if (Number.isNaN(since.getTime())) return false
  since.setUTCMonth(since.getUTCMonth() + IDENTITY_MONTHS)
  return since <= now
}

/** What decides a mention's level, besides the mention */
export interface LevelContext {
  siteDid: string
  trust: Trust
  /** The accounts whose handle is a domain of their own */
  ownDomains: Set<string>
  now: Date
}

/**
 * How much of a mention shows. A block or a label of Bluesky's moderation
 * leaves it out. An author who asks not to be shown to signed-out readers
 * is never named nor quoted. The site's own, a followed account's, a liked
 * record and any record of an author one of whose records is liked show
 * whole. A verified account, a handle on its own domain or an account old
 * enough show who wrote it. The rest is a link. A label its author set is
 * of the record, not of the account: its author shows as for any other of
 * theirs, and what was written does not until the record is liked itself.
 */
export function levelOf(
  record: { uri: string; author: string; labels?: Label[] },
  author: Author | undefined,
  { siteDid, trust, ownDomains, now }: LevelContext,
): { level: Level; notPublic?: true; labelled?: string[]; recent?: true } {
  const did = record.author
  if (trust.blocks.has(did)) return { level: 'out' }
  if (moderated(record.labels) || moderated(author?.labels)) {
    return { level: 'out' }
  }
  if (isNotPublic(author)) return { level: 'link', notPublic: true }
  const liked = trust.liked.has(record.uri)
  const selfLabels = (record.labels ?? [])
    .filter(({ src, val, neg }) => src === did && !neg && !val.startsWith('!'))
    .map(({ val }) => val)
  // Labelled by its author and not liked: who wrote it at most
  const labelled =
    selfLabels.length > 0 && !liked
      ? { labelled: [...new Set(selfLabels)] }
      : undefined
  const likedAuthor = [...trust.liked].some(
    (uri) => parseAtUri(uri).did === did,
  )
  if (did === siteDid || trust.follows.has(did) || liked || likedAuthor) {
    return labelled ? { level: 'identity', ...labelled } : { level: 'whole' }
  }
  if (verified(author) || ownDomains.has(did) || oldEnough(author, now)) {
    return { level: 'identity', ...labelled }
  }
  // Younger than `IDENTITY_MONTHS`, as far as Bluesky's index tells
  const known = author?.createdAt && !Number.isNaN(Date.parse(author.createdAt))
  return known
    ? { level: 'link', recent: true, ...labelled }
    : { level: 'link', ...labelled }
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
): Promise<Map<string, Author>> {
  const known = new Map<string, Author>()
  for (let index = 0; index < dids.length; index += 25) {
    const query = new URLSearchParams()
    dids.slice(index, index + 25).forEach((did) => query.append('actors', did))
    const answer = await read<{ profiles: Author[] }>(
      `${BLUESKY_PUBLIC}/xrpc/app.bsky.actor.getProfiles?${query}`,
    )
    for (const profile of answer?.profiles ?? [])
      known.set(profile.did, profile)
  }
  return known
}

/**
 * Where the handles a server gives out are remembered between readings, by
 * the server's address
 */
export interface KnownDomains {
  get(server: string): Promise<string[] | undefined>
  set(server: string, suffixes: string[]): void
}

/**
 * Whether an account's handle is a domain of its own: its server says the
 * suffixes it gives out, and the handle ends with none of them. A handle
 * of Bluesky's own needs no question. Undefined when it cannot be told.
 */
export async function hasOwnDomain(
  read: Read,
  handle: string | undefined,
  server: () => Promise<string | undefined>,
  domains?: KnownDomains,
): Promise<boolean | undefined> {
  if (!handle || handle === 'handle.invalid') return false
  if (handle.endsWith(BLUESKY_HANDLES)) return false
  const at = await server()
  if (!at) return undefined
  let suffixes = await domains?.get(at)
  if (!suffixes) {
    const described = await read<{ availableUserDomains?: string[] }>(
      url(at, '/xrpc/com.atproto.server.describeServer', {}),
    )
    if (!described) return undefined
    suffixes = described.availableUserDomains ?? []
    domains?.set(at, suffixes)
  }
  return !suffixes.some((suffix) => handle.endsWith(suffix))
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

const newestFirst = (a: { createdAt?: string }, b: { createdAt?: string }) =>
  (b.createdAt ?? '').localeCompare(a.createdAt ?? '')

/** Who an account is, as the page may show it */
function profileOf(author?: Author): Profile {
  return {
    handle: author?.handle,
    displayName: author?.displayName,
    avatar: author?.avatar,
  }
}

/** The first letters of a handle, when it has a valid one */
function handleStartOf(handle?: string): { handleStart?: string } {
  return handle && handle !== 'handle.invalid'
    ? { handleStart: handle.slice(0, 3) }
    : {}
}

/** A mention found, before its level is known */
interface Found {
  uri: string
  author: string
  /** The record's labels, when its view has them */
  labels?: Label[]
  profile?: Author
  /** What it says, once read: a Bluesky post as the search gave it, a note */
  record?: Entry
  /**
   * A reply to the announcement that the site's account neither wrote nor
   * likes: its passages are in the reactions. One it wrote or likes
   * annotates as any record it stands by does
   */
  inReactions?: boolean
  counts?: Counts
}

/**
 * Everything the pages show of what points at the post. `readWaiting` also
 * reads the words of the margin.at notes that wait for a like, which the
 * pages never do: they only need to know that they are there.
 */
export async function readMentions(
  fetchOnce: Fetch,
  subject: MentionsSubject,
  {
    readWaiting = false,
    timeout = TIMEOUT,
    servers,
    domains,
    now = new Date(),
    warn,
  }: {
    readWaiting?: boolean
    timeout?: number
    /** Servers found by an earlier reading, which are not asked again */
    servers?: KnownServers
    /** The handles servers give out, found by an earlier reading */
    domains?: KnownDomains
    now?: Date
    /** Where what does not fail but is worth telling goes */
    warn?: (message: string) => void
  } = {},
): Promise<Mentions> {
  const troubles = new Map<string, Trouble>()
  const read = readingOnce(fetchOnce, timeout, troubles)
  const siteDid = subject.siteDid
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
  // Bluesky's posts are found by its search, whatever the link's form
  const otherApps = (collection: string) => collection !== BLUESKY_POST
  const [onTargets, onDocument, recommending, posts, server] =
    await Promise.all([
      linkingRecords(read, targets(subject), otherApps),
      documentUri
        ? linkingRecords(
            read,
            [documentUri],
            (collection) =>
              otherApps(collection) && !NOT_MENTIONS.has(collection),
          )
        : Promise.resolve(undefined),
      documentUri
        ? linkingRecords(
            read,
            [documentUri],
            (collection) => collection === RECOMMEND,
          )
        : Promise.resolve(undefined),
      searchDomain(read, new URL(subject.page).hostname, warn),
      find(siteDid),
    ])

  const bluesky = blueskyMentions(posts ?? [], subject)
  const others = [...new Set([...(onTargets ?? []), ...(onDocument ?? [])])]

  const none = new Set<string>()
  const [follows, blocks] = server
    ? await Promise.all([
        readSubjects(read, server, siteDid, FOLLOW),
        readSubjects(read, server, siteDid, BLOCK),
      ])
    : [none, none]
  const anyoneElse =
    bluesky.some(({ entry }) => entry.author !== siteDid) ||
    others.some((uri) => parseAtUri(uri).did !== siteDid)
  const liked =
    server && anyoneElse ? await readLikes(read, server, siteDid) : none
  const trust: Trust = { follows, liked, blocks }

  // Who wrote the other apps' records, and the site's account when it likes
  // a record: one request per 25 accounts
  const likes = [
    ...bluesky.map(({ entry }) => entry),
    ...others.map((uri) => ({ uri, author: parseAtUri(uri).did })),
  ].some(({ uri, author }) => author !== siteDid && liked.has(uri))
  const who = await profiles(read, [
    ...new Set([
      ...others.map((uri) => parseAtUri(uri).did),
      ...(likes ? [siteDid] : []),
    ]),
  ])

  const found: Found[] = [
    ...bluesky.map(({ entry, author, labels, counts, inReactions }) => ({
      uri: entry.uri,
      counts,
      author: entry.author,
      labels,
      profile: author,
      record: entry,
      inReactions:
        inReactions && entry.author !== siteDid && !liked.has(entry.uri),
    })),
    ...others.map((uri) => ({
      uri,
      author: parseAtUri(uri).did,
      profile: who.get(parseAtUri(uri).did),
    })),
  ]

  // A handle on a domain of its own is only asked of the server when it
  // would change the level, for a few accounts a refresh: the others are a
  // link until a later one
  const base: LevelContext = { siteDid, trust, ownDomains: none, now }
  const toAsk = [
    ...new Set(
      found
        .filter(
          (record) =>
            levelOf(record, record.profile, base).level === 'link' &&
            levelOf(record, record.profile, {
              ...base,
              ownDomains: new Set([record.author]),
            }).level === 'identity',
        )
        .map(({ author }) => author),
    ),
  ].slice(0, DOMAIN_CHECKS)
  const ownDomains = new Set<string>()
  await Promise.all(
    toAsk.map(async (did) => {
      const handle = found.find(({ author }) => author === did)?.profile?.handle
      if (await hasOwnDomain(read, handle, () => find(did), domains)) {
        ownDomains.add(did)
      }
    }),
  )
  const context: LevelContext = { ...base, ownDomains }
  const levels = new Map(
    found.map((record) => [
      record.uri,
      levelOf(record, record.profile, context),
    ]),
  )
  const levelAt = (
    uri: string,
  ): { level: Level; notPublic?: true; labelled?: string[]; recent?: true } =>
    levels.get(uri) ?? { level: 'out' }
  const visible = (uri: string) => {
    const { level, notPublic } = levelAt(uri)
    // A liked passage of an author who is not public is shown, without them
    return level === 'whole' || Boolean(notPublic && liked.has(uri))
  }

  const notes = others.filter(
    (uri) => parseAtUri(uri).collection === MARGIN_NOTE,
  )
  // Those shown whole are all read. Of a known account's, the newest (by
  // their keys, which are dates) while fewer than `NOTES_READ` are read:
  // one request a note. The others are listed without what they say.
  const wholeNotes = notes.filter(
    (uri) => visible(uri) || (readWaiting && levelAt(uri).level !== 'out'),
  )
  const knownNotes = notes
    .filter((uri) => {
      const { level, labelled } = levelAt(uri)
      return !wholeNotes.includes(uri) && level === 'identity' && !labelled
    })
    .sort((a, b) => (parseAtUri(a).rkey < parseAtUri(b).rkey ? 1 : -1))
    .slice(0, Math.max(0, NOTES_READ - wholeNotes.length))
  const notesToRead = [...wholeNotes, ...knownNotes]
  const readNotes = (
    await Promise.all(notesToRead.map((uri) => readMarginNote(read, uri, find)))
  ).filter((entry): entry is Entry => entry !== undefined)
  for (const note of readNotes) {
    Object.assign(note, profileOf(who.get(note.author)))
    const mention = found.find(({ uri }) => uri === note.uri)
    if (mention) mention.record = note
  }

  const troubled = new Set(
    [...troubles.keys()].map((address) => new URL(address).origin),
  )
  for (const [did, server] of remembered) {
    if (troubled.has(new URL(server).origin)) servers?.forget(did)
  }

  // What a record says, its links to other sites cut unless vouched for
  const writtenBy = (entry: Entry, vouched: boolean) => {
    if (!entry.parts) return { text: entry.text }
    const parts = vouched ? entry.parts : withoutLinks(entry.parts)
    return { text: parts.map(({ text }) => text).join(''), parts }
  }

  // What the site's account itself stands by: its own, a follow, a like
  const vouches = ({ uri, author }: { uri: string; author: string }) =>
    author === siteDid || follows.has(author) || liked.has(uri)
  // What picks out words of the post: a note of the whole page has none,
  // and a reply to the announcement the site neither wrote nor likes is in
  // the reactions
  const entries = found.flatMap(({ record, inReactions }) =>
    record && record.passages.length > 0 && !inReactions ? [record] : [],
  )
  const waitingNotes = notes
    .filter(
      (uri) =>
        !visible(uri) &&
        levelAt(uri).level !== 'out' &&
        // A note of the whole page waits as one not read: it has no words
        !readNotes.some((note) => note.uri === uri && note.passages.length > 0),
    )
    .map((uri): Entry => {
      const { did } = parseAtUri(uri)
      return {
        uri,
        source: 'margin.at',
        author: did,
        passages: [],
        url: recordApp(uri).url ?? '',
      }
    })

  const listed = found
    .flatMap((record): Listed[] => {
      const { level, notPublic, labelled, recent } = levelAt(record.uri)
      if (level === 'out') return []
      const { collection, rkey } = parseAtUri(record.uri)
      const made = tidTime(rkey)
      const entry = record.record
      const passages =
        entry && entry.passages.length > 0
          ? { passages: entry.passages, address: entry.address }
          : undefined
      // Its passages show under the post
      const annotation = passages && !record.inReactions && visible(record.uri)
      const createdAt =
        entry?.createdAt ??
        (made === undefined ? undefined : new Date(made).toISOString())
      const { profile } = record
      // What was written shows once its author does, but under a label
      const written = level === 'whole' || (level === 'identity' && !labelled)
      return [
        {
          uri: record.uri,
          kind: collection,
          ...recordApp(record.uri),
          ...(createdAt && { createdAt }),
          level,
          ...(notPublic && { notPublic }),
          ...(labelled && { labelled }),
          ...(recent && { recent }),
          ...(record.counts && { counts: record.counts }),
          ...(record.author !== siteDid &&
            liked.has(record.uri) && { liked: true }),
          ...(level === 'link' &&
            !notPublic && {
              ...handleStartOf(profile?.handle),
            }),
          ...(level !== 'link' && {
            author: record.author,
            ...profileOf(profile),
          }),
          ...(written &&
            entry && {
              ...writtenBy(entry, vouches(record)),
              ...(entry.motivation && { motivation: entry.motivation }),
            }),
          // A liked passage of an author who is not public shows without them
          ...((written || annotation) && passages),
          ...(annotation && { annotation: true }),
          ...(annotation &&
            isMarked(record, siteDid, trust) && { marked: true }),
        },
      ]
    })
    .sort(newestFirst)

  // What margin.at counted of its notes, from Constellation: one request a
  // note, the newest first, `NOTE_COUNTS` at most. A note not read has none,
  // not zeros.
  await Promise.all(
    listed
      .filter(({ kind }) => kind === MARGIN_NOTE)
      .slice(0, NOTE_COUNTS)
      .map(async (mention) => {
        const all = await read<{ links: Links }>(
          url(CONSTELLATION, '/links/all', { target: mention.uri }),
        )
        if (all) mention.counts = marginCounts(all.links)
      }),
  )
  return {
    mentions: posts || onTargets || onDocument ? listed.length : undefined,
    recommendations: recommending?.size,
    listed,
    ...(likes && {
      site: profileOf(who.get(siteDid)),
    }),
    waiting: [
      ...entries.filter(
        ({ uri }) => !visible(uri) && levelAt(uri).level !== 'out',
      ),
      ...waitingNotes,
    ].sort(newestFirst),
    unread: [...troubles]
      .filter(([, trouble]) => trouble === 'unread')
      .map(([address]) => address),
  }
}
