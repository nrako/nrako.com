import { Feed, type Author, type Item } from 'feed'
import { parseHTML } from 'linkedom'

import type { BlogOptions, Post } from './blogData.ts'
import { ZOOM_CLASS } from './imageZoom.ts'
import { dateLine } from './versionHistory.ts'

/**
 * The feeds: the format of each with its version and the document that
 * specifies it, where the feed is served, the type it is served with and how
 * it is written. `public/_headers` repeats the types for the deployment, which
 * serves the feeds as files without an extension.
 */
export const FEEDS = {
  atom: {
    name: 'Atom',
    format: 'Atom 1.0',
    specification: {
      name: 'The Atom Syndication Format (RFC 4287)',
      url: 'https://www.rfc-editor.org/rfc/rfc4287.html',
    },
    path: '/feed/atom',
    contentType: 'application/atom+xml',
    write: (feed: Feed) => feed.atom1(),
  },
  rss: {
    name: 'RSS',
    format: 'RSS 2.0',
    specification: {
      name: 'RSS 2.0 Specification',
      url: 'https://www.rssboard.org/rss-specification',
    },
    path: '/feed/rss',
    contentType: 'application/rss+xml',
    write: (feed: Feed) => feed.rss2(),
  },
  json: {
    name: 'JSON',
    format: 'JSON Feed 1.1',
    specification: {
      name: 'JSON Feed Version 1.1',
      url: 'https://www.jsonfeed.org/version/1.1/',
    },
    path: '/feed/json',
    contentType: 'application/feed+json',
    write: jsonFeed,
  },
}

/** The page that says what a feed is and lists the site's */
export const FEEDS_PAGE = '/feed'

export type FeedType = keyof typeof FEEDS

export function isFeedType(type: unknown): type is FeedType {
  return typeof type === 'string' && Object.hasOwn(FEEDS, type)
}

/**
 * A feed as JSON Feed 1.1. The `feed` package stops at version 1.0, which
 * names one author where this one lists them, and says no language.
 */
function jsonFeed({ options, items }: Feed): string {
  const authors = (named: Author[] = []) =>
    named.length > 0
      ? named.map(({ name, link }) => ({ name, url: link }))
      : undefined

  // What is `undefined` is left out
  return JSON.stringify(
    {
      version: 'https://jsonfeed.org/version/1.1',
      title: options.title,
      home_page_url: options.link,
      feed_url: options.feedLinks?.json,
      description: options.description,
      language: options.language,
      authors: authors(options.author ? [options.author] : []),
      items: items.map((item) => ({
        id: item.id,
        url: item.link,
        title: item.title,
        summary: item.description,
        content_html: item.content,
        date_published: item.published?.toISOString(),
        date_modified: item.date.toISOString(),
        authors: authors(item.author),
      })),
    },
    null,
    4,
  )
}

/**
 * The feed of some posts, to be written in any of its formats.
 *
 * `origin` is the site's, e.g. `https://nrako.com`: a feed is read away from
 * the site, so every address in it is absolute.
 */
export function buildFeed(
  posts: Post[],
  options: BlogOptions,
  origin: string,
): Feed {
  const copyright = options.copyright.replace(
    '{{year}}',
    `${new Date().getFullYear()}`,
  )
  const author: Author = { name: options.author, link: origin }
  const items = posts.map((post) => feedItem(post, origin, copyright, author))
  const updated = items
    .map((item) => item.date)
    .reduce<Date | undefined>(
      (latest, date) => (latest && latest > date ? latest : date),
      undefined,
    )

  const feed = new Feed({
    title: options.title,
    description: options.description,
    id: `${origin}/posts`,
    link: `${origin}/posts`,
    language: options.language,
    favicon: `${origin}${options.favicon}`,
    copyright,
    generator: options.generator,
    // Atom wants an author, of the feed or of each entry (RFC 4287, 4.1.1)
    author,
    feedLinks: {
      atom: `${origin}${FEEDS.atom.path}`,
      rss: `${origin}${FEEDS.rss.path}`,
      json: `${origin}${FEEDS.json.path}`,
    },
    updated,
  })
  for (const item of items) feed.addItem(item)

  return feed
}

/**
 * When a post was published, and when it was last edited if it has been: the
 * date its header says, never before the day it was posted. On the page of a
 * version (`shortSha`), when that version was: an earlier one has its own
 * date, and the oldest none but the day it was posted.
 */
export function postDates(
  post: Pick<Post, 'frontmatter' | 'versions'>,
  shortSha?: string,
): { published: Date; edited?: Date } {
  const published = new Date(post.frontmatter.date ?? '')
  const line = dateLine(post.versions ?? [], post.frontmatter.date, shortSha)
  if (line.words === 'Posted') return { published }

  const edited = new Date(line.date ?? '')
  return { published, edited: edited > published ? edited : published }
}

/** A post's title, its slug when its frontmatter has none */
export function postTitle(post: Pick<Post, 'slug' | 'frontmatter'>): string {
  return post.frontmatter.title ?? post.slug
}

function feedItem(
  post: Post,
  origin: string,
  copyright: string,
  author: Author,
): Item {
  const link = `${origin}/posts/${post.slug}`
  const { published, edited } = postDates(post)
  const authors = (post.frontmatter.authors ?? [])
    .filter((author) => author.name)
    .map((author): Author => ({ name: author.name, link: author.url }))

  return {
    // The post's address: an identifier is read as one (an RSS `guid` is a
    // permalink unless it says otherwise)
    id: link,
    link,
    title: postTitle(post),
    description: post.frontmatter.description,
    published,
    date: edited ?? published,
    // A post that names no author is the feed's author's, and says so: an
    // entry inherits the feed's author, but not every reader looks for it there
    author: authors.length > 0 ? authors : [author],
    copyright,
    content: feedContent(post.content, link),
  }
}

/**
 * What a feed says in the place of a demo: that it runs on the site, with the
 * way to it. A snippet without a page of its own is seen in the post.
 */
function demoNotice(demo: Element): Element {
  const document = demo.ownerDocument
  const snippet = demo.closest('.snippet')
  const link = (text: string, href: string) => {
    const a = document.createElement('a')
    a.setAttribute('href', href)
    a.textContent = text
    return a
  }

  // A script alone has no demo to see
  const words = document.createElement('em')
  words.append(
    `The ${demo.hasAttribute('hidden') ? 'script' : 'demo'} runs on the site: `,
  )
  const [sources, page] = [
    ...(snippet?.querySelectorAll('.snippet-alone a') ?? []),
  ].map((a) => a.getAttribute('href') ?? '')
  if (sources && page) {
    words.append(link('see it', page), ' or ')
    words.append(link('edit its sources', sources), '.')
  } else {
    words.append(link('see it in the post', `#${snippet?.id ?? ''}`), '.')
  }

  const notice = document.createElement('p')
  notice.append(words)
  return notice
}

/**
 * A post's HTML as a feed carries it, `address` being the post's page.
 *
 * A reader shows it without the site's styles and scripts, at an address that
 * is not the post's:
 * - the demo of a snippet, which is its markup with its own style and script,
 *   is left out: a line says in its place that it runs on the site, and leads
 *   there (`demoNotice`), instead of the caption's links. Its sources stay;
 * - a link that is an icon on the page says its name in words;
 * - the tabs of a snippet's sources and the # of a heading or of a snippet's
 *   caption, which are nothing without the styles, are left out;
 * - of a post of Bluesky or of X, the picture of who posted it, their check,
 *   the picture of the organization they are affiliated with and the one of
 *   the page it links to, which are drawn by the styles and say nothing, are
 *   left out; a video played in the page is the link to the post, where it
 *   plays, as a video's still is: a reader would read it from its author's
 *   server, which is no CDN;
 * - the icon of a rich link, and its card, which only a pointer or the
 *   keyboard opens, are left out: the link is a link;
 * - an image marked `:zoom:` is a link to its file, which opens no dialog;
 * - every address is absolute, a link within the post included.
 */
export function feedContent(html: string, address: string): string {
  // A post's HTML is a fragment: parsed alone, linkedom leaves `body` empty
  const { document } = parseHTML(`<html><body>${html}</body></html>`)

  for (const demo of document.querySelectorAll('.snippet-demo')) {
    demo.replaceWith(demoNotice(demo))
  }

  // Only a post of Bluesky plays its video in the page (`:play:`)
  for (const video of document.querySelectorAll('video.network-post-player')) {
    const post = video.closest('blockquote[cite]')?.getAttribute('cite')
    const link = document.createElement('a')
    link.setAttribute('href', post ?? '')
    link.textContent = 'Play the video on Bluesky'
    video.replaceWith(link)
  }

  const unread =
    '.snippet-alone, .snippet-tablist, script, style, template, a[aria-hidden="true"], .network-post-avatar, .network-post-affiliation, .network-post-badge, .network-post-card img, .network-post-action, .rich-link-icon'
  for (const element of document.querySelectorAll(unread)) element.remove()

  for (const link of document.querySelectorAll('a[aria-label]')) {
    if (link.textContent?.trim()) continue
    link.textContent = link.getAttribute('aria-label')
  }

  for (const link of document.querySelectorAll(`a.${ZOOM_CLASS}`)) {
    link.removeAttribute('aria-haspopup')
  }

  for (const attribute of ['href', 'src', 'cite']) {
    for (const element of document.querySelectorAll(`[${attribute}]`)) {
      const value = element.getAttribute(attribute) ?? ''
      if (!URL.canParse(value, address)) continue
      element.setAttribute(attribute, new URL(value, address).href)
    }
  }

  return document.body.innerHTML
}
