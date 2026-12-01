import type { APIRoute } from 'astro'

import { defaultOptions as options } from '@/lib/blogData'

// What the publication's record is checked against: the site names it back.
// The deployment takes the type from `public/_headers`: keep both in sync
export const GET: APIRoute = () =>
  new Response(options.publicationUri, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
