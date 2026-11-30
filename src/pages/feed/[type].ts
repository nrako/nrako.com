import type { APIRoute } from 'astro'

import { defaultOptions as options, getListedPosts } from '@/lib/blogData'
import { buildFeed, FEEDS, isFeedType } from '@/lib/feeds'

export function getStaticPaths() {
  return Object.keys(FEEDS).map((type) => ({ params: { type } }))
}

export const GET: APIRoute = async ({ params, request }) => {
  const { type } = params
  if (!isFeedType(type)) return new Response('Not found', { status: 404 })

  const { origin } = new URL(request.url)
  const feed = buildFeed(await getListedPosts(options), options, origin)

  // The deployment takes the type from `public/_headers`: keep both in sync
  return new Response(FEEDS[type].write(feed), {
    headers: { 'content-type': `${FEEDS[type].contentType}; charset=utf-8` },
  })
}
