/**
 * Rich links: a link of a post's text shows what it leads to, read at build
 * from Bluesky's card service (`cardyb`), which reads the page as Bluesky's
 * composer does: its Open Graph tags, its AT Tags (`at:canonical`) and the
 * standard.site records it declares, with the records themselves. A post
 * of Bluesky or of X is read from its network, as `{bsky-post}` and
 * `{x-post}` read it (`networkPosts.ts`). The link keeps its address and
 * its text; a record adds its publication's icon before the text, a
 * Bluesky profile its avatar, and each gives a card that the page shows on
 * hover and focus (`components/RichLinks.astro`). What changes after the
 * build, a profile's banner, description and counts, a Bluesky post's
 * counts and a document's recommendations, the page reads when the card
 * first opens (`richLinkDetails.ts`).
 */

import type { Element, ElementContent, Root } from 'hast'
import { h } from 'hastscript'
import type { GenericNode } from 'myst-common'
import rehypeParse from 'rehype-parse'
import rehypeStringify from 'rehype-stringify'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

import { formatDay } from './days.ts'
import {
  NETWORKS,
  bodyOf,
  postReference,
  postSummary,
  web,
  type FetchJson,
  type PostSummary,
  type Reference,
} from './networkPosts.ts'
import { once } from './once.ts'
import type { Messages } from './processor.ts'
import type { FetchPage } from './quotes.ts'
import {
  BLUESKY_PROFILE,
  profileAddress,
  signedInOnly,
  type Subject,
} from './richLinkDetails.ts'
import { SITE_URL } from './site.ts'
import { DOCUMENT, PUBLICATION, parseRecordUri } from './standardSite.ts'

/** Reads a publication declaration. A missing declaration reads as empty. */
export type FetchText = (address: string) => Promise<string>

/** Reads an address as text, once a build (`once`) */
export const fetchText: FetchText = once(requestText)

async function requestText(address: string): Promise<string> {
  const response = await fetch(address, {
    headers: { accept: 'text/plain' },
    signal: AbortSignal.timeout(15_000),
  })
  // A missing declaration is a result for this build. Retry transient failures.
  if (response.status === 404 && !import.meta.env?.DEV) return ''
  if (!response.ok) throw new Error(`it answered ${response.status}`)
  return response.text()
}

export interface Sources {
  /** Asks the card service for a page, and the AT Protocol for a record or a profile */
  fetchJson?: FetchJson
  /** Reads the page of an account of X */
  fetchPage?: FetchPage
  /** Reads the address of a domain's publication (`.well-known`) */
  fetchText?: FetchText
}

/** What a rich link shows of what it leads to */
export interface Card {
  /**
   * Where it was read from: a standard.site record, the profile of a
   * Bluesky account or of an account of X, a post of either, or Open Graph
   * tags
   */
  source:
    | 'standard-site'
    | 'bluesky-profile'
    | 'x-profile'
    | 'bluesky-post'
    | 'x-post'
    | 'margin-note'
    | 'open-graph'
  /** The document's title, the account's name, the name of who posted */
  title: string
  /** What the page says of itself, the account's description, the post's text */
  description?: string
  /** The document's cover or `og:image` */
  image?: string
  /** The publication's name, or else the link's host */
  site: string
  /**
   * The publication's icon, the account's avatar, or an image of their
   * initials when they have none (`initialsImage`)
   */
  icon?: string
  /** When the document was published, or the post posted */
  date?: string
  /** The handle of the account, or of who posted */
  handle?: string
  /** The banner of an account of X: a Bluesky account's is read by the page */
  banner?: string
  /** What the page reads of as the card opens (`richLinkDetails.ts`) */
  reads?: Subject
}

/**
 * An address as two addresses of one page are compared: its host, its path
 * and its query, without its scheme, its fragment and a trailing slash. A
 * link to a passage (`#:~:text=`) leads to the page.
 */
export function pageKey(address: string): string | undefined {
  if (!URL.canParse(address)) return undefined
  const url = new URL(address)
  if (!/^https?:$/.test(url.protocol)) return undefined
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.host.toLowerCase()}${path}${url.search}`
}

/** Whether an address is the root of its site */
function isRoot(address: string): boolean {
  return new URL(address).pathname.replace(/\/+$/, '') === ''
}

/** The body of a JSON answer, or the reason there is none */
async function json(fetchJson: FetchJson, address: string): Promise<unknown> {
  return bodyOf(await fetchJson(address))
}

type Value = Record<string, unknown>

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * An image of a record, as the network's image service serves it: a blob
 * is held by the account's server, and the service serves any of them.
 */
function blobImage(
  did: string,
  blob: unknown,
  size: 'avatar_thumbnail' | 'feed_thumbnail',
): string | undefined {
  const { ref } = (blob ?? {}) as { ref?: { $link?: unknown } }
  const cid = ref?.$link
  if (typeof cid !== 'string' || !/^[a-z2-7]+$/.test(cid)) return undefined
  return `https://cdn.bsky.app/img/${size}/plain/${did}/${cid}@jpeg`
}

/** The initials of a name: of its first two words */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      // A word's first letter or digit, whole: one code point
      .map((word) => word.replace(/^[^\p{L}\p{N}]+/u, '').codePointAt(0))
      .filter((point) => point !== undefined)
      .map((point) => String.fromCodePoint(point))
      .slice(0, 2)
      .join('')
      .toUpperCase()
  )
}

/*
 * Bluesky's card service: what its composer reads of a page to make a link
 * card. It answers without an account and is not documented; its answer is
 * read for what it says, and anything else in it is left.
 */

const CARDS = 'https://cardyb.bsky.app/v1/extract'

/** A record the page declares, with its address */
interface Declared {
  uri: string
  did: string
  collection: string
  value: Value
}

/** What the card service says of a page */
interface Extract {
  title?: string
  description?: string
  /** `og:image`, served by the card service */
  image?: string
  /** The page's record and account, by its AT Tags */
  canonical?: string
  /** The standard.site records it declares, as their accounts hold them */
  records: Declared[]
}

/** What the card service answers of a page, or the reason it does not */
async function extract(page: string, fetchJson: FetchJson): Promise<Extract> {
  const answer = (await json(
    fetchJson,
    `${CARDS}?url=${encodeURIComponent(page)}`,
  )) as Value
  const error = text(answer.error)
  if (error) throw new Error(error)

  const tags = Array.isArray(answer.at_tags) ? (answer.at_tags as Value[]) : []
  const canonical = tags.find((tag) => tag?.name === 'at:canonical')?.uri
  // The records come in the order of their references
  const refs = Array.isArray(answer.associated_refs)
    ? (answer.associated_refs as Value[])
    : []
  const values = Array.isArray(answer.associated_records)
    ? (answer.associated_records as unknown[])
    : []
  const records = refs.flatMap((ref, index): Declared[] => {
    const value = values[index] as Value | undefined
    const uri = text(ref?.uri)
    if (!uri || typeof value !== 'object' || value === null) return []
    try {
      const { did, collection } = parseRecordUri(uri)
      return value.$type === collection ? [{ uri, did, collection, value }] : []
    } catch {
      return []
    }
  })
  return {
    title: text(answer.title),
    description: text(answer.description),
    image: servedImage(answer.image),
    canonical: typeof canonical === 'string' ? canonical : undefined,
    records,
  }
}

/** The address of an image the card service serves, as its site serves it */
function servedImage(image: unknown): string | undefined {
  const address = web(image)
  if (!address) return undefined
  const url = new URL(address)
  if (url.host !== 'cardyb.bsky.app') return address
  return web(url.searchParams.get('url'))
}

/*
 * A publication or an account without an icon is shown by an image of its
 * initials, made at build: an image is set as the others are, in the same
 * box and on the same line, whatever the reader's typeface. A publication
 * draws them in the colours its theme declares (`basicTheme`); without
 * them, white on a grey that both of the site's grounds take.
 */

/** Colours as the image draws them */
interface Colours {
  ground: string
  ink: string
}

const NEUTRAL: Colours = { ground: '#6b7280', ink: '#ffffff' }

/** A colour of a standard.site theme (`theme.color#rgb`), or nothing */
function hex(value: unknown): string | undefined {
  const { r, g, b } = (value ?? {}) as Record<string, unknown>
  const channels = [r, g, b]
  const valid = channels.every(
    (channel) =>
      typeof channel === 'number' &&
      Number.isInteger(channel) &&
      channel >= 0 &&
      channel <= 255,
  )
  return valid
    ? `#${(channels as number[]).map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
    : undefined
}

/**
 * The colours of a publication's initials: its accent and the foreground it
 * declares on it, which a theme has both of
 */
export function themeColours(theme: unknown): Colours | undefined {
  const { accent, accentForeground } = (theme ?? {}) as Record<string, unknown>
  const [ground, ink] = [hex(accent), hex(accentForeground)]
  return ground && ink ? { ground, ink } : undefined
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;')
}

/**
 * An image of initials, as a `data:` address: a square the styles round,
 * the letters centred on their capitals, in the system's typeface (an
 * image fetches no font)
 */
export function initialsImage(
  initials: string,
  colours: Colours = NEUTRAL,
): string {
  const size = initials.length > 1 ? 26 : 32
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    `<rect width="64" height="64" fill="${colours.ground}"/>`,
    `<text x="32" y="${32 + size * 0.36}" fill="${colours.ink}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="${size}" font-weight="600" text-anchor="middle">${escapeXml(initials)}</text>`,
    '</svg>',
  ].join('')
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** A publication, as a card says where something is from */
function publicationOf({ did, value }: Declared) {
  const name = text(value.name)
  const url = text(value.url)
  if (!name || !url) throw new Error('the publication has no name or url')
  return {
    name,
    url,
    description: text(value.description),
    icon:
      blobImage(did, value.icon, 'avatar_thumbnail') ??
      initialsImage(initialsOf(name), themeColours(value.basicTheme)),
  }
}

/**
 * The card of a document whose address is the link's, or nothing. A
 * document that describes itself by nothing has its page's description.
 */
function documentCard(
  key: string,
  { records, description }: Extract,
): Card | undefined {
  for (const record of records) {
    if (record.collection !== DOCUMENT) continue
    const { value } = record
    const site = text(value.site)
    const title = text(value.title)
    if (!site || !title) continue
    // A document of a publication is under the publication's address
    const declared = records.find(
      (other) => other.collection === PUBLICATION && other.uri === site,
    )
    const publication = declared ? publicationOf(declared) : undefined
    const base = publication?.url ?? web(site)
    if (!base) continue
    const path = text(value.path) ?? ''
    const address = `${base.replace(/\/+$/, '')}${path.startsWith('/') || !path ? '' : '/'}${path}`
    if (pageKey(address) !== key) continue

    const host = new URL(base).host
    return {
      source: 'standard-site',
      title,
      description: text(value.description) ?? description,
      image: blobImage(record.did, value.coverImage, 'feed_thumbnail'),
      site: publication?.name ?? host,
      icon: publication?.icon ?? initialsImage(initialsOf(host)),
      date: text(value.publishedAt),
      reads: { document: record.uri },
    }
  }
  return undefined
}

/**
 * The card of the publication at the root of a site, or nothing. As a
 * document, one that describes itself by nothing has its page's description.
 */
function publicationCard(
  key: string,
  { records, description }: Pick<Extract, 'records' | 'description'>,
): Card | undefined {
  for (const record of records) {
    if (record.collection !== PUBLICATION) continue
    const publication = publicationOf(record)
    if (pageKey(publication.url) !== key) continue
    return {
      source: 'standard-site',
      title: publication.name,
      description: publication.description ?? description,
      site: new URL(publication.url).host,
      icon: publication.icon,
    }
  }
  return undefined
}

/*
 * A domain may declare its publication at `/.well-known/` alone, which the
 * card service does not read: the record is then read from Slingshot, a
 * cache of the network's records that answers for any account.
 */

const RECORDS =
  'https://slingshot.microcosm.blue/xrpc/com.atproto.repo.getRecord'

/** The publication a domain declares at its root, or nothing */
async function declaredPublication(
  address: string,
  fetchJson: FetchJson,
  fetchText: FetchText,
): Promise<Declared | undefined> {
  const uri = await fetchText(
    new URL('/.well-known/site.standard.publication', address).href,
  ).then(
    (answer) => answer.trim(),
    // Most domains declare no publication
    () => undefined,
  )
  if (!uri?.startsWith('at://')) return undefined
  const { did, collection, rkey } = parseRecordUri(uri)
  if (collection !== PUBLICATION) {
    throw new Error(`${uri} is not a ${PUBLICATION} record`)
  }
  const query = new URLSearchParams({ repo: did, collection, rkey })
  const { value } = (await json(fetchJson, `${RECORDS}?${query}`)) as {
    value?: unknown
  }
  if (typeof value !== 'object' || value === null) {
    throw new Error(`${uri} has no value`)
  }
  return { uri, did, collection, value: value as Value }
}

/** The card of a page's Open Graph tags, or nothing without a title */
function openGraphCard(page: Extract, address: string): Card | undefined {
  if (!page.title) return undefined
  return {
    source: 'open-graph',
    title: page.title,
    description: page.description,
    image: page.image,
    site: new URL(address).host,
  }
}

/*
 * A Bluesky account: a page that says it is a profile (`at:canonical`, as
 * bsky.app declares it). Its name and avatar are read from the public API
 * of Bluesky's AppView at build, for the avatar the link shows; what else
 * the card says, the page reads when it opens.
 */

/** The DID of the profile a page is, by its AT Tags, or nothing */
function profileDid(canonical: string | undefined): string | undefined {
  if (!canonical) return undefined
  try {
    const { did, collection, rkey } = parseRecordUri(canonical)
    return collection === BLUESKY_PROFILE && rkey === 'self' ? did : undefined
  } catch {
    return undefined
  }
}

/** An image of the network's image service, at another of its sizes */
function resized(image: unknown, from: string, to: string) {
  if (typeof image !== 'string') return undefined
  const prefix = `https://cdn.bsky.app/img/${from}/`
  return image.startsWith(prefix)
    ? `https://cdn.bsky.app/img/${to}/${image.slice(prefix.length)}`
    : undefined
}

/**
 * The card of a Bluesky account, or nothing when it asks to be shown to
 * signed-in accounts only (`!no-unauthenticated`): the link then has the
 * card of its page.
 */
async function profileCard(
  did: string,
  fetchJson: FetchJson,
): Promise<Card | undefined> {
  const profile = (await json(fetchJson, profileAddress(did))) as Value
  if (signedInOnly(profile)) return undefined
  const handle = text(profile.handle)
  if (!handle) throw new Error(`the profile of ${did} has no handle`)
  const title = text(profile.displayName) ?? handle
  return {
    source: 'bluesky-profile',
    title,
    site: 'Bluesky',
    icon:
      resized(profile.avatar, 'avatar', 'avatar_thumbnail') ??
      initialsImage(initialsOf(title)),
    handle,
    reads: { did },
  }
}

/*
 * An account of X: its page says who it is in its `<meta>` tags, as X
 * serves it to who is not signed in: a profile (`og:type`), titled
 * "Name (@handle) on X", with the account's description, its avatar
 * (`og:image`) and its banner (`twitter:image`), which the card service
 * does not read. Its counts are not shown: they would be those of the
 * build.
 */

/** Whether an address is the page of an account of X: one name, no more */
function isXAccount(address: string): boolean {
  const { host, pathname } = new URL(address)
  return (
    /^(?:www\.)?(?:x|twitter)\.com$/.test(host) &&
    /^\/\w{1,15}\/?$/.test(pathname)
  )
}

/** The `<meta>` tags of a page, by their `property` or their `name` */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>()
  visit(unified().use(rehypeParse).parse(html), 'element', (element) => {
    const { property, name, content } = element.properties
    const key = property ?? name
    if (
      element.tagName === 'meta' &&
      typeof key === 'string' &&
      typeof content === 'string'
    ) {
      tags.set(key, content)
    }
  })
  return tags
}

/** An image of X's own server, or nothing */
function xImage(image: string | undefined): string | undefined {
  return image?.startsWith('https://pbs.twimg.com/') ? image : undefined
}

/**
 * The card of an account of X, from the `<meta>` tags of its page; nothing
 * when the page is not a profile's, as X says one
 */
function xProfileCard(html: string): Card | undefined {
  const tags = metaTags(html)
  if (tags.get('og:type') !== 'profile') return undefined
  const [, name, handle] =
    /^(.+) \(@(\w{1,15})\) on X$/.exec(tags.get('og:title') ?? '') ?? []
  if (!name) return undefined
  const banner = xImage(tags.get('twitter:image'))
  return {
    source: 'x-profile',
    title: name,
    description: text(tags.get('og:description')),
    site: 'X',
    icon: xImage(tags.get('og:image')) ?? initialsImage(initialsOf(name)),
    handle,
    banner: banner && `${banner}/600x200`,
  }
}

/*
 * A post of Bluesky or of X: who posted it, when, and its text, which the
 * card clamps to a few lines. What it shows with its text (its pictures,
 * the page it links to, the post it quotes) is left to the post.
 */

/** The card of a post, by its network */
const POST_CARDS = {
  bluesky: 'bluesky-post',
  x: 'x-post',
  margin: 'margin-note',
} as const satisfies Record<PostSummary['network'], Card['source']>

function postCard(post: PostSummary): Card {
  return {
    source: POST_CARDS[post.network],
    title: post.name,
    // Its paragraphs as lines: a blank line would take one of the few the
    // card shows
    description: post.text.replace(/\n\s*\n/g, '\n') || undefined,
    site: NETWORKS[post.network],
    icon: post.avatar ?? initialsImage(initialsOf(post.name)),
    date: post.date || undefined,
    handle: post.handle,
    ...(post.uri ? { reads: { post: post.uri } } : {}),
  }
}

/**
 * The card of the post an address names: nothing, with a warning, when its
 * network no longer has it, keeps it from who is not signed in or cannot
 * be read
 */
async function linkedPostCard(
  reference: Reference,
  address: string,
  fetchJson: FetchJson,
  warn: (message: string) => void,
): Promise<Card | undefined> {
  const network = NETWORKS[reference.network]
  try {
    const post = await postSummary(reference, fetchJson)
    if (typeof post !== 'string') return postCard(post)
    warn(
      post === 'gone'
        ? `${network} no longer has the post at "${address}"`
        : `The author of the post at "${address}" shows their posts to signed-in accounts only: its link has no card`,
    )
  } catch (error) {
    warn(
      `The post at "${address}" could not be read from ${network}: ${reason(error)}`,
    )
  }
  return undefined
}

/**
 * What a link leads to: a post of Bluesky or of X, from its network; the
 * profile of an account of X, from its page's tags; else what the card service
 * reads of the page: the profile of a Bluesky account, the standard.site
 * document at the link's address, the publication at a site's root (or the
 * one its domain declares), else the page's Open Graph tags. Nothing when the page has none of them. What
 * could not be read is said by `warn`; the link then gets what could be
 * read, or nothing.
 */
async function cardOf(
  address: string,
  { fetchJson, fetchPage, fetchText }: Sources,
  warn: (message: string) => void,
): Promise<Card | undefined> {
  const key = pageKey(address)
  if (!key || !fetchJson) return undefined
  // A page is asked for without its fragment, as a browser asks for it
  const page = address.split('#')[0] ?? address

  const post = postReference(page)
  if (post) return linkedPostCard(post, page, fetchJson, warn)

  if (isXAccount(page) && fetchPage) {
    try {
      const card = xProfileCard(await fetchPage(page))
      if (card) return card
    } catch (error) {
      warn(`The page at "${address}" could not be read: ${reason(error)}`)
    }
  }

  let read: Extract
  try {
    read = await extract(page, fetchJson)
  } catch (error) {
    warn(
      `The card of "${address}" could not be read from Bluesky's card service: ${reason(error)}`,
    )
    return undefined
  }

  const did = profileDid(read.canonical)
  if (did) {
    try {
      const card = await profileCard(did, fetchJson)
      if (card) return card
    } catch (error) {
      warn(
        `The Bluesky profile of "${address}" could not be read: ${reason(error)}`,
      )
    }
  }

  try {
    const card =
      documentCard(key, read) ??
      (isRoot(address) ? publicationCard(key, read) : undefined)
    if (card) return card
    if (isRoot(address) && fetchText && !read.records.length) {
      const declared = await declaredPublication(page, fetchJson, fetchText)
      const card =
        declared && publicationCard(key, { ...read, records: [declared] })
      if (card) return card
    }
  } catch (error) {
    warn(
      `The standard.site record of "${address}" could not be read: ${reason(error)}`,
    )
  }

  return openGraphCard(read, address)
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/*
 * A rich link as markup. Its card waits in a `<template>`, which is not part
 * of the document: its words are not the post's, for the annotations, a text
 * fragment, a quote of the post or the feeds, which leave it out. The page's
 * script shows it. What another site says is set as text, never as markup.
 */

function serialize(node: ElementContent): string {
  return unified()
    .use(rehypeStringify)
    .stringify({ type: 'root', children: [node] } satisfies Root)
}

/**
 * An image of another site, or nothing: lazy, so that a browser asks for
 * the one of a card only once the card is shown, and without a referrer
 */
function image(className: string | undefined, src?: string): Element[] {
  if (!src) return []
  return [
    h('img', {
      className,
      src,
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      referrerPolicy: 'no-referrer',
    }),
  ]
}

/** A part of a card (`tag.class`) that says something, or nothing */
function part(selector: string, value?: string): Element[] {
  return value ? [h(selector, value)] : []
}

/**
 * Where a card is from, then when, after the icon of where it is from: the
 * styles set the dot between them, and the page adds a document's
 * recommendations after them
 */
function source(card: Card, icon: Element[] = []): Element {
  return h('div.rich-link-card-source', [
    ...icon,
    h('span.rich-link-card-where', [
      h('span', card.site),
      ...(card.date
        ? [h('time', { dateTime: card.date }, formatDay(card.date))]
        : []),
    ]),
  ])
}

/** The card of a page: its image, its title and what it says of itself */
function pageContent(card: Card): Element[] {
  return [
    ...image('rich-link-card-image', card.image),
    ...part('div.rich-link-card-title', card.title),
    ...part('div.rich-link-card-description', card.description),
    source(card, image('rich-link-card-icon', card.icon)),
  ]
}

/**
 * The card of an account, as the head of its profile: its banner, a tint
 * when it has none, its avatar over it, its name, its handle and its
 * description. A Bluesky account's banner, description and counts are set
 * by the page as the card opens.
 */
function profileContent(card: Card): Element[] {
  return [
    h('div.rich-link-card-banner', image(undefined, card.banner)),
    ...image('rich-link-card-avatar', card.icon),
    ...part('div.rich-link-card-title', card.title),
    ...part('div.rich-link-card-handle', card.handle && `@${card.handle}`),
    ...part('div.rich-link-card-description', card.description),
    source(card),
  ]
}

/**
 * The card of a post, as a post: who posted it, their avatar beside their
 * name and handle, then its text, clamped by the styles, then where and
 * when. A Bluesky post's counts are set by the page as the card opens.
 */
function postContent(card: Card): Element[] {
  return [
    h('div.rich-link-card-author', [
      ...image('rich-link-card-author-avatar', card.icon),
      ...part('span.rich-link-card-author-name', card.title),
      ...part(
        'span.rich-link-card-author-handle',
        card.handle && `@${card.handle}`,
      ),
    ]),
    ...part('div.rich-link-card-text', card.description),
    source(card),
  ]
}

const CONTENT: Record<Card['source'], (card: Card) => Element[]> = {
  'standard-site': pageContent,
  'open-graph': pageContent,
  'bluesky-profile': profileContent,
  'x-profile': profileContent,
  'bluesky-post': postContent,
  'x-post': postContent,
  'margin-note': postContent,
}

function template(card: Card): Element {
  const element = h('template.rich-link-card-template')
  element.content = { type: 'root', children: CONTENT[card.source](card) }
  return element
}

/**
 * A link's text with the icon before it, set with the first word of the
 * text so that a line does not end between them
 */
function withIcon(children: GenericNode[], card: Card): GenericNode[] {
  const [icon] = image('rich-link-icon', card.icon)
  if (!icon) return children
  const iconNode = { type: 'html', value: serialize(icon) }
  const [first, ...rest] = children
  const words =
    first?.type === 'text' ? /^(\S+)(.*)$/s.exec(String(first.value)) : null
  if (!words) return [iconNode, ...children]
  const [, word, after] = words
  return [
    {
      type: 'richLinkLead',
      data: { hName: 'span', hProperties: { class: 'rich-link-lead' } },
      children: [iconNode, { type: 'text', value: word }],
    },
    ...(after ? [{ type: 'text', value: after }] : []),
    ...rest,
  ]
}

/** A link of the post that a rich link may be made of */
interface Found {
  link: GenericNode
  parent: GenericNode
}

/** Nodes whose links are not the post's text: they say where they are from */
function apart(node: GenericNode): boolean {
  return (
    (node.type === 'container' && node.kind === 'quote') ||
    node.type === 'networkPost' ||
    node.type === 'snippet'
  )
}

const site = new URL(SITE_URL).host

function linksOf(node: GenericNode, found: Found[]) {
  for (const child of node.children ?? []) {
    if (apart(child)) continue
    if (child.type === 'link') {
      // An image that is a link has no text for a card to describe
      if (child.children?.every((node) => node.type === 'image')) continue
      const url = String(child.url ?? '')
      const key = pageKey(url)
      if (key && new URL(url).host !== site)
        found.push({ link: child, parent: node })
      continue
    }
    linksOf(child, found)
  }
}

/**
 * Makes rich links of a post's links, at every build: each external link
 * of its text whose page has a standard.site record, is a profile or has
 * Open Graph tags. A page is read once a build, whatever the number of
 * links to it.
 *
 * None of this fails: a page or a record that could not be read leaves the
 * link as it is, with a warning, and a build does not depend on another
 * site. Nothing is read when `fetchJson` is not given.
 */
export async function resolveRichLinks(
  tree: GenericNode,
  messages: Messages,
  sources: Sources,
) {
  if (!sources.fetchJson) return
  const found: Found[] = []
  linksOf(tree, found)

  const warn = (message: string) => {
    messages.warnings ??= []
    messages.warnings.push({ property: 'link', message })
  }
  const cards = new Map<string, Promise<Card | undefined>>()
  for (const { link } of found) {
    const url = String(link.url)
    if (!cards.has(url)) cards.set(url, cardOf(url, sources, warn))
  }

  for (const { link, parent } of found) {
    const card = await cards.get(String(link.url))
    if (!card) continue
    // The icons of the Atmosphere: a publication's, a Bluesky account's
    if (card.source === 'standard-site' || card.source === 'bluesky-profile') {
      link.children = withIcon(link.children ?? [], card)
    }
    const index = parent.children?.indexOf(link) ?? -1
    parent.children?.splice(index, 1, {
      type: 'richLink',
      data: {
        hName: 'span',
        hProperties: {
          class: 'rich-link',
          'data-source': card.source,
          // What the page reads of as the card opens
          ...Object.fromEntries(
            Object.entries(card.reads ?? {}).map(([name, subject]) => [
              `data-${name}`,
              subject,
            ]),
          ),
        },
      },
      children: [link, { type: 'html', value: serialize(template(card)) }],
    })
  }
}
