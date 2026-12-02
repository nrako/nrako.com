/**
 * The mentions Worker, on the route `nrako.com/api/*`: the site itself stays
 * static assets. See `handler.ts` for what it answers.
 */

import { handle, type EdgeCache, type Store } from './handler.ts'

interface Env {
  /** The last good answer of each post */
  MENTIONS: Store
  /** The site's origin, which serves each post's subject */
  SITE_ORIGIN: string
}

interface Context {
  waitUntil(work: Promise<unknown>): void
}

export default {
  fetch(request: Request, env: Env, context: Context): Promise<Response> {
    // workerd's default cache, which the DOM's types do not name
    const cache = (caches as unknown as { default: EdgeCache }).default
    return handle(request, {
      fetch: (address) => fetch(address),
      cache,
      store: env.MENTIONS,
      site: env.SITE_ORIGIN,
      now: () => new Date(),
      waitUntil: (work) => context.waitUntil(work),
      warn: (message) => console.warn(message),
    })
  },
}
