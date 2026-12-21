import type { Post } from './blogData.ts'
import { postTitle } from './feeds.ts'
import { postArticle } from './openGraph.ts'
import { SITE_DESCRIPTION, SITE_NAME } from './site.ts'
import { parseRecordUri } from './standardSite.ts'

/**
 * The Bluesky profile of the account the publication is of, by its DID, which
 * a new handle leaves as it is: the profile the pages name as the author's
 * own (`rel="me"`, the Person's `sameAs`)
 */
export function blueskyProfile(publicationUri: string): string {
  return `https://bsky.app/profile/${parseRecordUri(publicationUri).did}`
}

type Thing = Record<string, unknown>

/** The site's author, as schema.org says a person, by an `@id` on the site */
function person(site: string, publicationUri: string): Thing {
  return {
    '@type': 'Person',
    '@id': new URL('/#person', site).href,
    name: SITE_NAME,
    url: new URL('/', site).href,
    sameAs: [blueskyProfile(publicationUri)],
  }
}

function website(site: string): Thing {
  return {
    '@type': 'WebSite',
    '@id': new URL('/#website', site).href,
    url: new URL('/', site).href,
    name: new URL(site).host,
    description: SITE_DESCRIPTION,
    inLanguage: 'en',
    author: { '@id': new URL('/#person', site).href },
  }
}

/** What the homepage says of the site in schema.org: the site and its author */
export function siteStructuredData(
  site: string,
  publicationUri: string,
): Thing {
  return {
    '@context': 'https://schema.org',
    '@graph': [website(site), person(site, publicationUri)],
  }
}

/**
 * What a post's page says of the post in schema.org, as a `BlogPosting`: its
 * title, description, dates and tags as its Open Graph says them
 * (`postArticle`), its card, and its authors, the frontmatter's or else the
 * site's author
 */
export function postStructuredData(
  post: Pick<Post, 'slug' | 'frontmatter' | 'versions' | 'card'>,
  site: string,
  publicationUri: string,
): Thing {
  const url = new URL(`/posts/${post.slug}`, site).href
  const { published, modified, tags } = postArticle(post)
  const authors = (post.frontmatter.authors ?? [])
    .filter((author) => author.name)
    .map((author) => {
      const thing: Thing = { '@type': 'Person', name: author.name }
      if (author.url) thing.url = author.url
      return thing
    })

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BlogPosting',
        '@id': `${url}#article`,
        url,
        mainEntityOfPage: url,
        headline: postTitle(post),
        ...(post.frontmatter.description
          ? { description: post.frontmatter.description }
          : {}),
        ...(published ? { datePublished: published } : {}),
        ...(modified ? { dateModified: modified } : {}),
        ...(tags.length > 0 ? { keywords: tags } : {}),
        ...(post.card ? { image: new URL(post.card.path, site).href } : {}),
        inLanguage: 'en',
        author:
          authors.length > 0
            ? authors
            : { '@id': new URL('/#person', site).href },
        isPartOf: { '@id': new URL('/#website', site).href },
      },
      website(site),
      person(site, publicationUri),
    ],
  }
}

/**
 * The text of a `<script type="application/ld+json">`: the JSON, with no `<`
 * that could end the script early
 */
export function jsonLd(data: Thing): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c')
}
