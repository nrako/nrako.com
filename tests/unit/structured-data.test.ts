import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Post } from '../../src/lib/blogData.ts'
import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import {
  blueskyProfile,
  jsonLd,
  postStructuredData,
  siteStructuredData,
} from '../../src/lib/structuredData.ts'

const site = 'https://example.com'
const publicationUri =
  'at://did:plc:abc123/site.standard.publication/3n3mecc77limm'

type Graph = { '@graph': Record<string, unknown>[] }

function post(
  fields: Partial<Pick<Post, 'frontmatter' | 'versions' | 'card'>> = {},
): Pick<Post, 'slug' | 'frontmatter' | 'versions' | 'card'> {
  return {
    slug: 'a-post',
    frontmatter: {
      title: 'A post',
      description: 'What it says',
      date: '2026-11-30',
      tags: ['Open Web'],
    },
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

function article(data: Graph) {
  return data['@graph'].find((thing) => thing['@type'] === 'BlogPosting')
}

test("the author's Bluesky profile is named by the account's DID", () => {
  assert.equal(
    blueskyProfile(publicationUri),
    'https://bsky.app/profile/did:plc:abc123',
  )
})

test('the homepage says the site and its author, whose profile is Bluesky', () => {
  const graph = (siteStructuredData(site, publicationUri) as Graph)['@graph']

  assert.deepEqual(
    graph.map((thing) => thing['@type']),
    ['WebSite', 'Person'],
  )
  assert.deepEqual(graph[0].author, { '@id': 'https://example.com/#person' })
  assert.equal(graph[1]['@id'], 'https://example.com/#person')
  assert.deepEqual(graph[1].sameAs, ['https://bsky.app/profile/did:plc:abc123'])
})

test('a post is a BlogPosting at its address, by the site author', () => {
  const posting = article(
    postStructuredData(post(), site, publicationUri) as Graph,
  )

  assert.equal(posting?.url, 'https://example.com/posts/a-post')
  assert.equal(posting?.headline, 'A post')
  assert.equal(posting?.description, 'What it says')
  assert.equal(posting?.datePublished, '2026-11-30T00:00:00.000Z')
  assert.equal(posting?.dateModified, undefined)
  assert.deepEqual(posting?.keywords, ['Open Web'])
  assert.equal(posting?.image, undefined)
  assert.deepEqual(posting?.author, { '@id': 'https://example.com/#person' })
})

test('an edited post says when, and a post with a card says its image', () => {
  const posting = article(
    postStructuredData(
      post({
        versions: [
          version('bbbbbbb', '2026-12-05T10:00:00+01:00'),
          version('aaaaaaa', '2026-11-30T10:00:00+01:00'),
        ],
        card: { path: '/posts/a-post/card.png', alt: 'A card' },
      }),
      site,
      publicationUri,
    ) as Graph,
  )

  assert.equal(posting?.dateModified, '2026-12-05T09:00:00.000Z')
  assert.equal(posting?.image, 'https://example.com/posts/a-post/card.png')
})

test("a post's own authors are its authors", () => {
  const posting = article(
    postStructuredData(
      post({
        frontmatter: {
          title: 'A post',
          authors: [{ name: 'Acme', url: 'https://acme.example' }],
        },
      }),
      site,
      publicationUri,
    ) as Graph,
  )

  assert.deepEqual(posting?.author, [
    { '@type': 'Person', name: 'Acme', url: 'https://acme.example' },
  ])
})

test('the JSON cannot end its script', () => {
  const text = jsonLd({ headline: '</script><script>alert(1)</script>' })

  assert.doesNotMatch(text, /</)
  assert.equal(JSON.parse(text).headline, '</script><script>alert(1)</script>')
})
