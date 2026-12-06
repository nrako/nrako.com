/**
 * What the site's standard.site records say: the publication's, and a post's
 * as a document of it.
 */

import type { Post } from './blogData.ts'
import { feedMarkdown, rawHtml } from './feedMarkdown.ts'
import { feedContent, postDates, postTitle } from './feeds.ts'
import { readPage } from './passages.ts'
import { postPath } from './permalinks.ts'
import { DOCUMENT, PUBLICATION } from './standardSite.ts'

/** A blob, as a record refers to it */
export interface Blob {
  $type: 'blob'
  ref: { $link: string }
  mimeType: string
  size: number
}

/** A version of a record, by its address and the CID of what it says */
export interface StrongRef {
  uri: string
  cid: string
}

/** What a record says, as JSON */
export type RecordValue = Record<string, unknown> & { $type: string }

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** Fails on a text longer than its lexicon lets it be: the server does not */
function limited(name: string, text: string, limit: number): string {
  const length = [...graphemes.segment(text)].length
  if (length > limit || Buffer.byteLength(text) > limit * 10) {
    throw new Error(
      `${name} is too long for its record: ${length} characters, of ${limit}`,
    )
  }
  return text
}

/**
 * How large a record is taken: the server refuses more than 1,000,000 bytes of
 * JSON, of which some go to its address. With the 1 MiB that a repository
 * takes of a record, as CBOR, this is the smaller.
 */
const RECORD_LIMIT = 999_000

/** Fails on a record too large to be written */
function writable(name: string, record: RecordValue): RecordValue {
  const size = Buffer.byteLength(JSON.stringify(record))
  if (size > RECORD_LIMIT) {
    throw new Error(
      `${name} is too long for its record, which is ${size} bytes of ${RECORD_LIMIT}`,
    )
  }
  return record
}

/** Fails on a Markdown text that holds raw HTML, which readers do not agree on */
export function withoutHtml(name: string, markdown: string): string {
  const html = rawHtml(markdown)
  if (html !== undefined) {
    throw new Error(`${name} holds raw HTML in its record: ${html}`)
  }
  return markdown
}

/** The record of the publication */
export function publicationRecord(publication: {
  url: string
  name: string
  description: string
  icon: Blob
}): RecordValue {
  const { url, name, description, icon } = publication
  return { $type: PUBLICATION, url, name, description, icon }
}

/**
 * A post's text without its markup, as its feed entry has it: a line by block,
 * code with its own lines.
 */
export function postText(html: string, address: string): string {
  return readPage(feedContent(html, address), address)
    .blocks.map(({ code, text }) => code ?? text)
    .join('\n\n')
}

/** A post's text as GFM, as its feed entry has it */
export function postMarkdown(html: string, address: string): string {
  return feedMarkdown(feedContent(html, address))
}

/**
 * The record of a post, which says what its feed entry says. What a post does
 * not have is left out.
 */
export function documentRecord(
  post: Post,
  {
    publicationUri,
    url,
    bskyPostRef,
    coverImage,
  }: {
    publicationUri: string
    /** The address of the site */
    url: string
    /** The post's Bluesky post (`site.bskyUri`) */
    bskyPostRef?: StrongRef
    /** The post's card (`postCard.ts`) */
    coverImage?: Blob
  },
): RecordValue {
  const of = (field: string) => `The ${field} of post "${post.slug}"`
  const { description, tags } = post.frontmatter
  const { published, edited } = postDates(post)
  if (Number.isNaN(published.valueOf())) {
    throw new Error(`${of('date')} is missing or is none: a record needs one`)
  }

  const path = postPath(post.slug)
  const address = `${url}${path}`
  return writable(of('text'), {
    $type: DOCUMENT,
    site: publicationUri,
    path,
    title: limited(of('title'), postTitle(post), 500),
    ...(description && {
      description: limited(of('description'), description, 3000),
    }),
    ...(coverImage && { coverImage }),
    ...(tags?.length && {
      tags: tags.map((tag) => limited(of(`tag "${tag}"`), tag, 128)),
    }),
    publishedAt: published.toISOString(),
    ...(edited && { updatedAt: edited.toISOString() }),
    ...(bskyPostRef && { bskyPostRef }),
    // Read by the readers that show a post's text, as https://markpub.at has it
    content: {
      $type: 'at.markpub.markdown',
      flavor: 'gfm',
      text: {
        $type: 'at.markpub.text',
        markdown: withoutHtml(of('text'), postMarkdown(post.content, address)),
      },
    },
    textContent: postText(post.content, address),
  })
}
