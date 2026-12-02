import type { APIRoute } from 'astro'

import { defaultOptions as options, getPosts } from '@/lib/blogData'
import { mentionsSubject } from '@/lib/mentionsSubject'
import { SITE_URL } from '@/lib/site'

/**
 * What the mentions Worker reads of each post: its addresses, its document,
 * its announcement and the site's account. Built with the site, so it
 * changes when the site is deployed, as the post's page does.
 */
export async function getStaticPaths() {
  const posts = await getPosts(options)
  return posts.map((post) => ({ params: { slug: post.slug }, props: { post } }))
}

export const GET: APIRoute = ({ props }) =>
  Response.json(mentionsSubject(props.post, options.publicationUri, SITE_URL))
