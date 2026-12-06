import type { Post } from './blogData.ts'
import { postDates } from './feeds.ts'
import { SITE_NAME } from './site.ts'

/** What a post's page, or one of its versions', says of it as an article */
export interface Article {
  /** When it was posted, ISO 8601 */
  published?: string
  /** When the version shown was committed, once the post has been edited */
  modified?: string
  tags: string[]
}

/** What a link to a page shows where it is shared */
export interface OpenGraph {
  title: string
  description: string
  /** The page's canonical address, absolute; none for a page served anywhere */
  url?: string
  /** On a post's page and its versions' */
  article?: Article
  /** The image of the card, absolute, with its text alternative */
  image?: { url: string; alt: string }
}

/**
 * A post as an article: the dates its header and its feed entry say
 * (`postDates`), the version's own on a version's page, and its tags.
 */
export function postArticle(
  post: Pick<Post, 'frontmatter' | 'versions'>,
  shortSha?: string,
): Article {
  const { published, edited } = postDates(post, shortSha)
  const iso = (date?: Date) =>
    date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined

  return {
    published: iso(published),
    modified: iso(edited),
    tags: post.frontmatter.tags ?? [],
  }
}

/**
 * The Open Graph properties of a page (ogp.me), in the order of its head. A
 * page without an image shows a card of text.
 */
export function openGraphProperties({
  title,
  description,
  url,
  article,
  image,
}: OpenGraph): [property: string, content: string][] {
  const properties: [string, string][] = [
    ['og:title', title],
    ['og:description', description],
    ['og:type', article ? 'article' : 'website'],
  ]
  if (url) properties.push(['og:url', url])
  if (image) {
    properties.push(['og:image', image.url], ['og:image:alt', image.alt])
  }
  properties.push(['og:site_name', SITE_NAME])

  if (article?.published) {
    properties.push(['article:published_time', article.published])
  }
  if (article?.modified) {
    properties.push(['article:modified_time', article.modified])
  }
  for (const tag of article?.tags ?? []) properties.push(['article:tag', tag])

  return properties
}
