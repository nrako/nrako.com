/**
 * The site as a standard.site publication, and its listed posts as the
 * documents of it (https://standard.site): the addresses of the records, which
 * the site names. What the records say is `standardSiteRecords.ts`.
 */

import { isDeepStrictEqual } from 'node:util'

import type { Post } from './blogData.ts'
import { FRONTMATTER, readFrontmatter, withoutSiteKeys } from './processor.ts'

export const PUBLICATION = 'site.standard.publication'
export const DOCUMENT = 'site.standard.document'

/** The characters of a record key that is a TID, by their value */
const TID_CHARACTERS = '234567abcdefghijklmnopqrstuvwxyz'

/** A record by its address, which names the account by its DID */
const RECORD_URI =
  /^at:\/\/(?<did>did:[a-z]+:[\w.:%-]+)\/(?<collection>[\w.-]+)\/(?<rkey>[\w.~:-]+)$/

const TID = new RegExp(`^[234567a-j][${TID_CHARACTERS}]{12}$`)

/** The parts of a record's address; fails on one that names no DID */
export function parseRecordUri(uri: string): {
  did: string
  collection: string
  rkey: string
} {
  const { did, collection, rkey } = RECORD_URI.exec(uri)?.groups ?? {}
  if (!did || !collection || !rkey) {
    throw new Error(
      `Not the address of a record, by its account's DID: ${JSON.stringify(uri)}`,
    )
  }
  return { did, collection, rkey }
}

/**
 * Where a reader recommends a document: its page in Standard Reader, which
 * writes the `site.standard.graph.recommend` record from the reader's own
 * account. The site has no sign-in to write one with.
 */
export function recommendUrl(documentUri: string): string {
  const { did, rkey } = parseRecordUri(documentUri)
  return `https://standard-reader.app/a/${did}/${rkey}`
}

/**
 * A new record key: a TID, the microsecond it is made at and ten bits of
 * chance.
 */
export function newRecordKey(now = Date.now()): string {
  const chance = crypto.getRandomValues(new Uint16Array(1))[0] & 0x3ff
  let value = (BigInt(now) * 1000n * 1024n) | BigInt(chance)
  let key = ''
  while (key.length < 13) {
    key = TID_CHARACTERS[Number(value & 31n)] + key
    value >>= 5n
  }
  return key
}

/** A new address for a document of the publication */
export function newDocumentUri(publicationUri: string): string {
  const { did } = parseRecordUri(publicationUri)
  return `at://${did}/${DOCUMENT}/${newRecordKey()}`
}

/**
 * The address of a post's document, which its page declares: none for a post
 * that is not listed, or whose frontmatter names none. One that cannot be a
 * document of the publication fails the build.
 */
export function documentUri(
  post: Pick<Post, 'slug' | 'frontmatter'>,
  publicationUri: string,
): string | undefined {
  const uri: unknown = post.frontmatter.site?.documentUri
  if (post.frontmatter.listed === false || uri === undefined) return undefined

  const { did } = parseRecordUri(publicationUri)
  const start = `at://${did}/${DOCUMENT}/`
  if (
    typeof uri !== 'string' ||
    !uri.startsWith(start) ||
    !TID.test(uri.slice(start.length))
  ) {
    throw new Error(
      `"site.documentUri" of post "${post.slug}" is ${start} and a TID, not ${JSON.stringify(uri)}`,
    )
  }
  return uri
}

/** A tag of the AT Tags community standard: `<meta name content>` */
export interface AtTag {
  name: 'at:canonical' | 'at:alternate' | 'at:author' | 'at:me'
  content: string
}

/** The account the publication is of, as an address: `at://<its DID>` */
export function accountUri(publicationUri: string): string {
  return `at://${parseRecordUri(publicationUri).did}`
}

/**
 * What every page says of the site in AT Tags
 * (https://tangled.org/chrisshank.me/at-tags): the account it is of.
 */
export function siteAtTags(publicationUri: string): AtTag[] {
  return [{ name: 'at:me', content: accountUri(publicationUri) }]
}

/**
 * What a post's page says of itself in AT Tags: who wrote it, and, for a post
 * that has its document (`documentUri`), the records the page shows: the
 * document, without which there is no page, then those it would stand
 * without, its publication and its Bluesky post (`site.bskyUri`).
 */
export function postAtTags(
  post: Pick<Post, 'slug' | 'frontmatter'>,
  publicationUri: string,
): AtTag[] {
  const tags: AtTag[] = []
  const document = documentUri(post, publicationUri)
  if (document) {
    tags.push(
      { name: 'at:canonical', content: document },
      { name: 'at:alternate', content: publicationUri },
    )
    const bskyUri: unknown = post.frontmatter.site?.bskyUri
    if (bskyUri !== undefined) {
      if (typeof bskyUri !== 'string' || !bskyUri.startsWith('at://')) {
        throw new Error(
          `"site.bskyUri" of post "${post.slug}" is not the address of a record: ${JSON.stringify(bskyUri)}`,
        )
      }
      tags.push({ name: 'at:alternate', content: bskyUri })
    }
  }
  tags.push({ name: 'at:author', content: accountUri(publicationUri) })
  return tags
}

/**
 * A post's text with the address of its document added to its frontmatter:
 * lines are added and no other is changed, so that a post that is out gets no
 * version from it. Fails when that cannot be held to.
 */
export function addDocumentUri(text: string, uri: string): string {
  const yaml = FRONTMATTER.exec(text)?.[1]
  const before = yaml === undefined ? undefined : readFrontmatter(yaml)
  if (yaml === undefined || !before) {
    throw new Error('The post has no frontmatter that can be read')
  }
  const site = (before.site ?? {}) as Record<string, unknown>
  if (site.documentUri !== undefined) {
    throw new Error('The post already has its "site.documentUri"')
  }

  const lines = yaml.split('\n').slice(0, -1)
  const key = lines.findIndex((line) => line.startsWith('site:'))
  if (key === -1) {
    lines.push('site:', `  documentUri: ${uri}`)
  } else {
    // After the last line that is indented under the key
    let last = key
    for (let index = key + 1; index < lines.length; index += 1) {
      if (/^[ \t]+\S/.test(lines[index])) last = index
      else if (lines[index].trim() !== '') break
    }
    const indented = lines
      .slice(key + 1, last + 1)
      .find((line) => /^[ \t]+[^\s#]/.test(line))
    const indent = /^[ \t]+/.exec(indented ?? '')?.[0] ?? '  '
    lines.splice(last + 1, 0, `${indent}documentUri: ${uri}`)
  }

  const start = '---\n'
  const added = lines.map((line) => `${line}\n`).join('')
  const result = start + added + text.slice(start.length + yaml.length)

  // Its `site` can be written in other ways than a line by key
  const expected = { ...before, site: { ...site, documentUri: uri } }
  if (
    !isDeepStrictEqual(readFrontmatter(added), expected) ||
    withoutSiteKeys(result) !== withoutSiteKeys(text)
  ) {
    throw new Error(
      `No line can be added to the post's frontmatter for its document: write "site.documentUri" by hand, ${uri}`,
    )
  }
  return result
}
