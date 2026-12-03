import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import cloudflare from '@astrojs/cloudflare'
import preact from '@astrojs/preact'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import type { Plugin } from 'vite'

import { SITE_URL } from './src/lib/site.ts'

/**
 * With `MENTIONS_DIR`, the dev server answers `/api/mentions/<slug>` with
 * `<slug>.json` of that directory, and a 404 for a slug it has none of,
 * instead of asking the mentions Worker: what a page shows of the mentions
 * is then drawn from data written by hand, as the e2e tests draw it.
 */
const mentionsDir = process.env.MENTIONS_DIR
const mentionsFixtures: Plugin = {
  name: 'mentions-fixtures',
  apply: 'serve',
  configureServer(server) {
    if (!mentionsDir) return
    server.middlewares.use('/api/mentions/', (request, response) => {
      const slug = (request.url ?? '').replace(/^\//, '').split('?')[0]
      // A slug names a file of the directory, never a path out of it
      const file = /^[\w-]+$/.test(slug)
        ? resolve(mentionsDir, `${slug}.json`)
        : ''
      readFile(file, 'utf8').then(
        (body) => {
          response.statusCode = 200
          response.setHeader('content-type', 'application/json')
          response.end(body)
        },
        () => {
          response.statusCode = 404
          response.end()
        },
      )
    })
  },
}

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,

  // Ensure consistent URLs without trailing slashes
  trailingSlash: 'never',

  // Build pages as /contact.html instead of /contact/index.html
  build: {
    format: 'file',
  },

  // Every page is prerendered; opt in to server rendering with prerender: false
  output: 'static',

  // Cloudflare Workers adapter. On-demand routes always run in workerd; there
  // are none today, so the Worker only answers requests that match no asset.
  adapter: cloudflare({
    // Prerendered pages read posts from disk (node:fs) and run the MyST
    // pipeline, so they are built in Node rather than workerd.
    prerenderEnvironment: 'node',
    // No astro:assets images are used; do not provision an Images binding.
    imageService: 'passthrough',
  }),

  // Keep HTML-aware whitespace handling (the Astro 6 default). Astro 7 defaults
  // to 'jsx', which strips the spaces between adjacent inline elements.
  compressHTML: true,

  // Sessions are not used; do not provision a SESSION KV namespace.
  session: false,

  integrations: [
    // Preact integration for interactive islands
    preact(),

    // The redirects of the posts' latest versions, which Cloudflare reads
    {
      name: 'version-redirects',
      hooks: {
        'astro:config:setup': ({ injectRoute }) => {
          injectRoute({
            pattern: '/_redirects',
            entrypoint: new URL(
              './src/endpoints/redirects.ts',
              import.meta.url,
            ),
            prerender: true,
          })
        },
      },
    },
  ],

  // Image optimization
  image: {
    domains: ['nrako.com'],
    remotePatterns: [
      {
        protocol: 'https',
      },
    ],
  },

  vite: {
    // Tailwind CSS v4
    plugins: [tailwindcss(), mentionsFixtures],
    // In dev, the mentions Worker (`pnpm run mentions:dev`) answers /api,
    // as it does before the site once deployed, unless `MENTIONS_DIR` holds
    // its answers
    server: { proxy: { '/api': 'http://localhost:8790' } },
  },
})
