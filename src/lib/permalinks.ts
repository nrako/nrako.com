import type { CommitInfo, VersioningOptions } from './gitVersioning.ts'
import { snippetAddress } from './snippets.ts'

/** The page of a post, which shows it as it is now */
export function postPath(slug: string): string {
  return `/posts/${slug}`
}

/** The page of a post at one of its versions: its permalink */
export function versionPath(slug: string, shortSha: string): string {
  return `/posts/${slug}/${shortSha}`
}

/**
 * The latest committed version of a post, which has a page. The `draft` entry
 * of a post whose file differs from its last commit is not one.
 */
export function latestVersion(
  versions: CommitInfo[] | undefined,
): CommitInfo | undefined {
  return versions?.find((version) => version.sha !== 'draft')
}

/** The `id` of the list of a post's versions, on each of its pages */
export const VERSION_LIST_ID = 'versions-popover'

/** Where a version of a post is published outside of the site */
export interface VersionReferences {
  /** Its commit */
  commit?: string
  /** The post's file at that commit */
  source?: string
}

/**
 * The public references of a post's version, from the templates of the
 * options: `file` is the post's file at that commit, from the posts'
 * directory (`CommitInfo.path`). They name the commit by its full SHA: a
 * short one can become ambiguous as the repository grows.
 */
export function versionReferences(
  file: string,
  sha: string,
  options: Pick<VersioningOptions, 'postsPath' | 'commitUrl' | 'sourceUrl'>,
): VersionReferences {
  const path = `${options.postsPath}/${file}`
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  const { commitUrl, sourceUrl } = options

  return {
    ...(commitUrl && { commit: commitUrl.replaceAll('{sha}', sha) }),
    ...(sourceUrl && {
      source: sourceUrl
        .replaceAll('{sha}', sha)
        .replaceAll('{path}', () => path),
    }),
  }
}

export interface PostLinks {
  /** `rel="canonical"` (RFC 6596): the post's page, from each of its pages */
  canonical: string
  /**
   * `rel="cite-as"` (RFC 8574): the permalink of the version the page shows,
   * when it shows a committed one
   */
  citeAs?: string
  /** `rel="version-history"` (RFC 5829): the version list, on the post's page */
  versionHistory?: string
  /** `rel="latest-version"` (RFC 5829): the latest version's permalink */
  latestVersion?: string
  /**
   * `rel="predecessor-version"` (RFC 5829): the permalink of the version
   * before the one the page shows, from the page of a version
   */
  predecessorVersion?: string
  /**
   * `rel="successor-version"` (RFC 5829): the permalink of the version after
   * the one the page shows, from the page of a version
   */
  successorVersion?: string
}

/**
 * The links a page of a post declares about itself, as absolute URLs.
 *
 * The post's page is canonical and cites the latest version, unless what it
 * shows is no version: it then has no permalink. The page of a version has the
 * post's page as canonical and cites itself.
 *
 * Both lead to the history and to the latest version. Only the page of a
 * version has a predecessor and a successor: the post's page is no version.
 */
export function postLinks({
  site,
  slug,
  versions,
  shortSha,
}: {
  /** Origin of the site (`site` in the Astro config) */
  site: URL | string
  slug: string
  /** The post's versions, newest first, a `draft` entry included */
  versions: CommitInfo[] | undefined
  /** The version the page shows; none for the post's page */
  shortSha?: string
}): PostLinks {
  const absolute = (path: string) => new URL(path, site).href
  const permalink = (version: CommitInfo) =>
    absolute(versionPath(slug, version.shortSha))
  const canonical = absolute(postPath(slug))

  // A draft has no page to link to
  const committed = versions?.filter(({ sha }) => sha !== 'draft') ?? []
  const latest = latestVersion(versions)
  const history = latest && {
    versionHistory: `${canonical}#${VERSION_LIST_ID}`,
    latestVersion: permalink(latest),
  }

  if (shortSha !== undefined) {
    const index = committed.findIndex(
      (version) => version.shortSha === shortSha,
    )
    const predecessor = index === -1 ? undefined : committed[index + 1]
    const successor = index === -1 ? undefined : committed[index - 1]

    return {
      canonical,
      citeAs: absolute(versionPath(slug, shortSha)),
      ...history,
      ...(predecessor && { predecessorVersion: permalink(predecessor) }),
      ...(successor && { successorVersion: permalink(successor) }),
    }
  }

  // The post's page shows its file, which is the latest commit unless the
  // newest entry is the draft
  const shown = versions?.[0]
  if (!shown || shown.sha === 'draft') return { canonical, ...history }

  return { canonical, citeAs: permalink(shown), ...history }
}

/** The links a snippet's page declares, under those of its post's page */
export interface SnippetLinks {
  /** The snippet's page under the post's, when the post still has it */
  canonical?: string
  /** The snippet's page under the version its page shows */
  citeAs?: string
}

/**
 * The links a snippet's page declares about itself, as absolute URLs: those
 * of the page of the post it is under (`postLinks`), with the snippet's
 * address under each.
 *
 * It declares none of their version links: a version of the post may leave
 * the snippet as it was, or not have it.
 *
 * A version's snippet whose label the post no longer has declares no
 * canonical page: it would be one that does not exist.
 */
export function snippetLinks({
  label,
  inPost,
  ...post
}: Parameters<typeof postLinks>[0] & {
  label: string
  /** Whether the post as it is now has a snippet of that label */
  inPost: boolean
}): SnippetLinks {
  const { canonical, citeAs } = postLinks(post)

  return {
    ...(inPost && { canonical: snippetAddress(canonical, label) }),
    ...(citeAs && { citeAs: snippetAddress(citeAs, label) }),
  }
}
