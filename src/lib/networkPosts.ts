import { fileError, type DirectiveSpec, type GenericNode } from 'myst-common'
import { visit } from 'unist-util-visit'

import { formatDay } from './days.ts'
import { countNoun, formatCount } from './intl.ts'
import { once } from './once.ts'
import type { Messages } from './processor.ts'

/** Where a post is from, and how the place is named */
const NETWORKS = { bluesky: 'Bluesky', x: 'X' } as const

type Network = keyof typeof NETWORKS

/** What an address says of the post it names */
interface Reference {
  network: Network
  /** Whose post: a handle or a DID on Bluesky, a user name on X */
  account: string
  /** The post among theirs: a record key on Bluesky, a number on X */
  key: string
}

/**
 * The post an address names: a page of bsky.app or the `at://` address of
 * its record, or a page of x.com, under its former name too.
 */
export function postReference(address: string): Reference | undefined {
  const record = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/?#]+)$/.exec(
    address,
  )
  if (record) return { network: 'bluesky', account: record[1], key: record[2] }

  if (!URL.canParse(address)) return undefined
  const { protocol, hostname, pathname } = new URL(address)
  if (protocol !== 'https:') return undefined
  const host = hostname.replace(/^(?:www|mobile)\./, '')

  if (host === 'bsky.app') {
    const page = /^\/profile\/([^/]+)\/post\/([^/]+)\/?$/.exec(pathname)
    if (page) return { network: 'bluesky', account: page[1], key: page[2] }
  }
  if (host === 'x.com' || host === 'twitter.com') {
    const page = /^\/([^/]+)\/status\/(\d+)(?:\/|$)/.exec(pathname)
    if (page) return { network: 'x', account: page[1], key: page[2] }
  }
  return undefined
}

/** The page of a post, where it is read on its network */
function postAddress({ network, account, key }: Reference): string {
  return network === 'bluesky'
    ? `https://bsky.app/profile/${account}/post/${key}`
    : `https://x.com/${account}/status/${key}`
}

/** A part of a post's text: words, or words that lead somewhere */
interface Inline {
  text: string
  link?: string
}

/** A picture of a post: an image, or the still of a video */
interface Media {
  image: string
  alt: string
  width?: number
  height?: number
  /** The image at its full size, or the post, where a video plays */
  link: string
  video?: boolean
}

/** The page a post links to, as its network shows it */
interface Card {
  address: string
  title: string
  description?: string
  image?: string
}

/** A post as it is shown, whatever network it is from */
/**
 * What a network says of who an account is, as its own embed shows it: a
 * check, of a kind and a colour of the network's
 */
type Badge =
  /** Bluesky: an account a trusted verifier verified */
  | 'verified'
  /** Bluesky: a trusted verifier */
  | 'verifier'
  /** X: an account that subscribes */
  | 'blue'
  /** X: an organization */
  | 'business'
  /** X: a government or one of its officials */
  | 'government'
  /** X: an account verified before checks were sold */
  | 'legacy'

/** What a badge says, read aloud */
const BADGES: Record<Badge, string> = {
  verified: 'Verified account',
  verifier: 'Trusted verifier',
  blue: 'Verified account',
  business: 'Verified organization',
  government: 'Verified government account',
  legacy: 'Verified account',
}

/** The organization an account of X is affiliated with, by its picture */
interface Affiliation {
  name: string
  image: string
  link?: string
}

interface Author {
  name: string
  handle?: string
  address: string
  avatar?: string
  badge?: Badge
  affiliation?: Affiliation
}

/** What a network counts of a post, as its own embed shows them */
interface Counts {
  likes?: number
  replies?: number
  reposts?: number
}

interface NetworkPost {
  network: Network
  address: string
  author: Author
  /** What its network counted of it when it was read: the post's own only */
  counts?: Counts
  /** When it was posted, as its network writes it */
  date: string
  text: Inline[]
  media: Media[]
  card?: Card
  /** The post it quotes, shown without what that one quotes */
  quoted?: NetworkPost
}

/** Why a post is not shown as its network has it */
type Unread =
  /** Its network no longer has it */
  | 'gone'
  /** Its author shows their posts to signed-in accounts only */
  | 'signed-in'
  /** Its network could not be read */
  | 'unchecked'

/** An address of the web, or nothing: what a post names is not trusted */
function web(address: unknown): string | undefined {
  if (typeof address !== 'string' || !URL.canParse(address)) return undefined
  return /^https?:$/.test(new URL(address).protocol) ? address : undefined
}

/** What an address answers: its status, and its body when it is JSON */
export interface Answer {
  status: number
  body?: unknown
}

/** Asks an address for JSON, and rejects when nothing answers */
export type FetchJson = (address: string) => Promise<Answer>

/** Asks an address for JSON, once a build (`once`) */
export const fetchJson: FetchJson = once(requestJson)

async function requestJson(address: string): Promise<Answer> {
  const response = await fetch(address, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  })
  const type = response.headers.get('content-type') ?? ''
  return {
    status: response.status,
    body: type.includes('json') ? await response.json() : undefined,
  }
}

/** The body of an answer that has one, or the reason it has none */
function bodyOf({ status, body }: Answer): unknown {
  if (status < 200 || status > 299) throw new Error(`it answered ${status}`)
  if (typeof body !== 'object' || body === null) {
    throw new Error('it did not answer with JSON')
  }
  return body
}

/*
 * Bluesky: a post is read from the public API of its AppView, which answers
 * without an account.
 */

const BLUESKY = 'https://public.api.bsky.app/xrpc'

interface BlueskyAuthor {
  did: string
  handle: string
  displayName?: string
  avatar?: string
  labels?: { val: string }[]
  verification?: {
    verifiedStatus?: string
    trustedVerifierStatus?: string
  }
}

interface BlueskyRecord {
  $type?: string
  text?: string
  createdAt?: string
  facets?: {
    index: { byteStart: number; byteEnd: number }
    features: { $type?: string; uri?: string; did?: string; tag?: string }[]
  }[]
}

interface BlueskySize {
  width: number
  height: number
}

/** What a post shows with its text, as the API has it ready to be shown */
interface BlueskyEmbed {
  $type?: string
  images?: {
    thumb: string
    fullsize: string
    alt?: string
    aspectRatio?: BlueskySize
  }[]
  thumbnail?: string
  alt?: string
  aspectRatio?: BlueskySize
  external?: {
    uri: string
    title: string
    description?: string
    thumb?: string
  }
  /** The record quoted, which is held in another when the post has media too */
  record?: BlueskyQuoted & { record?: BlueskyQuoted }
  media?: BlueskyEmbed
}

interface BlueskyQuoted {
  $type?: string
  uri?: string
  author?: BlueskyAuthor
  value?: BlueskyRecord
  embeds?: BlueskyEmbed[]
}

interface BlueskyPost {
  uri: string
  author: BlueskyAuthor
  record: BlueskyRecord
  embed?: BlueskyEmbed
  likeCount?: number
  replyCount?: number
  repostCount?: number
}

/**
 * The check of a Bluesky account, as Bluesky's embed decides it: a trusted
 * verifier has one of its own, valid or not as a verifier, and shows it when
 * it is valid as one or is verified itself.
 */
function blueskyBadge({ verification }: BlueskyAuthor): Badge | undefined {
  if (!verification) return undefined
  const { verifiedStatus, trustedVerifierStatus } = verification
  const verifier = ['valid', 'invalid'].includes(trustedVerifierStatus ?? '')
  const verified =
    verifiedStatus === 'valid' || trustedVerifierStatus === 'valid'
  if (!verified) return undefined
  return verifier ? 'verifier' : 'verified'
}

/**
 * Whether an account asks that its posts be shown to signed-in accounts only
 * (`!no-unauthenticated`), which a page of the web cannot check of a reader.
 */
function signedInOnly(author: BlueskyAuthor): boolean {
  return (author.labels ?? []).some(
    (label) => label.val === '!no-unauthenticated',
  )
}

/**
 * The text of a Bluesky post with its links: a facet names a part of the
 * text by its bytes in UTF-8, and says what it is (a link, an account, a
 * tag).
 */
function blueskyText(record: BlueskyRecord): Inline[] {
  const bytes = new TextEncoder().encode(record.text ?? '')
  const decoder = new TextDecoder()
  const words = (start: number, end: number) =>
    decoder.decode(bytes.subarray(start, end))

  const inlines: Inline[] = []
  let at = 0
  const facets = (record.facets ?? []).toSorted(
    (a, b) => a.index.byteStart - b.index.byteStart,
  )
  for (const { index, features } of facets) {
    const { byteStart: start, byteEnd: end } = index
    // One that overlaps the facet before it, or is not of the text
    if (start < at || end <= start || end > bytes.length) continue

    let link: string | undefined
    for (const feature of features) {
      const kind = feature.$type?.split('#')[1]
      if (kind === 'link') link ??= web(feature.uri)
      if (kind === 'mention' && feature.did) {
        link ??= `https://bsky.app/profile/${feature.did}`
      }
      if (kind === 'tag' && feature.tag) {
        link ??= `https://bsky.app/hashtag/${encodeURIComponent(feature.tag)}`
      }
    }
    if (!link) continue

    if (start > at) inlines.push({ text: words(at, start) })
    inlines.push({ text: words(start, end), link })
    at = end
  }
  if (at < bytes.length) inlines.push({ text: words(at, bytes.length) })
  return inlines
}

function blueskyPost(
  uri: string,
  author: BlueskyAuthor,
  record: BlueskyRecord,
  embeds: BlueskyEmbed[],
  quotes: boolean,
): NetworkPost {
  // By the account's DID: a handle can change, and then names another page
  const profile = `https://bsky.app/profile/${author.did}`
  const address = `${profile}/post/${uri.split('/').pop()}`

  const post: NetworkPost = {
    network: 'bluesky',
    address,
    author: {
      name: author.displayName?.trim() || author.handle,
      // What the API says of an account whose handle does not lead to it
      handle: author.handle === 'handle.invalid' ? undefined : author.handle,
      address: profile,
      // 128 pixels wide, where the API names the image as it was uploaded
      avatar: web(author.avatar)?.replace(
        '/img/avatar/',
        '/img/avatar_thumbnail/',
      ),
      badge: blueskyBadge(author),
    },
    date: record.createdAt ?? '',
    text: blueskyText(record),
    media: [],
  }

  for (const embed of embeds) {
    // A post that quotes with media of its own holds both
    const shown = [embed, ...(embed.media ? [embed.media] : [])]
    for (const { images, thumbnail, alt, aspectRatio, external } of shown) {
      for (const image of images ?? []) {
        const [thumb, full] = [web(image.thumb), web(image.fullsize)]
        if (!thumb) continue
        post.media.push({
          image: thumb,
          alt: image.alt ?? '',
          link: full ?? thumb,
          ...image.aspectRatio,
        })
      }
      const still = web(thumbnail)
      if (still) {
        post.media.push({
          image: still,
          alt: alt ?? '',
          link: address,
          video: true,
          ...aspectRatio,
        })
      }
      const page = web(external?.uri)
      if (external && page) {
        post.card = {
          address: page,
          title: external.title.trim() || new URL(page).hostname,
          description: external.description?.trim() || undefined,
          image: web(external.thumb),
        }
      }
    }

    if (!quotes || !embed.record) continue
    const quoted = embed.record.record ?? embed.record
    // A post, and not a list or a feed, nor one its author keeps from here
    if (
      quoted?.uri &&
      quoted.author &&
      quoted.value?.$type === 'app.bsky.feed.post' &&
      !signedInOnly(quoted.author)
    ) {
      post.quoted = blueskyPost(
        quoted.uri,
        quoted.author,
        quoted.value,
        quoted.embeds ?? [],
        false,
      )
    }
  }
  return post
}

async function readBluesky(
  { account, key }: Reference,
  fetchJson: FetchJson,
): Promise<NetworkPost | Unread> {
  let did = account
  if (!account.startsWith('did:')) {
    const answer = await fetchJson(
      `${BLUESKY}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(account)}`,
    )
    // The handle leads to no account
    if (answer.status === 400) return 'gone'
    did = (bodyOf(answer) as { did: string }).did
  }

  const uri = `at://${did}/app.bsky.feed.post/${key}`
  const answer = await fetchJson(
    `${BLUESKY}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`,
  )
  const [post] = (bodyOf(answer) as { posts?: BlueskyPost[] }).posts ?? []
  if (!post) return 'gone'
  if (signedInOnly(post.author)) return 'signed-in'

  return {
    ...blueskyPost(
      post.uri,
      post.author,
      post.record,
      post.embed ? [post.embed] : [],
      true,
    ),
    counts: {
      likes: post.likeCount,
      replies: post.replyCount,
      reposts: post.repostCount,
    },
  }
}

/*
 * X: a post is read from the address its own embeds are read from, which
 * answers without an account. X documents none that does, but for oEmbed,
 * which has the text alone.
 */

const X = 'https://cdn.syndication.twimg.com/tweet-result'

interface XEntity {
  indices: [number, number]
}

interface XPost {
  __typename?: string
  id_str?: string
  text?: string
  created_at?: string
  /** The part of the text that is shown: the rest names its media */
  display_text_range?: [number, number]
  user?: {
    name: string
    screen_name: string
    profile_image_url_https?: string
    verified?: boolean
    is_blue_verified?: boolean
    verified_type?: string
    /** The organization it is affiliated with, shown as a badge */
    highlighted_label?: {
      description?: string
      badge?: { url?: string }
      url?: { url?: string }
    }
  }
  favorite_count?: number
  /** The replies to the post, and to them */
  conversation_count?: number
  entities?: {
    urls?: (XEntity & { expanded_url?: string; display_url?: string })[]
    user_mentions?: (XEntity & { screen_name?: string })[]
    hashtags?: (XEntity & { text?: string })[]
  }
  mediaDetails?: {
    type?: string
    media_url_https?: string
    ext_alt_text?: string
    original_info?: BlueskySize
  }[]
  quoted_tweet?: XPost
}

/** What X asks of who reads a post there: a number made of the post's */
function xToken(id: string): string {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

/** The text X writes with the three characters of HTML as entities */
function xWords(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

/**
 * The text of a post of X with its links: an entity names a part of the
 * text by its characters, and says what it is (a link, an account, a tag).
 */
function xText(post: XPost): Inline[] {
  const characters = Array.from(post.text ?? '')
  const [from, to] = post.display_text_range ?? [0, characters.length]
  const words = (start: number, end: number) =>
    xWords(characters.slice(start, end).join(''))

  const { urls = [], user_mentions = [], hashtags = [] } = post.entities ?? {}
  const links = [
    ...urls.map(({ indices, expanded_url, display_url }) => ({
      indices,
      text: display_url,
      link: web(expanded_url),
    })),
    ...user_mentions.map(({ indices, screen_name }) => ({
      indices,
      text: undefined,
      link: screen_name && `https://x.com/${screen_name}`,
    })),
    ...hashtags.map(({ indices, text }) => ({
      indices,
      text: undefined,
      link: text && `https://x.com/hashtag/${encodeURIComponent(text)}`,
    })),
  ].toSorted((a, b) => a.indices[0] - b.indices[0])

  const inlines: Inline[] = []
  let at = from
  for (const { indices, text, link } of links) {
    const [start, end] = indices
    if (start < at || end <= start || end > to || !link) continue
    if (start > at) inlines.push({ text: words(at, start) })
    inlines.push({ text: text ?? words(start, end), link })
    at = end
  }
  if (at < to) inlines.push({ text: words(at, to) })
  return inlines
}

/** The check of an account of X, as X's embed decides it */
function xBadge(user: NonNullable<XPost['user']>): Badge | undefined {
  if (user.verified_type === 'Government') return 'government'
  if (user.verified_type === 'Business') return 'business'
  if (user.is_blue_verified) return 'blue'
  return user.verified ? 'legacy' : undefined
}

/** The organization an account of X shows beside its name */
function xAffiliation(
  user: NonNullable<XPost['user']>,
): Affiliation | undefined {
  const label = user.highlighted_label
  const image = web(label?.badge?.url)
  if (!label || !image) return undefined
  return {
    name: label.description?.trim() || 'Affiliated organization',
    image,
    link: web(label.url?.url)?.replace(
      /^https:\/\/twitter\.com\//,
      'https://x.com/',
    ),
  }
}

function xPost(read: XPost, quotes: boolean): NetworkPost | undefined {
  const { user, id_str: id } = read
  if (!user || !id) return undefined
  const profile = `https://x.com/${user.screen_name}`
  const address = `${profile}/status/${id}`

  const post: NetworkPost = {
    network: 'x',
    address,
    author: {
      name: user.name.trim() || user.screen_name,
      handle: user.screen_name,
      address: profile,
      // 73 pixels wide, where the API names the one of 48
      avatar: web(user.profile_image_url_https)?.replace(
        '_normal.',
        '_bigger.',
      ),
      badge: xBadge(user),
      affiliation: xAffiliation(user),
    },
    date: read.created_at ?? '',
    text: xText(read),
    media: [],
  }

  for (const media of read.mediaDetails ?? []) {
    const image = web(media.media_url_https)
    if (!image) continue
    const video = media.type !== 'photo'
    post.media.push({
      image,
      alt: media.ext_alt_text ?? '',
      link: video ? address : `${image}?name=large`,
      ...(video ? { video } : {}),
      width: media.original_info?.width,
      height: media.original_info?.height,
    })
  }

  if (quotes && read.quoted_tweet) {
    post.quoted = xPost(read.quoted_tweet, false)
  }
  return post
}

async function readX(
  { key }: Reference,
  fetchJson: FetchJson,
): Promise<NetworkPost | Unread> {
  const answer = await fetchJson(`${X}?id=${key}&token=${xToken(key)}`)
  if (answer.status === 404) return 'gone'
  const read = bodyOf(answer) as XPost
  // What X answers of a post that was deleted, or that is its author's alone
  if (read.__typename !== 'Tweet') return 'gone'

  const post = xPost(read, true)
  if (!post) throw new Error('it answered without the post')
  return {
    ...post,
    counts: { likes: read.favorite_count, replies: read.conversation_count },
  }
}

/*
 * A post as markup. Its elements are named to the renderer one by one: a
 * quotation MyST knows of would be read for an attribution in its last line,
 * which a post's text is not written for.
 */

function element(
  name: string,
  properties: Record<string, string | number | undefined>,
  children: GenericNode[] = [],
): GenericNode {
  return {
    type: 'networkPostPart',
    data: { hName: name, hProperties: properties },
    children,
  }
}

function text(value: string): GenericNode {
  return { type: 'text', value }
}

/**
 * A link, named to the renderer as the rest is: MyST reads a link it knows
 * of for what it leads to (a DOI, a repository), and sets its text otherwise.
 */
function link(href: string, children: GenericNode[]): GenericNode {
  return element('a', { href }, children)
}

/**
 * A post's text as paragraphs: an empty line starts another, and a line that
 * ends starts another line of the same.
 */
function paragraphs(inlines: Inline[]): GenericNode[] {
  const all: GenericNode[][] = [[]]
  for (const inline of inlines) {
    if (inline.link) {
      const words = inline.text.replace(/\s+/g, ' ')
      all[all.length - 1].push(link(inline.link, [text(words)]))
      continue
    }
    for (const [index, block] of inline.text.split(/\n{2,}/).entries()) {
      if (index > 0) all.push([])
      for (const [line, words] of block.split('\n').entries()) {
        if (line > 0) all[all.length - 1].push({ type: 'break' })
        if (words) all[all.length - 1].push(text(words))
      }
    }
  }

  return all.flatMap((children) => {
    // The text ends where its last word does
    const last = children[children.length - 1]
    if (last?.type === 'text') last.value = String(last.value).trimEnd()
    while (children[0]?.type === 'break') children.shift()
    while (children[children.length - 1]?.type === 'break') children.pop()
    const said = children.some(
      (child) => child.type !== 'text' || String(child.value).trim(),
    )
    return said ? [{ type: 'paragraph', children }] : []
  })
}

/** An image of another site: asked for when it is neared, without a referrer */
function image(
  src: string,
  alt: string,
  properties: Record<string, string | number | undefined> = {},
): GenericNode {
  return element('img', {
    src,
    alt,
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
    ...properties,
  })
}

/**
 * Who posted and when: the account, then the day, which leads to the post on
 * its network. Read without the site's styles, it is a line of words.
 */
function byline(post: NetworkPost): GenericNode[] {
  const { author, network } = post
  const posted: GenericNode[] = post.date
    ? [
        element('time', { datetime: post.date }, [text(formatDay(post.date))]),
        // The network's name stays on the line of the word before it
        text(` on\u00a0${NETWORKS[network]}`),
      ]
    : [text(`On ${NETWORKS[network]}`)]

  return [
    ...(author.avatar
      ? [
          image(author.avatar, '', {
            class: 'network-post-avatar',
            width: 40,
            height: 40,
          }),
        ]
      : []),
    element('span', { class: 'network-post-who' }, [
      element('a', { class: 'network-post-name', href: author.address }, [
        text(author.name),
      ]),
      ...(author.badge
        ? [
            element('span', {
              class: 'network-post-badge',
              'data-badge': author.badge,
              role: 'img',
              'aria-label': BADGES[author.badge],
              title: BADGES[author.badge],
            }),
          ]
        : []),
      ...(author.affiliation ? [affiliation(author.affiliation)] : []),
    ]),
    text(' '),
    element('span', { class: 'network-post-posted' }, [
      ...(author.handle ? [text(`@${author.handle} · `)] : []),
      link(post.address, posted),
    ]),
  ]
}

/** The picture of the organization an account is affiliated with */
function affiliation({
  name,
  image: src,
  link: href,
}: Affiliation): GenericNode {
  const picture = image(src, name, { width: 16, height: 16 })
  const properties = { class: 'network-post-affiliation', title: name }
  return href
    ? element('a', { ...properties, href }, [picture])
    : element('span', properties, [picture])
}

/** The nouns of what a network counts, one and several */
const COUNTED: Record<keyof Counts, [string, string]> = {
  likes: ['like', 'likes'],
  replies: ['reply', 'replies'],
  reposts: ['repost', 'reposts'],
}

/**
 * What its network counted of a post, as its embed shows it: each count
 * that is not zero, by its icon and its number, its noun said aloud and read
 * without the site's styles. They are the counts of the build.
 */
function counts(post: NetworkPost): GenericNode[] {
  const shown = (Object.keys(COUNTED) as (keyof Counts)[]).filter(
    (kind) => (post.counts?.[kind] ?? 0) > 0,
  )
  if (shown.length === 0) return []
  return [
    element(
      'p',
      {
        class: 'network-post-counts',
        title: `As ${NETWORKS[post.network]} counted when this page was built`,
      },
      shown.map((kind, index) => {
        const count = post.counts?.[kind] ?? 0
        const [one, several] = COUNTED[kind]
        const after = index < shown.length - 1 ? ' · ' : ''
        return element(
          'span',
          { class: 'network-post-count', 'data-count': kind },
          [
            text(formatCount(count)),
            element('span', { class: 'network-post-count-words' }, [
              text(` ${countNoun(count, one, several)}${after}`),
            ]),
          ],
        )
      }),
    ),
  ]
}

/** The pictures of a post, each a link: to itself whole, or to its video */
function pictures(post: NetworkPost): GenericNode[] {
  if (post.media.length === 0) return []
  return [
    element(
      'div',
      { class: 'network-post-media' },
      post.media.map((media) => {
        const { width, height } = media
        const picture = image(media.image, media.alt, { width, height })
        return media.video
          ? element(
              'a',
              {
                class: 'network-post-video',
                href: media.link,
                'aria-label': `Play the video on ${NETWORKS[post.network]}`,
              },
              [picture],
            )
          : link(media.link, [picture])
      }),
    ),
  ]
}

/** The page a post links to: its title, which leads there, and what it says */
function card({ address, title, description, image: src }: Card): GenericNode {
  const line = (name: string, children: GenericNode[]) =>
    element('p', { class: `network-post-card-${name}` }, children)
  return element('div', { class: 'network-post-card' }, [
    ...(src ? [image(src, '')] : []),
    line('title', [link(address, [text(title)])]),
    ...(description ? [line('description', [text(description)])] : []),
    line('host', [text(new URL(address).hostname.replace(/^www\./, ''))]),
  ])
}

/** A post as a quotation of it, under who posted it */
function figure(post: NetworkPost): Pick<GenericNode, 'data' | 'children'> {
  const quoted = post.quoted ? figure(post.quoted) : undefined
  const said = [
    ...paragraphs(post.text),
    ...pictures(post),
    ...(post.card ? [card(post.card)] : []),
    ...(quoted ? [{ type: 'networkPost', ...quoted }] : []),
  ]
  return {
    data: {
      hName: 'figure',
      hProperties: { class: 'network-post', 'data-network': post.network },
    },
    children: [
      element('figcaption', {}, byline(post)),
      ...(said.length > 0
        ? [element('blockquote', { cite: post.address }, said)]
        : []),
      ...counts(post),
    ],
  }
}

/** What a post that is not read says of itself, after its link */
const NOTICES: Record<Unread, string> = {
  gone: 'no longer found there',
  'signed-in': 'shown there to signed-in accounts only',
  unchecked: 'not read: its network did not answer',
}

/**
 * A post that is not read from its network: the link to it, which says why,
 * and the text the post wrote of it, if it wrote one.
 */
function unread(
  reference: Reference,
  why: Unread,
  written: GenericNode[],
): Pick<GenericNode, 'data' | 'children'> {
  const { network, account } = reference
  const address = postAddress(reference)
  // An address can name an account by its DID, which is no name to read
  const by = account.startsWith('did:') ? '' : ` by @${account}`
  return {
    data: {
      hName: 'figure',
      hProperties: {
        class: 'network-post network-post-unread',
        'data-network': network,
      },
    },
    children: [
      element('figcaption', {}, [
        link(address, [text(`A post${by} on ${NETWORKS[network]}`)]),
        element('span', { class: 'network-post-notice' }, [
          text(` (${NOTICES[why]})`),
        ]),
      ]),
      ...(written.length > 0
        ? [element('blockquote', { cite: address }, written)]
        : []),
    ],
  }
}

/** The directive that shows a post of each network */
const DIRECTIVES = { bluesky: 'bsky-post', x: 'x-post' } as const

/** How a post of each network is named, as its directive's error says it */
const NAMED = {
  bluesky:
    'the address of its page (https://bsky.app/profile/…/post/…) or of its record (at://…/app.bsky.feed.post/…)',
  x: 'the address of its page (https://x.com/…/status/…)',
} as const

/**
 * The directive of a network: a post of it, shown with who posted it, its
 * text, its pictures and the link to it.
 *
 * ```
 * :::{bsky-post} https://bsky.app/profile/alice.example/post/3kabcdefghi2a
 * The post's text, as it was when this was written.
 * :::
 * ```
 *
 * The address is the reference. The post is read from its network
 * (`resolveNetworkPosts`). The text written in the directive is optional: it
 * is there to be read in the source, and to be shown when the post is gone
 * or could not be read.
 */
function postDirective(network: Network, addresses: string): DirectiveSpec {
  const name = DIRECTIVES[network]
  return {
    name,
    doc: `A post of ${NETWORKS[network]}, shown with its author and the link to it`,
    arg: { type: String, required: true, doc: addresses },
    body: {
      type: 'myst',
      doc: 'The text of the post, optional: what is shown when the post cannot be read',
    },
    run(data, vfile) {
      const address = typeof data.arg === 'string' ? data.arg.trim() : ''
      const written = (data.body ?? []) as GenericNode[]
      const reference = postReference(address)
      if (reference?.network !== network) {
        // A post of the other network has its own directive
        const other = reference
          ? `a post of ${NETWORKS[reference.network]}, which {${DIRECTIVES[reference.network]}} shows`
          : 'not one'
        fileError(
          vfile,
          `A post of ${NETWORKS[network]} is named by ${NAMED[network]}: "${address}" is ${other}`,
          { node: data.node, ruleId: name },
        )
        // What was written is still shown, as a quotation from nowhere
        return written.length > 0
          ? [{ type: 'blockquote', children: written }]
          : []
      }
      // The post is read from its network once the post that links it is
      // parsed
      return [{ type: 'networkPost', awaited: reference, children: written }]
    },
  }
}

/**
 * `{bsky-post}`: a post as the `app.bsky.feed.post` lexicon defines one,
 * whatever server holds it and whatever app it was written with.
 */
export const bskyPostDirective = postDirective(
  'bluesky',
  'The address of the post: its page on bsky.app, or the at:// address of its record',
)

/** `{x-post}`: a post of X */
export const xPostDirective = postDirective(
  'x',
  'The address of the post: its page on x.com, or on twitter.com',
)

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Gives each post of a network what the network has of it, at every build: the
 * author as they are named now, the text with its links, the pictures, the
 * page it links to and the post it quotes. What a network counts of a post
 * (likes, reposts) is left out: a page built once would say it wrong.
 *
 * - The network has the post: it is shown as the network has it, whatever
 *   the post wrote of it.
 * - The network no longer has it, its author shows their posts to signed-in
 *   accounts only, the network could not be read, or none is read here
 *   (`fetchJson` is not given): what is shown is the link to the post, which
 *   says so, and the text the post wrote of it. The post gets a warning.
 *
 * None of these fails: a build does not depend on another site.
 */
export async function resolveNetworkPosts(
  tree: GenericNode,
  messages: Messages,
  fetchJson?: FetchJson,
) {
  const awaited: GenericNode[] = []
  visit(tree, 'networkPost', (node: GenericNode) => {
    if (node.awaited) awaited.push(node)
  })

  for (const node of awaited) {
    const reference: Reference = node.awaited
    const warn = (message: string) => {
      messages.warnings ??= []
      messages.warnings.push({
        property: DIRECTIVES[reference.network],
        message,
      })
    }
    const written: GenericNode[] = node.children ?? []
    delete node.awaited
    const address = postAddress(reference)
    const network = NETWORKS[reference.network]

    let read: NetworkPost | Unread
    try {
      if (!fetchJson) throw new Error('no post is read here')
      read = await (reference.network === 'bluesky' ? readBluesky : readX)(
        reference,
        fetchJson,
      )
    } catch (error) {
      warn(
        `The post at "${address}" could not be read from ${network}: ${reason(error)}`,
      )
      read = 'unchecked'
    }

    if (read === 'gone') {
      warn(`${network} no longer has the post at "${address}"`)
    } else if (read === 'signed-in') {
      warn(
        `The author of the post at "${address}" shows their posts to signed-in accounts only: it is not shown`,
      )
    }
    Object.assign(
      node,
      typeof read === 'string'
        ? unread(reference, read, written)
        : figure(read),
    )
  }
}
