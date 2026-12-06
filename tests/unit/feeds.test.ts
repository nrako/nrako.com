import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  defaultOptions,
  getListedPosts,
  type Post,
} from '../../src/lib/blogData.ts'
import { buildFeed, feedContent, FEEDS } from '../../src/lib/feeds.ts'
import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import processor from '../../src/lib/processor.ts'

const origin = 'https://example.com'
const address = `${origin}/posts/a-post`

// Without versioning, no post's history is read from git
const fixtures = {
  ...defaultOptions,
  contentDir: fileURLToPath(new URL('../fixtures/posts', import.meta.url)),
  versioning: undefined,
}

function post(fields: Partial<Post> = {}): Post {
  return {
    slug: 'a-post',
    frontmatter: { title: 'A post', date: '2026-11-30' },
    content: '<p>Some text.</p>',
    messages: {},
    snippets: [],
    tableOfContents: [],
    readingTimeMinutes: 1,
    ...fields,
  }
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

function json(posts: Post[]) {
  return JSON.parse(FEEDS.json.write(buildFeed(posts, defaultOptions, origin)))
}

test('a post is identified by its address, in every feed', () => {
  const feed = buildFeed([post()], defaultOptions, origin)

  assert.equal(json([post()]).items[0].id, address)
  assert.match(FEEDS.rss.write(feed), new RegExp(`<guid>${address}</guid>`))
  assert.match(
    FEEDS.atom.write(feed),
    new RegExp(`<entry>[^]*<id>${address}</id>`),
  )
})

test('the feed names its author, which Atom requires', () => {
  const feed = buildFeed([post()], defaultOptions, origin)

  assert.match(
    FEEDS.atom.write(feed),
    /<author>\s*<name>nrako<\/name>\s*<uri>https:\/\/example\.com\/?<\/uri>\s*<\/author>/,
  )
  assert.deepEqual(json([post()]).authors, [{ name: 'nrako', url: origin }])
})

test("a post names its authors: its own, or else the feed's", () => {
  const written = post({
    frontmatter: {
      title: 'A post',
      date: '2026-11-30',
      authors: [
        { name: 'Someone', url: 'https://example.org' },
        { name: 'Someone else' },
      ],
    },
  })

  assert.deepEqual(json([written]).items[0].authors, [
    { name: 'Someone', url: 'https://example.org' },
    { name: 'Someone else' },
  ])
  assert.doesNotMatch(
    FEEDS.atom.write(buildFeed([written], defaultOptions, origin)),
    /<entry>[^]*<name>nrako<\/name>/,
  )

  // A reader may not look past the entry for the feed's author
  const feed = buildFeed([post()], defaultOptions, origin)
  assert.deepEqual(json([post()]).items[0].authors, [
    { name: 'nrako', url: origin },
  ])
  assert.match(
    FEEDS.atom.write(feed),
    /<entry>[^]*<author>\s*<name>nrako<\/name>\s*<uri>https:\/\/example\.com\/?<\/uri>\s*<\/author>/,
  )
  // RSS names an author by an email address, and the feed has none to give
  assert.doesNotMatch(FEEDS.rss.write(feed), /<author>|<dc:creator>/)
})

test('the JSON feed is of version 1.1, and says its language', () => {
  const written = post({
    frontmatter: {
      title: 'A post',
      description: 'What it is about.',
      date: '2026-11-30',
    },
  })
  const feed = json([written])

  // The version comes first
  assert.deepEqual(Object.keys(feed), [
    'version',
    'title',
    'home_page_url',
    'feed_url',
    'description',
    'language',
    'authors',
    'items',
  ])
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1')
  assert.equal(feed.language, 'en')
  assert.equal(feed.home_page_url, `${origin}/posts`)
  assert.equal(feed.feed_url, `${origin}/feed/json`)
  assert.deepEqual(feed.items, [
    {
      id: address,
      url: address,
      title: 'A post',
      summary: 'What it is about.',
      content_html: '<p>Some text.</p>',
      date_published: '2026-11-30T00:00:00.000Z',
      date_modified: '2026-11-30T00:00:00.000Z',
      authors: [{ name: 'nrako', url: origin }],
    },
  ])
  assert.equal(FEEDS.json.contentType, 'application/feed+json')
})

test('the rights run to the year of the build', () => {
  const { rights } =
    /<rights>(?<rights>[^<]*)<\/rights>/.exec(
      FEEDS.atom.write(buildFeed([post()], defaultOptions, origin)),
    )?.groups ?? {}

  assert.equal(
    rights,
    `Copyright 2024–${new Date().getFullYear()} nrako. All rights reserved.`,
  )
})

test('a post never edited is modified the day it was posted', () => {
  const [item] = json([
    post({ versions: [version('aaaaaaa', '2026-11-29T10:00:00+01:00')] }),
  ]).items

  assert.equal(item.date_published, '2026-11-30T00:00:00.000Z')
  assert.equal(item.date_modified, '2026-11-30T00:00:00.000Z')
})

test('a post edited is modified when its latest version was made', () => {
  const edited = post({
    versions: [
      version('bbbbbbb', '2026-12-02T10:00:00+01:00'),
      version('aaaaaaa', '2026-11-29T10:00:00+01:00'),
    ],
  })
  const feed = buildFeed(
    [post({ slug: 'another' }), edited],
    defaultOptions,
    origin,
  )
  const [, item] = JSON.parse(FEEDS.json.write(feed)).items

  assert.equal(item.date_published, '2026-11-30T00:00:00.000Z')
  assert.equal(item.date_modified, '2026-12-02T09:00:00.000Z')
  // What a reader of RSS is told: when it was published
  assert.match(
    FEEDS.rss.write(feed),
    /<pubDate>Mon, 30 Nov 2026 00:00:00 GMT<\/pubDate>/,
  )
  // The feed is as recent as its latest post
  assert.match(
    FEEDS.atom.write(feed),
    /<updated>2026-12-02T09:00:00\.000Z<\/updated>\s*<generator>/,
  )
})

test('an edit dated before the post is posted does not predate it', () => {
  const [item] = json([
    post({
      versions: [
        version('bbbbbbb', '2026-11-29T12:00:00+01:00'),
        version('aaaaaaa', '2026-11-28T10:00:00+01:00'),
      ],
    }),
  ]).items

  assert.equal(item.date_modified, '2026-11-30T00:00:00.000Z')
})

test('every address of the content is absolute', () => {
  const content = feedContent(
    '<p><a href="#a-section">A section</a>, <a href="/posts/other">a post</a>, ' +
      '<a href="https://example.org/page#:~:text=some%20words">a page</a>' +
      '<img src="/samples/figure.svg" alt="A figure"></p>' +
      '<blockquote cite="/posts/other"><p>Words.</p></blockquote>',
    address,
  )

  assert.match(content, new RegExp(`href="${address}#a-section"`))
  assert.match(content, new RegExp(`href="${origin}/posts/other"`))
  assert.match(
    content,
    /href="https:\/\/example\.org\/page#:~:text=some%20words"/,
  )
  assert.match(content, new RegExp(`src="${origin}/samples/figure.svg"`))
  assert.match(content, new RegExp(`cite="${origin}/posts/other"`))
})

test('a heading has no anchor of its own', () => {
  const content = feedContent(
    '<h2 id="a-section">A section<a aria-hidden="true" tabindex="-1" href="#a-section"><span class="anchorsign" aria-hidden="true"></span></a></h2>',
    address,
  )

  assert.equal(content, '<h2 id="a-section">A section</h2>')
})

test('the fixture post keeps its text, and its snippets their sources', async () => {
  const posts = await getListedPosts(fixtures)
  const fixture = posts.find(({ slug }) => slug === 'fixture-post')
  assert.ok(fixture)
  const content = feedContent(fixture.content, address)

  // The page has the demos, with their styles and scripts
  assert.match(fixture.content, /class="snippet-demo/)
  assert.match(fixture.content, /<script/)

  assert.match(fixture.content, /anchorsign/)

  assert.doesNotMatch(
    content,
    /snippet-demo|anchorsign|<script|<style|<svg|<input/,
  )
  assert.match(content, /class="snippet-source"/)
  assert.match(content, /A fixture snippet/)
  // No address is left for a reader to resolve
  assert.doesNotMatch(content, /(href|src|cite)="(?!https?:\/\/)/)
})

test('a line says where a demo runs, in its place, and leads to its page', async () => {
  const posts = await getListedPosts(fixtures)
  const fixture = posts.find(({ slug }) => slug === 'fixture-post')
  assert.ok(fixture)
  const { label } = fixture.snippets[0]
  const snippet = `${origin}/posts/fixture-post/snippets/${label}`
  const content = feedContent(fixture.content, `${origin}/posts/fixture-post`)

  assert.ok(
    content.includes(
      `</figcaption><p><em>The demo runs on the site: <a href="${snippet}">see it</a>` +
        ` or <a href="${snippet}?source">edit its sources</a>.</em></p><div class="snippet-sources`,
    ),
    content,
  )
  assert.doesNotMatch(content, /snippet-alone|Edit its sources/)
})

test('a script alone is no demo to see', async () => {
  const posts = await getListedPosts(fixtures)
  const fixture = posts.find(({ slug }) => slug === 'fixture-post')
  assert.ok(fixture)
  const content = feedContent(fixture.content, `${origin}/posts/fixture-post`)

  assert.ok(
    content.includes(
      `The script runs on the site: <a href="${origin}/posts/fixture-post/snippets/ex-console">see it</a>`,
    ),
  )
})

test('a demo without a page of its own is seen in the post', async () => {
  const { html } = await processor(
    ':::{snippet} A caption\n\n```html\n<p>The demo.</p>\n```\n:::\n',
    { ...defaultOptions, address: '/posts/a-post' },
  )
  const content = feedContent(html, address)

  assert.ok(
    content.includes(
      `<p><em>The demo runs on the site: <a href="${address}#example-a-caption">see it in the post</a>.</em></p>`,
    ),
    content,
  )
})
