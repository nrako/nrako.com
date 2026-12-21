import type { Post } from './blogData.ts'
import { FEEDS_PAGE, postDates } from './feeds.ts'

/** The pages a search engine is told of, by their path, but the posts */
export const SITEMAP_PAGES = ['/', '/posts', FEEDS_PAGE]

export interface SitemapEntry {
  /** The page's canonical address */
  loc: string
  /** When what the page says last changed, for a post */
  lastmod?: Date
}

/**
 * The pages the sitemap lists: the site's own and each listed post's, at its
 * canonical address. A version, a snippet, a page of mentions and an unlisted
 * post are left out, as from the listings.
 */
export function sitemapEntries(
  listedPosts: Pick<Post, 'slug' | 'frontmatter' | 'versions'>[],
  site: string,
): SitemapEntry[] {
  const pages = SITEMAP_PAGES.map((path) => ({ loc: new URL(path, site).href }))
  const posts = listedPosts.map((post) => {
    const { published, edited } = postDates(post)
    const lastmod = edited ?? published
    return {
      loc: new URL(`/posts/${post.slug}`, site).href,
      ...(Number.isNaN(lastmod.getTime()) ? {} : { lastmod }),
    }
  })
  return [...pages, ...posts]
}

function escape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** The sitemap's XML (sitemaps.org, protocol 0.9) */
export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries.map((entry) => {
    const lastmod = entry.lastmod
      ? `<lastmod>${entry.lastmod.toISOString()}</lastmod>`
      : ''
    return `<url><loc>${escape(entry.loc)}</loc>${lastmod}</url>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}
