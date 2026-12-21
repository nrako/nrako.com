import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Post } from '../../src/lib/blogData.ts'
import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import { sitemapEntries, sitemapXml } from '../../src/lib/sitemap.ts'

const site = 'https://example.com'

function post(
  slug: string,
  fields: Partial<Pick<Post, 'frontmatter' | 'versions'>> = {},
): Pick<Post, 'slug' | 'frontmatter' | 'versions'> {
  return { slug, frontmatter: { date: '2026-11-30' }, ...fields }
}

function version(shortSha: string, date: string): CommitInfo {
  return {
    sha: shortSha.repeat(8),
    shortSha,
    message: '',
    date,
    author: 'nrako',
    verified: false,
  }
}

test("lists the site's pages, then each post, at their canonical addresses", () => {
  const entries = sitemapEntries([post('a-post')], site)

  assert.deepEqual(
    entries.map((entry) => entry.loc),
    [
      'https://example.com/',
      'https://example.com/posts',
      'https://example.com/feed',
      'https://example.com/posts/a-post',
    ],
  )
  assert.equal(entries[0].lastmod, undefined)
})

test('a post never edited changed when it was posted', () => {
  const [entry] = sitemapEntries([post('a-post')], site).slice(-1)

  assert.equal(entry.lastmod?.toISOString(), '2026-11-30T00:00:00.000Z')
})

test('an edited post changed at its latest version', () => {
  const edited = post('a-post', {
    versions: [
      version('bbbbbbb', '2026-12-05T10:00:00+01:00'),
      version('aaaaaaa', '2026-11-30T10:00:00+01:00'),
    ],
  })
  const [entry] = sitemapEntries([edited], site).slice(-1)

  assert.equal(entry.lastmod?.toISOString(), '2026-12-05T09:00:00.000Z')
})

test('a post without a date says no lastmod', () => {
  const [entry] = sitemapEntries(
    [post('a-post', { frontmatter: {} })],
    site,
  ).slice(-1)

  assert.equal(entry.lastmod, undefined)
  assert.doesNotMatch(sitemapXml([entry]), /lastmod/)
})

test('writes the XML of the sitemaps protocol, escaped', () => {
  const xml = sitemapXml([
    { loc: 'https://example.com/a?b=1&c=2' },
    { loc: 'https://example.com/d', lastmod: new Date('2026-12-01T00:00:00Z') },
  ])

  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/)
  assert.match(
    xml,
    /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/,
  )
  assert.match(xml, /<loc>https:\/\/example\.com\/a\?b=1&amp;c=2<\/loc>/)
  assert.match(
    xml,
    /<url><loc>https:\/\/example\.com\/d<\/loc><lastmod>2026-12-01T00:00:00\.000Z<\/lastmod><\/url>/,
  )
})
