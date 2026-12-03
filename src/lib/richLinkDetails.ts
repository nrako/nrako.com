/**
 * What a rich link's card says that changes after the build, read by the
 * page as the card first opens (`components/RichLinks.astro`): a Bluesky
 * account's banner, description and counts and a Bluesky post's counts,
 * from the public API of Bluesky's AppView, and how many recommendations a
 * standard.site document has, from Constellation. Both answer any origin
 * without an account. No dependency but the addresses: the browser uses it.
 */

import { BLUESKY_PUBLIC, CONSTELLATION } from './mentions.ts'

/** The collection of a Bluesky account's profile, which `at:canonical` names */
export const BLUESKY_PROFILE = 'app.bsky.actor.profile'

/** Where the profile of an account, by its DID or handle, is read */
export function profileAddress(actor: string): string {
  return `${BLUESKY_PUBLIC}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`
}

/**
 * What a card reads of, as its link names it (`data-did`, `data-post`,
 * `data-document`): a Bluesky account by its DID, or a Bluesky post or a
 * standard.site document by its `at://` address
 */
export interface Subject {
  did?: string
  post?: string
  document?: string
}

/** A count as a card shows it, with its noun */
export interface Count {
  value: string
  noun: string
}

/** What a card adds to what the build wrote */
export interface Details {
  banner?: string
  description?: string
  /** An account's followers, follows and posts; a post's reactions */
  counts?: Count[]
  recommendations?: Count
}

/** Where what a card adds is read, when it adds something */
export function detailsAddress(subject: Subject): string | undefined {
  if (subject.did) return profileAddress(subject.did)
  if (subject.post) {
    return `${BLUESKY_PUBLIC}/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(subject.post)}`
  }
  if (subject.document) {
    const query = new URLSearchParams({
      subject: subject.document,
      source: 'site.standard.graph.recommend:document',
    })
    return `${CONSTELLATION}/xrpc/blue.microcosm.links.getBacklinksCount?${query}`
  }
  return undefined
}

type Value = Record<string, unknown>

/** Whether an account asks to be shown to signed-in accounts only */
export function signedInOnly(account: unknown): boolean {
  const labels = (account as Value | undefined)?.labels
  return (
    Array.isArray(labels) &&
    labels.some((label) => (label as Value)?.val === '!no-unauthenticated')
  )
}

// Rounded down, as Bluesky writes them: 1,167 is 1.1K
const compact = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
  roundingMode: 'trunc',
})

/** The counts an answer has, each with its noun: `[field, one, several]` */
function counts(
  answer: Value,
  fields: [string, string, string][],
  zero: 'with zero' | 'without zero',
): Count[] {
  return fields.flatMap(([field, one, several]) => {
    const value = answer[field]
    if (typeof value !== 'number' || !Number.isFinite(value)) return []
    if (value < 0 || (value === 0 && zero === 'without zero')) return []
    return [{ value: compact.format(value), noun: value === 1 ? one : several }]
  })
}

/**
 * What an answer adds to the card of its subject. Nothing of an account
 * that asks to be shown to signed-in accounts only (`!no-unauthenticated`),
 * which it may have done since the build, nor of a post that is gone. A
 * post's counts are those that are not zero, as a post of Bluesky shows
 * them on the site (`networkPosts.ts`).
 */
export function detailsOf(subject: Subject, answer: unknown): Details {
  if (typeof answer !== 'object' || answer === null) return {}
  const value = answer as Value

  if (subject.did) {
    if (signedInOnly(value)) return {}
    const { banner, description } = value
    return {
      banner:
        typeof banner === 'string' &&
        banner.startsWith('https://cdn.bsky.app/img/banner/')
          ? banner
          : undefined,
      description:
        typeof description === 'string' && description.trim()
          ? description.trim()
          : undefined,
      counts: counts(
        value,
        [
          ['followersCount', 'follower', 'followers'],
          ['followsCount', 'following', 'following'],
          ['postsCount', 'post', 'posts'],
        ],
        'with zero',
      ),
    }
  }

  if (subject.post) {
    const post = (Array.isArray(value.posts) ? value.posts[0] : undefined) as
      | Value
      | undefined
    if (!post || signedInOnly(post.author)) return {}
    return {
      counts: counts(
        post,
        [
          ['likeCount', 'like', 'likes'],
          ['replyCount', 'reply', 'replies'],
          ['repostCount', 'repost', 'reposts'],
        ],
        'without zero',
      ),
    }
  }

  const [recommendations] = counts(
    value,
    [['total', 'recommendation', 'recommendations']],
    'without zero',
  )
  return { recommendations }
}
