import type { BlogOptions, Post } from './blogData.ts'
import { getPostAtVersion } from './gitVersioning.ts'
import { postPath, versionPath } from './permalinks.ts'
import { snippetAddress } from './snippets.ts'

export interface Redirect {
  from: string
  to: string
}

/** How many static rules Cloudflare reads in a `_redirects` file */
const MAX_REDIRECTS = 2000

/**
 * Whether a post's page shows what a version's does. Both link to the pages
 * of their snippets, each under its own address.
 */
export function showsSame(
  post: Pick<Post, 'slug' | 'content'>,
  version: Pick<Post, 'content'>,
  shortSha: string,
): boolean {
  const atPost = (html: string) =>
    html.replaceAll(versionPath(post.slug, shortSha), postPath(post.slug))
  return atPost(post.content) === atPost(version.content)
}

/**
 * The redirects of a post's latest version to the post: from its permalink,
 * and from its snippets' to their pages under the post.
 *
 * There are none when the post's page does not show that version: it shows a
 * draft, or a bibliography changed since, which makes no version.
 */
export async function versionRedirects(
  post: Post,
  options: BlogOptions,
): Promise<Redirect[]> {
  const latest = post.versions?.[0]
  if (!latest || latest.sha === 'draft') return []

  const version = await getPostAtVersion(post.slug, latest.shortSha, options)
  // Listed in the commit history: failing to load it fails the build
  if (!version) {
    throw new Error(
      `Could not load version ${latest.shortSha} of post "${post.slug}" from git`,
    )
  }
  if (!showsSame(post, version, latest.shortSha)) return []

  const from = versionPath(post.slug, latest.shortSha)
  const to = postPath(post.slug)
  return [
    { from, to },
    ...post.snippets.map(({ label }) => ({
      from: snippetAddress(from, label),
      to: snippetAddress(to, label),
    })),
  ]
}

/**
 * The `_redirects` file of Cloudflare. They are temporary (302): the next
 * version makes the permalink a page again. None has a fragment, for the
 * browser to keep the one of the address followed (RFC 9110, 10.2.2).
 */
export function redirectsFile(redirects: Redirect[]): string {
  if (redirects.length > MAX_REDIRECTS) {
    throw new Error(
      `Cloudflare reads ${MAX_REDIRECTS} static redirects at most, and the versions of the posts need ${redirects.length}`,
    )
  }
  return redirects.map(({ from, to }) => `${from} ${to} 302\n`).join('')
}
