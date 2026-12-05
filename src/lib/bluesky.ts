import type { AppBskyFeedGetPostThread } from '@atproto/api'

/** Bluesky's AppView, which answers without an account */
const SERVICE = 'https://public.api.bsky.app'

/**
 * A Bluesky post with the replies to it, three deep, or nothing when
 * Bluesky does not answer with it. Asked with a plain request: the client
 * of `@atproto/api` holds every lexicon, some 130 kB compressed, for this
 * one question. Its types cost nothing.
 */
export async function getPostInteractions(
  postUri: string,
): Promise<AppBskyFeedGetPostThread.OutputSchema | null> {
  try {
    const url = new URL('/xrpc/app.bsky.feed.getPostThread', SERVICE)
    url.searchParams.set('uri', postUri)
    url.searchParams.set('depth', '3')
    const response = await fetch(url)
    if (!response.ok) return null
    return (await response.json()) as AppBskyFeedGetPostThread.OutputSchema
  } catch (error) {
    console.error('Error fetching BlueSky post:', error)
    return null
  }
}
