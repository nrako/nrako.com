import type { APIRoute } from 'astro'

import { defaultOptions as options, getPosts } from '@/lib/blogData'
import { redirectsFile, versionRedirects } from '@/lib/versionRedirects'

// `/_redirects`, which Cloudflare reads and does not serve. Its route is
// injected by `astro.config.ts`: Astro makes no page of a file whose name
// starts with an underscore.
export const GET: APIRoute = async () => {
  const posts = await getPosts(options)
  const redirects = await Promise.all(
    posts.map((post) => versionRedirects(post, options)),
  )
  return new Response(redirectsFile(redirects.flat()), {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}
