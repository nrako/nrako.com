import { fileError, type DirectiveSpec, type GenericNode } from 'myst-common'
import { mystParse } from 'myst-parser'
import { visit } from 'unist-util-visit'

import { formatDay } from './days.ts'
import { countNoun, formatCount } from './intl.ts'
import { linkResponse } from './linkCache.ts'
import {
  CONSTELLATION,
  findServer,
  marginCounts,
  noteAction,
  noteKind,
  NOTE_KINDS,
  notePassage,
  type Links,
  type MarginNote,
  type NoteKind,
} from './mentions.ts'
import { once } from './once.ts'
import type { Messages } from './processor.ts'
import { signedInOnly } from './richLinkDetails.ts'
import { textFragment } from './textDirectives.ts'

/** Where a post is from, and how the place is named */
export const NETWORKS = {
  bluesky: 'Bluesky',
  x: 'X',
  margin: 'margin.at',
} as const

type Network = keyof typeof NETWORKS

/** What each network calls what is posted there */
const POSTS = { bluesky: 'post', x: 'post', margin: 'note' } as const

/** What an address says of the post it names */
export interface Reference {
  network: Network
  /** Whose post: a handle or a DID on Bluesky and margin.at, a user name on X */
  account: string
  /** The post among theirs: a record key on Bluesky and margin.at, a number on X */
  key: string
}

const MARGIN_NOTE = 'at.margin.note'

/**
 * The post an address names: a page of bsky.app or the `at://` address of
 * its record, a page of x.com, under its former name too, or a note of
 * margin.at, by its page or its record.
 */
export function postReference(address: string): Reference | undefined {
  const record =
    /^at:\/\/([^/]+)\/(app\.bsky\.feed\.post|at\.margin\.note)\/([^/?#]+)$/.exec(
      address,
    )
  if (record) {
    const network = record[2] === MARGIN_NOTE ? 'margin' : 'bluesky'
    return { network, account: record[1], key: record[3] }
  }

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
  if (host === 'margin.at') {
    // `/<account>/note/<key>`, as margin.at shares a note, or `/at/<DID>/<key>`
    const page =
      /^\/([^/]+)\/note\/([^/]+)\/?$/.exec(pathname) ??
      /^\/at\/(did:[^/]+)\/([^/]+)\/?$/.exec(pathname)
    if (page) return { network: 'margin', account: page[1], key: page[2] }
  }
  return undefined
}

/** The page of a post, where it is read on its network */
function postAddress({ network, account, key }: Reference): string {
  if (network === 'margin') return `https://margin.at/${account}/note/${key}`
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
  /**
   * A video of Bluesky as its record holds it, by the CIDs of its blobs: what
   * plays it in the page (`:play:`), from its author's server
   */
  blob?: VideoBlob
}

/** A video's file, and the files of its captions, by their CIDs */
interface VideoBlob {
  cid: string
  captions: { lang: string; cid: string }[]
}

/** The page a post links to, as its network shows it */
interface Card {
  address: string
  title: string
  description?: string
  image?: string
}

/**
 * The page a note of margin.at is about, and the words of it the note picks
 * out, if it picks some: a bookmark is of the whole page
 */
interface Target {
  address: string
  /** The words, as the note quotes them */
  passage?: string
  /** The address of the words, as a text fragment names them on the page */
  passageAddress?: string
}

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

/** A post as it is shown, whatever network it is from */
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
  /** The page a note of margin.at is about, before its text */
  target?: Target
  /** What a note of margin.at is when it is no annotation (`noteKind`) */
  kind?: NoteKind
  /**
   * Shown from its copy, its network no longer having it: its pictures and
   * the one of the page it links to, which were the post's on the network's
   * servers, are said to be gone, and the site shows none of them. The
   * account's picture stays, as it does while the account does, over the
   * tint of its place.
   */
  gone?: boolean
}

/**
 * A post its network no longer has, as its copy shows it: without its
 * pictures, nor those of the post it quotes. The site does not host what a
 * network took down, which may have been taken down for a reason.
 */
function withoutPictures(post: NetworkPost): NetworkPost {
  return {
    ...post,
    gone: true,
    quoted: post.quoted && withoutPictures(post.quoted),
  }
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
export function web(address: unknown): string | undefined {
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
  const response = await linkResponse(address, 'application/json')
  const type = response.headers.get('content-type') ?? ''
  return {
    status: response.status,
    body: type.includes('json') ? await response.json() : undefined,
  }
}

/** The body of an answer that has one, or the reason it has none */
export function bodyOf({ status, body }: Answer): unknown {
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
  /** What the post shows with its text, as its record holds it */
  embed?: BlueskyRecordEmbed
  facets?: {
    index: { byteStart: number; byteEnd: number }
    features: { $type?: string; uri?: string; did?: string; tag?: string }[]
  }[]
}

/** A video's captions, held in the record only: the view has none */
interface BlueskyRecordEmbed {
  $type?: string
  captions?: { lang?: string; file?: { ref?: { $link?: string } } }[]
  /** The media of a post that quotes another */
  media?: BlueskyRecordEmbed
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
  /** A video's file, by the CID of its blob */
  cid?: string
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
    for (const {
      images,
      cid,
      thumbnail,
      alt,
      aspectRatio,
      external,
    } of shown) {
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
          ...(isCid(cid) && { blob: { cid, captions: captionsOf(record) } }),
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

/** A CID as a blob is named by: base32, lowercase */
function isCid(cid: unknown): cid is string {
  return typeof cid === 'string' && /^b[a-z2-7]+$/.test(cid)
}

/** The captions of a post's video, by language, as its record holds them */
function captionsOf({ embed }: BlueskyRecord): VideoBlob['captions'] {
  const captions = embed?.captions ?? embed?.media?.captions ?? []
  return captions.flatMap(({ lang, file }) => {
    const cid = file?.ref?.$link
    return lang && isCid(cid) ? [{ lang, cid }] : []
  })
}

/** The DID of an account named by its handle or its DID, or none */
async function didOf(
  account: string,
  fetchJson: FetchJson,
): Promise<string | undefined> {
  if (account.startsWith('did:')) return account
  const answer = await fetchJson(
    `${BLUESKY}/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(account)}`,
  )
  // The handle leads to no account
  if (answer.status === 400) return undefined
  return (bodyOf(answer) as { did: string }).did
}

/** What Bluesky answers of a post: its view, which a copy keeps */
async function answerOfBluesky(
  { account, key }: Reference,
  fetchJson: FetchJson,
): Promise<BlueskyPost | 'gone'> {
  const did = await didOf(account, fetchJson)
  if (!did) return 'gone'

  const uri = `at://${did}/app.bsky.feed.post/${key}`
  const answer = await fetchJson(
    `${BLUESKY}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`,
  )
  const [post] = (bodyOf(answer) as { posts?: BlueskyPost[] }).posts ?? []
  return post ?? 'gone'
}

/** A post of Bluesky, from what Bluesky answered of it */
function fromBluesky(post: BlueskyPost): NetworkPost | Unread {
  if (!post.author || !post.record) {
    throw new Error('it answered without the post')
  }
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

/** What X answers of a post, which a copy keeps */
async function answerOfX(
  { key }: Reference,
  fetchJson: FetchJson,
): Promise<XPost | 'gone'> {
  const answer = await fetchJson(`${X}?id=${key}&token=${xToken(key)}`)
  if (answer.status === 404) return 'gone'
  const read = bodyOf(answer) as XPost
  // What X answers of a post that was deleted, or that is its author's alone
  return read.__typename === 'Tweet' ? read : 'gone'
}

/** A post of X, from what X answered of it */
function fromX(read: XPost): NetworkPost {
  const post = xPost(read, true)
  if (!post) throw new Error('it answered without the post')
  return {
    ...post,
    counts: { likes: read.favorite_count, replies: read.conversation_count },
  }
}

/*
 * margin.at: a note is a record of its author's repository, read from
 * Slingshot, a cache of the network's records that answers for any account;
 * its author is read from Bluesky's AppView, as margin.at shows them, and
 * its likes and replies from Constellation, as margin.at counts them.
 */

const RECORDS =
  'https://slingshot.microcosm.blue/xrpc/com.atproto.repo.getRecord'

/** What is read of a note of margin.at, which a copy keeps */
interface MarginAnswer {
  uri: string
  value: MarginNote & { createdAt?: string }
  author: BlueskyAuthor
  /** What links to it, from which its likes and replies are counted */
  links?: Links
}

async function answerOfMargin(
  { account, key }: Reference,
  fetchJson: FetchJson,
): Promise<MarginAnswer | 'gone'> {
  const did = await didOf(account, fetchJson)
  if (!did) return 'gone'

  const query = new URLSearchParams({
    repo: did,
    collection: MARGIN_NOTE,
    rkey: key,
  })
  const answer = await fetchJson(`${RECORDS}?${query}`)
  // What Slingshot answers of a record that is not, or no longer, there
  if (
    answer.status === 400 &&
    (answer.body as { error?: string } | undefined)?.error === 'RecordNotFound'
  ) {
    return 'gone'
  }
  const { uri, value } = bodyOf(answer) as {
    uri?: string
    value?: MarginAnswer['value']
  }
  if (!uri || typeof value !== 'object' || value === null) {
    throw new Error('it answered without the note')
  }

  // Only the counts are optional. Both lookups can start once the note exists.
  const [profile, links] = await Promise.all([
    fetchJson(
      `${BLUESKY}/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`,
    ),
    fetchJson(`${CONSTELLATION}/links/all?target=${encodeURIComponent(uri)}`)
      .then((answer) => (bodyOf(answer) as { links?: Links }).links)
      .catch(() => undefined),
  ])
  const author = bodyOf(profile) as BlueskyAuthor
  return { uri, value, author, ...(links ? { links } : {}) }
}

/** A note of margin.at, from what was read of it */
function fromMargin({
  uri,
  value,
  author,
  links,
}: MarginAnswer): NetworkPost | Unread {
  if (!author?.did || !value) throw new Error('it holds no note')
  if (signedInOnly(author)) return 'signed-in'

  const key = uri.split('/').pop() ?? ''
  const source = web(value.target?.source)
  const passage = notePassage(value)
  return {
    network: 'margin',
    // By the account's DID: a handle can change, and then names another page
    address: postAddress({ network: 'margin', account: author.did, key }),
    author: {
      name: author.displayName?.trim() || author.handle,
      handle: author.handle === 'handle.invalid' ? undefined : author.handle,
      address: `https://margin.at/profile/${author.did}`,
      avatar: web(author.avatar)?.replace(
        '/img/avatar/',
        '/img/avatar_thumbnail/',
      ),
      badge: blueskyBadge(author),
    },
    date: value.createdAt ?? '',
    text: value.body?.value ? [{ text: value.body.value }] : [],
    media: [],
    kind: noteKind(
      { motivation: value.motivation, text: value.body?.value },
      passage !== undefined,
    ),
    ...(source && {
      target: {
        address: source,
        ...(passage && {
          passage: passage.start,
          passageAddress: `${source.split('#')[0]}${textFragment(passage)}`,
        }),
      },
    }),
    ...(links && { counts: marginCounts(links) }),
  }
}

/**
 * What a network answers of the post an address names: kept as it is in a
 * copy, from which `postOf` shows the post as from the network itself
 */
export async function answerOf(
  reference: Reference,
  fetchJson: FetchJson,
): Promise<unknown> {
  if (reference.network === 'margin') {
    return answerOfMargin(reference, fetchJson)
  }
  return reference.network === 'bluesky'
    ? answerOfBluesky(reference, fetchJson)
    : answerOfX(reference, fetchJson)
}

/** The post a network's answer shows, or why it shows none */
function postOf(network: Network, answer: unknown): NetworkPost | Unread {
  if (typeof answer !== 'object' || answer === null) {
    throw new Error('it holds no post')
  }
  if (network === 'margin') return fromMargin(answer as MarginAnswer)
  return network === 'bluesky'
    ? fromBluesky(answer as BlueskyPost)
    : fromX(answer as XPost)
}

/** What a link to a post shows of it: who posted it, when, and its words */
export interface PostSummary {
  network: Network
  name: string
  handle?: string
  avatar?: string
  /** When it was posted, as its network writes it */
  date: string
  /** Its text without its links, which the summary does not lead to */
  text: string
  /** The `at://` address of a post of Bluesky, whose counts a page reads */
  uri?: string
}

/**
 * A post as its network has it now, or why it shows none (`gone`,
 * `signed-in`). Rejects when the network cannot be read.
 */
export async function postSummary(
  reference: Reference,
  fetchJson: FetchJson,
): Promise<PostSummary | Exclude<Unread, 'unchecked'>> {
  const answer = await answerOf(reference, fetchJson)
  if (answer === 'gone') return 'gone'
  const post = postOf(reference.network, answer)
  if (post === 'unchecked') throw new Error('it holds no post')
  if (typeof post === 'string') return post
  const { name, handle, avatar } = post.author
  return {
    network: post.network,
    name,
    handle,
    avatar,
    date: post.date,
    text: post.text
      .map(({ text }) => text)
      .join('')
      .trim(),
    ...(post.network === 'bluesky' ? { uri: (answer as BlueskyPost).uri } : {}),
  }
}

/*
 * A copy: what the network answered of a post, kept beside the post that
 * links it, for when it no longer answers. It is made by `pnpm run network-posts:copy`, of
 * the posts whose directive says `:copy:`, never by a build.
 */

/** A post as its network answered it, on the day it was copied */
interface Copy {
  /** The post's address, as the directive names it */
  address: string
  copiedAt: string
  answer: unknown
}

/** Reads a copy, by its path from the post's directory, if there is one */
export type LoadCopy = (path: string) => string | undefined

/** Writes a copy, by its path from the post's directory */
export type SaveCopy = (path: string, text: string) => void

/** Where a post of a network is read from, and its copy */
export interface Sources {
  /** Asks the network: without it, no post is read */
  fetchJson?: FetchJson
  /** Reads the copy of a post */
  loadCopy?: LoadCopy
  /**
   * Writes the copy a post wants and does not have, from what its network
   * has just answered: the dev server's, never a build's
   */
  saveCopy?: SaveCopy
  /**
   * Whether a post that wants a copy and has none fails: a build to deploy,
   * which would publish the post without what keeps it
   */
  requireCopies?: boolean
}

/**
 * Where the copy of a post is, from the directory of the post that links it
 * (its folder, or the posts' directory for a post that is a file): by the
 * address the directive names it with, which is what is left once the
 * network no longer knows the post. A DID's colons are dashes, which every
 * filesystem takes.
 */
export function copyPath({ network, account, key }: Reference): string {
  if (network === 'x') return `copies/x/${key}.json`
  const place = network === 'bluesky' ? 'bsky' : 'margin'
  return `copies/${place}/${account.replaceAll(':', '-')}/${key}.json`
}

/**
 * A moment as it is written where it happens, with its offset: the day of a
 * copy is then the one of whoever made it, as a commit's is (`dayOf`)
 */
function withOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset()
  const local = new Date(date.getTime() + minutes * 60_000)
  const two = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0')
  const sign = minutes < 0 ? '-' : '+'
  return `${local.toISOString().slice(0, 19)}${sign}${two(minutes / 60)}:${two(minutes % 60)}`
}

/** The text of a copy of what a network answered of a post */
export function copyText(
  reference: Reference,
  answer: unknown,
  copiedAt: Date,
): string {
  const copy: Copy = {
    address: postAddress(reference),
    copiedAt: withOffset(copiedAt),
    answer,
  }
  return `${JSON.stringify(copy, null, 2)}\n`
}

function readCopy(text: string): Copy {
  const copy = JSON.parse(text) as Partial<Copy>
  if (typeof copy.copiedAt !== 'string' || !('answer' in copy)) {
    throw new Error('it is not a copy of a post')
  }
  return copy as Copy
}

/**
 * The posts a post's text wants a copy of: those whose directive says
 * `:copy:`, once each
 */
export function copiesWanted(markdown: string): Reference[] {
  const tree = mystParse(markdown, {
    directives: [bskyPostDirective, xPostDirective, marginNoteDirective],
  }) as GenericNode
  const wanted = new Map<string, Reference>()
  visit(tree, 'networkPost', (node: GenericNode) => {
    if (node.copy && node.awaited) {
      wanted.set(copyPath(node.awaited), node.awaited)
    }
  })
  return [...wanted.values()]
}

/*
 * A post as markup. Its elements are named to the renderer one by one: a
 * quotation MyST knows of would be read for an attribution in its last line,
 * which a post's text is not written for.
 */

function element(
  name: string,
  properties: Record<string, string | number | boolean | undefined>,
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
function counts(post: NetworkPost, copiedAt?: string): GenericNode[] {
  const shown = (Object.keys(COUNTED) as (keyof Counts)[]).filter(
    (kind) => (post.counts?.[kind] ?? 0) > 0,
  )
  if (shown.length === 0) return []
  return [
    element(
      'p',
      {
        class: 'network-post-counts',
        title: copiedAt
          ? `As ${NETWORKS[post.network]} counted on ${formatDay(copiedAt)}, when the post was copied`
          : `As ${NETWORKS[post.network]} counted when this page was built`,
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

/**
 * The pictures of a post, each a link: to itself whole, or to its video. A
 * video played in the page (`player`) is a player instead.
 */
function pictures(post: NetworkPost, from?: Player): GenericNode[] {
  if (post.media.length === 0) return []
  return [
    element(
      'div',
      { class: 'network-post-media' },
      post.media.map((media) => {
        if (post.gone) return missing(media)
        if (from && media.blob) return player(media, media.blob, from)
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

/** Where a video of Bluesky is played from: its author's server */
interface Player {
  server: string
  did: string
}

/** A language's name, in English, as a track of captions is labelled */
const LANGUAGES = new Intl.DisplayNames('en', { type: 'language' })

/**
 * A video of Bluesky played in the page: its file, read from its author's
 * server as the protocol serves a blob, with its still as poster and its
 * captions as tracks. Nothing is asked for until it is played (`preload`)
 * but its still, which is on Bluesky's servers.
 */
function player(
  { image: poster, alt, width, height }: Media,
  { cid, captions }: VideoBlob,
  { server, did }: Player,
): GenericNode {
  const blob = (cid: string) => {
    const address = new URL('/xrpc/com.atproto.sync.getBlob', server)
    address.search = new URLSearchParams({ did, cid }).toString()
    return address.href
  }
  return element(
    'video',
    {
      class: 'network-post-player',
      src: blob(cid),
      poster,
      width,
      height,
      controls: true,
      playsinline: true,
      preload: 'none',
      // A track of another origin is only read with CORS, which the server
      // of a repository answers to any origin
      crossorigin: captions.length > 0 ? 'anonymous' : undefined,
      'aria-label': alt.trim() || undefined,
    },
    captions.map(({ lang, cid }) =>
      element('track', {
        kind: 'captions',
        srclang: lang,
        label: LANGUAGES.of(lang) ?? lang,
        src: blob(cid),
      }),
    ),
  )
}

/**
 * The place of a picture of a post that is gone: of its shape, it says what
 * the picture was, and its description when it had one
 */
function missing({ video, alt, width, height }: Media): GenericNode {
  const what = video ? 'Video' : 'Image'
  return element(
    'div',
    {
      class: 'network-post-missing',
      style: width && height ? `aspect-ratio: ${width} / ${height}` : undefined,
    },
    [
      element('span', {}, [text(`${what} no longer available`)]),
      ...(alt.trim()
        ? [
            text(' '),
            element('span', { class: 'network-post-missing-alt' }, [
              text(`“${alt.trim()}”`),
            ]),
          ]
        : []),
    ],
  )
}

/** The page a post links to: its title, which leads there, and what it says */
function card(
  { address, title, description, image: src }: Card,
  gone = false,
): GenericNode {
  const line = (name: string, children: GenericNode[]) =>
    element('p', { class: `network-post-card-${name}` }, children)
  return element('div', { class: 'network-post-card' }, [
    ...(src && !gone ? [image(src, '')] : []),
    line('title', [link(address, [text(title)])]),
    ...(description ? [line('description', [text(description)])] : []),
    line('host', [text(new URL(address).hostname.replace(/^www\./, ''))]),
  ])
}

/**
 * The page a note of margin.at is about, by its address without its scheme,
 * then the words of it the note picks out, which lead to them there
 */
function target({ address, passage, passageAddress }: Target): GenericNode {
  const { host, pathname, search } = new URL(address)
  const page = `${host.replace(/^www\./, '')}${pathname === '/' ? '' : pathname}${search}`
  return element('div', { class: 'network-post-target' }, [
    element('p', { class: 'network-post-target-page' }, [
      link(address, [text(page)]),
    ]),
    ...(passage && passageAddress
      ? [
          element(
            'blockquote',
            { class: 'network-post-passage', cite: address },
            [element('p', {}, [link(passageAddress, [text(passage)])])],
          ),
        ]
      : []),
  ])
}

/** What a note of margin.at is, as the mentions say it (`NOTE_KINDS`) */
function kind(of: NoteKind): GenericNode {
  return element(
    'p',
    { class: 'record-kind network-post-kind', 'data-kind': of },
    [text(NOTE_KINDS[of])],
  )
}

/**
 * Under a note of margin.at, on one line as under a mention: what margin.at
 * counted of it, then what a reader does to it there, which the mentions
 * say alike (`noteAction`). A note that is gone has nothing to be done.
 */
function noteFoot(post: NetworkPost, copiedAt?: string): GenericNode[] {
  if (post.gone) return counts(post, copiedAt)
  const action = noteAction(post.kind)
  return [
    element('div', { class: 'network-post-foot' }, [
      ...counts(post, copiedAt),
      element(
        'a',
        {
          class: 'network-post-action',
          'data-action': action.toLowerCase(),
          href: post.address,
        },
        [text(action)],
      ),
    ]),
  ]
}

/** What a post shown from its copy says of itself, under it */
const FROM_COPY: Record<'gone' | 'unchecked', string> = {
  gone: 'No longer on {network}: shown as it was copied on {day}.',
  unchecked: '{network} did not answer: shown as it was copied on {day}.',
}

/**
 * A post as a quotation of it, under who posted it. One shown from its copy
 * (`copied`) says so under it, and why; when its network no longer has it,
 * it is shown without its pictures (`withoutPictures`).
 */
function figure(
  read: NetworkPost,
  copied?: { on: string; why: 'gone' | 'unchecked' },
  from?: Player,
): Pick<GenericNode, 'data' | 'children'> {
  const post = copied?.why === 'gone' ? withoutPictures(read) : read
  const quoted = post.quoted ? figure(post.quoted) : undefined
  const said = [
    ...(post.target ? [target(post.target)] : []),
    ...(post.kind ? [kind(post.kind)] : []),
    ...paragraphs(post.text),
    ...pictures(post, from),
    ...(post.card ? [card(post.card, post.gone)] : []),
    ...(quoted ? [{ type: 'networkPost', ...quoted }] : []),
  ]
  return {
    data: {
      hName: 'figure',
      hProperties: {
        class: 'network-post',
        'data-network': post.network,
        'data-kind': post.kind,
      },
    },
    children: [
      element('figcaption', {}, byline(post)),
      ...(said.length > 0
        ? [element('blockquote', { cite: post.address }, said)]
        : []),
      ...(post.network === 'margin'
        ? noteFoot(post, copied?.on)
        : counts(post, copied?.on)),
      ...(copied
        ? [
            element('p', { class: 'network-post-copied' }, [
              text(
                FROM_COPY[copied.why]
                  .replace('{network}', NETWORKS[post.network])
                  .replace('{day}', formatDay(copied.on)),
              ),
            ]),
          ]
        : []),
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
        link(address, [
          text(`A ${POSTS[network]}${by} on ${NETWORKS[network]}`),
        ]),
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
const DIRECTIVES = {
  bluesky: 'bsky-post',
  x: 'x-post',
  margin: 'margin-note',
} as const

/** How a post of each network is named, as its directive's error says it */
const NAMED = {
  bluesky:
    'the address of its page (https://bsky.app/profile/…/post/…) or of its record (at://…/app.bsky.feed.post/…)',
  x: 'the address of its page (https://x.com/…/status/…)',
  margin:
    'the address of its page (https://margin.at/…/note/…) or of its record (at://…/at.margin.note/…)',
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
    doc: `A ${POSTS[network]} of ${NETWORKS[network]}, shown with its author and the link to it`,
    arg: { type: String, required: true, doc: addresses },
    options: {
      copy: {
        type: Boolean,
        doc: 'Keep a copy of the post beside the posts, shown once its network no longer has it (`pnpm run network-posts:copy` makes it)',
      },
      ...(network === 'bluesky' && {
        play: {
          type: Boolean,
          doc: "Play the post's video in the page, from its author's server, instead of its still that leads to the post",
        },
      }),
    },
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
          ? `a ${POSTS[reference.network]} of ${NETWORKS[reference.network]}, which {${DIRECTIVES[reference.network]}} shows`
          : 'not one'
        fileError(
          vfile,
          `A ${POSTS[network]} of ${NETWORKS[network]} is named by ${NAMED[network]}: "${address}" is ${other}`,
          { node: data.node, ruleId: name },
        )
        // What was written is still shown, as a quotation from nowhere
        return written.length > 0
          ? [{ type: 'blockquote', children: written }]
          : []
      }
      // The post is read from its network once the post that links it is
      // parsed
      return [
        {
          type: 'networkPost',
          awaited: reference,
          copy: data.options?.copy === true || undefined,
          play: data.options?.play === true || undefined,
          children: written,
        },
      ]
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

/**
 * `{margin-note}`: a note as the `at.margin.note` lexicon defines one, with
 * the page it is about and the words of it it picks out
 */
export const marginNoteDirective = postDirective(
  'margin',
  'The address of the note: its page on margin.at, or the at:// address of its record',
)

/**
 * The server of a Bluesky account, which serves its blobs, as its DID's
 * document names it: an address of the web, read once a build (`fetchJson`)
 */
async function serverOf(did: string, fetchJson: FetchJson): Promise<string> {
  const server = await findServer(
    async (address) => bodyOf(await fetchJson(address)) as never,
    did,
  )
  if (!server || !web(server)) throw new Error(`the DID names none`)
  return server
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Gives each post of a network what the network has of it, at every build:
 * the author as they are named now, with their check, the text with its
 * links, the pictures, the page it links to, the post it quotes and what
 * the network counts of it.
 *
 * - The network has the post: it is shown as the network has it, whatever
 *   the post wrote of it.
 * - The network no longer has it, or could not be read, and the directive
 *   keeps a copy (`:copy:`): it is shown from the copy, which says so, and
 *   without its pictures when it is gone. The post gets a warning.
 * - The network no longer has it, its author shows their posts to signed-in
 *   accounts only, the network could not be read, or none is read here
 *   (`fetchJson` is not given): what is shown is the link to the post, which
 *   says so, and the text the post wrote of it. The post gets a warning.
 *
 * A directive that keeps a copy and has none gets a warning, unless the
 * copy can be written here (`saveCopy`, in dev), from what the network has
 * just answered: the post then gets a warning that it is to be committed.
 * A build to deploy (`requireCopies`) fails on it instead.
 *
 * None of these fails: a build does not depend on another site.
 */
export async function resolveNetworkPosts(
  tree: GenericNode,
  messages: Messages,
  { fetchJson, loadCopy, saveCopy, requireCopies }: Sources = {},
) {
  const awaited: GenericNode[] = []
  visit(tree, 'networkPost', (node: GenericNode) => {
    if (node.awaited) awaited.push(node)
  })

  // Copies and warnings follow document order, regardless of response order.
  const answers = await Promise.allSettled(
    awaited.map(async (node) => {
      if (!fetchJson) throw new Error('no post is read here')
      return answerOf(node.awaited, fetchJson)
    }),
  )
  for (const [index, node] of awaited.entries()) {
    const reference: Reference = node.awaited
    const warn = (message: string) => {
      messages.warnings ??= []
      messages.warnings.push({
        property: DIRECTIVES[reference.network],
        message,
      })
    }
    const written: GenericNode[] = node.children ?? []
    const wantsCopy = node.copy === true
    const wantsPlayer = node.play === true
    delete node.awaited
    delete node.copy
    delete node.play
    const address = postAddress(reference)
    const network = NETWORKS[reference.network]

    let read: NetworkPost | Unread
    // What the network answered, which a copy keeps
    let answer: unknown
    try {
      const result = answers[index]
      if (result.status === 'rejected') throw result.reason
      answer = result.value
      read = answer === 'gone' ? 'gone' : postOf(reference.network, answer)
    } catch (error) {
      warn(
        `The post at "${address}" could not be read from ${network}: ${reason(error)}`,
      )
      read = 'unchecked'
    }

    // The copy, when the directive keeps one
    let copy: Copy | undefined
    const path = copyPath(reference)
    const kept = wantsCopy ? loadCopy?.(path) : undefined
    if (wantsCopy && kept === undefined) {
      if (saveCopy && typeof read !== 'string') {
        saveCopy(path, copyText(reference, answer, new Date()))
        warn(
          `The post at "${address}" is copied (${path}): commit the copy with the post`,
        )
      } else {
        const missing = `The post at "${address}" is to be copied and has no copy (${path}): \`pnpm run network-posts:copy\` makes it while ${network} has the post`
        // A deploy would publish the post without what keeps it
        if (requireCopies) {
          throw new Error(`${missing}; commit and push it to deploy`)
        }
        warn(missing)
      }
    }
    if (kept !== undefined) {
      try {
        copy = readCopy(kept)
      } catch (error) {
        warn(
          `The copy of the post at "${address}" (${path}) cannot be read: ${reason(error)}`,
        )
      }
    }

    // A post its network no longer has, or did not answer for, is shown
    // from its copy; one its author keeps from here is not
    let copied: NetworkPost | undefined
    if (copy && (read === 'gone' || read === 'unchecked')) {
      try {
        const post = postOf(reference.network, copy.answer)
        if (typeof post !== 'string') copied = post
      } catch (error) {
        warn(
          `The copy of the post at "${address}" (${path}) cannot be read: ${reason(error)}`,
        )
      }
    }

    if (read === 'gone') {
      warn(
        copied && copy
          ? `${network} no longer has the post at "${address}": it is shown from its copy of ${formatDay(copy.copiedAt)}`
          : `${network} no longer has the post at "${address}"`,
      )
    } else if (read === 'signed-in') {
      warn(
        `The author of the post at "${address}" shows their posts to signed-in accounts only: it is not shown`,
      )
    }

    // A video played in the page, of a post read from its network: one
    // shown from its copy is its still
    let from: Player | undefined
    if (wantsPlayer && typeof read !== 'string') {
      if (!read.media.some(({ blob }) => blob)) {
        warn(`The post at "${address}" has no video to play`)
      } else if (fetchJson) {
        const { did } = (answer as BlueskyPost).author
        try {
          from = { server: await serverOf(did, fetchJson), did }
        } catch (error) {
          warn(
            `The video of the post at "${address}" is shown as its still: the server of its author could not be found (${reason(error)})`,
          )
        }
      }
    }

    if (copied && copy && (read === 'gone' || read === 'unchecked')) {
      Object.assign(node, figure(copied, { on: copy.copiedAt, why: read }))
    } else {
      Object.assign(
        node,
        typeof read === 'string'
          ? unread(reference, read, written)
          : figure(read, undefined, from),
      )
    }
  }
}
