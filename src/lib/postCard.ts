/**
 * A post's card: the image a link to it shows where it is shared (Open
 * Graph's `og:image`) and the cover of its standard.site record. It is the
 * frontmatter's `thumbnail`, MyST's key, a path of the site, and its text
 * alternative, `site.thumbnailAlt`, which MyST has no key for.
 */

import { existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'

import type { PostFrontmatter } from './processor.ts'

/** The types of image a card can be, by extension: no SVG, which no card reads */
export const CARD_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

/** The largest image a standard.site record takes as its `coverImage` */
export const CARD_LIMIT = 1_000_000

export interface PostCard {
  /** Its path on the site */
  path: string
  /** Its text alternative */
  alt: string
  mimeType: string
  /** The file, under the directory the site serves as it is */
  file: string
}

/**
 * The card of a post, none when its frontmatter has no `thumbnail`. Fails on a
 * card that is no path of the site, of a type no card reads, without its
 * text alternative, missing, or larger than a record takes.
 */
export function postCard(
  slug: string,
  frontmatter: Pick<PostFrontmatter, 'thumbnail' | 'site'>,
  publicDir: string,
): PostCard | undefined {
  const { thumbnail } = frontmatter
  if (thumbnail === undefined || thumbnail === null) return undefined

  const of = `The "thumbnail" of post "${slug}"`
  if (!thumbnail.startsWith('/') || thumbnail.startsWith('//')) {
    throw new Error(`${of} is a path of the site, not ${thumbnail}`)
  }
  const mimeType = CARD_TYPES[extname(thumbnail).toLowerCase()]
  if (!mimeType) {
    throw new Error(
      `${of} is a PNG, a JPEG or a WebP image, which a card reads, not ${thumbnail}`,
    )
  }

  const alt: unknown = frontmatter.site?.thumbnailAlt
  if (typeof alt !== 'string' || alt.trim() === '') {
    throw new Error(`${of} needs its text alternative, "site.thumbnailAlt"`)
  }

  const root = resolve(publicDir)
  const file = resolve(root, `.${decodeURIComponent(thumbnail)}`)
  if (!file.startsWith(root + sep)) {
    throw new Error(`${of} is outside the site's files: ${thumbnail}`)
  }
  if (!existsSync(file)) {
    throw new Error(`${of} is not a file of the site: ${file}`)
  }
  const { size } = statSync(file)
  if (size > CARD_LIMIT) {
    throw new Error(
      `${of} is ${size} bytes, more than the ${CARD_LIMIT} a record takes`,
    )
  }

  return { path: thumbnail, alt: alt.trim(), mimeType, file }
}
