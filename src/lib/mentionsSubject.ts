/**
 * What is read of a post to find what points at it, from what the build
 * knows of the post. Apart from `mentions.ts`, which runs in the browser:
 * this reads the site's records, and they need Node.
 */

import type { Post } from './blogData.ts'
import type { MentionsSubject } from './mentions.ts'
import { postPath, versionPath } from './permalinks.ts'
import { documentUri, parseRecordUri } from './standardSite.ts'

/**
 * The post's page and the permalink of each committed version, as absolute
 * addresses on `site`, its document, its announcement, and the account of the
 * publication, whose follows and likes decide whose passages show
 */
export function mentionsSubject(
  post: Pick<Post, 'slug' | 'frontmatter' | 'versions'>,
  publicationUri: string,
  site: URL | string,
): MentionsSubject {
  const absolute = (path: string) => new URL(path, site).href
  return {
    siteDid: parseRecordUri(publicationUri).did,
    page: absolute(postPath(post.slug)),
    permalinks: (post.versions ?? [])
      .filter(({ sha }) => sha !== 'draft')
      .map(({ shortSha }) => absolute(versionPath(post.slug, shortSha))),
    documentUri: documentUri(post, publicationUri),
    announcementUri: post.frontmatter.site?.bskyUri,
  }
}
