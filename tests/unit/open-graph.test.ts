import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Post } from '../../src/lib/blogData.ts'
import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import { openGraphProperties, postArticle } from '../../src/lib/openGraph.ts'

function commit(shortSha: string, date: string): CommitInfo {
  return {
    sha: shortSha === 'draft' ? 'draft' : shortSha.padEnd(40, '0'),
    shortSha,
    message: 'A change',
    date,
    author: 'Someone',
    verified: false,
  }
}

const created = commit('aaaaaaa', '2026-01-04T22:00:00+01:00')
const edited = commit('bbbbbbb', '2026-02-02T10:00:00+01:00')
const editedAgain = commit('ccccccc', '2026-03-03T10:00:00+01:00')

function post(
  versions: CommitInfo[],
  tags?: string[],
): Pick<Post, 'frontmatter' | 'versions'> {
  return { frontmatter: { date: '2026-01-05', tags }, versions }
}

test('a post never edited was published on the day it says, and not modified', () => {
  assert.deepEqual(postArticle(post([created], ['MyST', 'Bluesky'])), {
    published: '2026-01-05T00:00:00.000Z',
    modified: undefined,
    tags: ['MyST', 'Bluesky'],
  })
})

test('an edited post was modified when its latest version was committed', () => {
  assert.deepEqual(postArticle(post([editedAgain, edited, created])), {
    published: '2026-01-05T00:00:00.000Z',
    modified: '2026-03-03T09:00:00.000Z',
    tags: [],
  })
})

test("a version's page says when that version was committed", () => {
  const versions = [editedAgain, edited, created]

  assert.equal(
    postArticle(post(versions), 'bbbbbbb').modified,
    '2026-02-02T09:00:00.000Z',
  )
  // The oldest is the post as it was posted
  assert.equal(postArticle(post(versions), 'aaaaaaa').modified, undefined)
})

test('a post without a date says no time', () => {
  assert.deepEqual(postArticle({ frontmatter: {}, versions: [created] }), {
    published: undefined,
    modified: undefined,
    tags: [],
  })
})

test('a page is a website, named by its title, the site and its address', () => {
  assert.deepEqual(
    openGraphProperties({
      title: 'Posts',
      description: 'All posts',
      url: 'https://nrako.com/posts',
    }),
    [
      ['og:title', 'Posts'],
      ['og:description', 'All posts'],
      ['og:type', 'website'],
      ['og:url', 'https://nrako.com/posts'],
      ['og:site_name', 'nrako'],
    ],
  )
})

test('a page served at any address declares none', () => {
  const properties = openGraphProperties({
    title: 'Page not found',
    description: 'Page not found',
  })
  assert.equal(
    properties.find(([property]) => property === 'og:url'),
    undefined,
  )
})

test('a post is an article, with its dates and its tags', () => {
  assert.deepEqual(
    openGraphProperties({
      title: 'A post',
      description: 'About something',
      url: 'https://nrako.com/posts/a-post',
      article: {
        published: '2026-01-05T00:00:00.000Z',
        modified: '2026-03-03T09:00:00.000Z',
        tags: ['MyST', 'Bluesky'],
      },
    }),
    [
      ['og:title', 'A post'],
      ['og:description', 'About something'],
      ['og:type', 'article'],
      ['og:url', 'https://nrako.com/posts/a-post'],
      ['og:site_name', 'nrako'],
      ['article:published_time', '2026-01-05T00:00:00.000Z'],
      ['article:modified_time', '2026-03-03T09:00:00.000Z'],
      ['article:tag', 'MyST'],
      ['article:tag', 'Bluesky'],
    ],
  )
})

test("a page with a card names its image and the image's text alternative", () => {
  assert.deepEqual(
    openGraphProperties({
      title: 'A post',
      description: 'What it is',
      url: 'https://nrako.com/posts/a-post',
      image: {
        url: 'https://nrako.com/posts/a-post/card.png',
        alt: 'Shapes of a post',
      },
    }),
    [
      ['og:title', 'A post'],
      ['og:description', 'What it is'],
      ['og:type', 'website'],
      ['og:url', 'https://nrako.com/posts/a-post'],
      ['og:image', 'https://nrako.com/posts/a-post/card.png'],
      ['og:image:alt', 'Shapes of a post'],
      ['og:site_name', 'nrako'],
    ],
  )
})
