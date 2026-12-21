import type { APIRoute } from 'astro'

import { defaultOptions as options, getListedPosts } from '@/lib/blogData'
import { sitemapEntries, sitemapXml } from '@/lib/sitemap'

// `/sitemap.xml`, which `public/robots.txt` names
export const GET: APIRoute = async ({ site }) => {
  const posts = await getListedPosts(options)
  return new Response(sitemapXml(sitemapEntries(posts, String(site))), {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  })
}
