/**
 * What the site's standard.site records say: the publication's, and a post's
 * as a document of it.
 */

import type { Post } from './blogData.ts'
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
  }: {
    publicationUri: string
    /** The address of the site */
    url: string
    /** The post's Bluesky post (`site.bskyUri`) */
    bskyPostRef?: StrongRef
  },
): RecordValue {
  const of = (field: string) => `The ${field} of post "${post.slug}"`
  const { description, tags } = post.frontmatter
  const { published, edited } = postDates(post)
  if (Number.isNaN(published.valueOf())) {
    throw new Error(`${of('date')} is missing or is none: a record needs one`)
  }

  const path = postPath(post.slug)
  return {
    $type: DOCUMENT,
    site: publicationUri,
    path,
    title: limited(of('title'), postTitle(post), 500),
    ...(description && {
      description: limited(of('description'), description, 3000),
    }),
    ...(tags?.length && {
      tags: tags.map((tag) => limited(of(`tag "${tag}"`), tag, 128)),
    }),
    publishedAt: published.toISOString(),
    ...(edited && { updatedAt: edited.toISOString() }),
    ...(bskyPostRef && { bskyPostRef }),
    textContent: postText(post.content, `${url}${path}`),
  }
}
