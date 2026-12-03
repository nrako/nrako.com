import assert from 'node:assert/strict'
import { test } from 'node:test'

import { detailsAddress, detailsOf } from '../../src/lib/richLinkDetails.ts'

const did = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb'
const banner = `https://cdn.bsky.app/img/banner/plain/${did}/bafkreiaaaa`
const post = `at://${did}/app.bsky.feed.post/3maaaaaaaaaa2`
const document = `at://${did}/site.standard.document/3maaaaaaaaaa2`

test('what a card adds is asked of Bluesky’s AppView, or of Constellation for a document', () => {
  assert.equal(
    detailsAddress({ did }),
    `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=did%3Aplc%3Abbbbbbbbbbbbbbbbbbbbbbbb`,
  )
  assert.equal(
    detailsAddress({ post }),
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(post)}`,
  )
  assert.equal(
    detailsAddress({ document }),
    `https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinksCount?subject=${encodeURIComponent(document)}&source=site.standard.graph.recommend%3Adocument`,
  )
  // A card that adds nothing asks nothing
  assert.equal(detailsAddress({}), undefined)
})

test('a profile adds its banner, its description and its counts, as Bluesky writes them', () => {
  assert.deepEqual(
    detailsOf(
      { did },
      {
        did,
        handle: 'someone.example.com',
        description: '  Writes things\nand more things ',
        banner,
        followersCount: 30531,
        followsCount: 1167,
        postsCount: 1,
        labels: [],
      },
    ),
    {
      banner,
      description: 'Writes things\nand more things',
      counts: [
        { value: '30.5K', noun: 'followers' },
        { value: '1.1K', noun: 'following' },
        { value: '1', noun: 'post' },
      ],
    },
  )
})

test('a profile adds nothing of what it does not say, nor an image of another host', () => {
  assert.deepEqual(
    detailsOf(
      { did },
      { banner: 'https://example.com/banner.png', followersCount: -1 },
    ),
    { banner: undefined, description: undefined, counts: [] },
  )
  assert.deepEqual(detailsOf({ did }, 'not a profile'), {})
})

test('an account shown to signed-in accounts only adds nothing', () => {
  assert.deepEqual(
    detailsOf(
      { did },
      { banner, followersCount: 3, labels: [{ val: '!no-unauthenticated' }] },
    ),
    {},
  )
})

test('a post adds the counts that are not zero, as Bluesky writes them', () => {
  assert.deepEqual(
    detailsOf(
      { post },
      {
        posts: [
          {
            uri: post,
            author: { did, labels: [] },
            likeCount: 1220912,
            replyCount: 1,
            repostCount: 0,
          },
        ],
      },
    ),
    {
      counts: [
        { value: '1.2M', noun: 'likes' },
        { value: '1', noun: 'reply' },
      ],
    },
  )
})

test('a post adds nothing once gone, or kept from who is not signed in', () => {
  assert.deepEqual(detailsOf({ post }, { posts: [] }), {})
  assert.deepEqual(
    detailsOf(
      { post },
      {
        posts: [
          {
            uri: post,
            author: { did, labels: [{ val: '!no-unauthenticated' }] },
            likeCount: 3,
          },
        ],
      },
    ),
    {},
  )
  assert.deepEqual(detailsOf({ post }, null), {})
})

test('a document adds its recommendations, as Constellation counts them, when it has any', () => {
  assert.deepEqual(detailsOf({ document }, { total: 30 }), {
    recommendations: { value: '30', noun: 'recommendations' },
  })
  assert.deepEqual(detailsOf({ document }, { total: 1 }), {
    recommendations: { value: '1', noun: 'recommendation' },
  })
  assert.deepEqual(detailsOf({ document }, { total: 0 }), {
    recommendations: undefined,
  })
  assert.deepEqual(detailsOf({ document }, { total: 'many' }), {
    recommendations: undefined,
  })
})
