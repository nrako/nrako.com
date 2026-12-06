import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { CARD_LIMIT, postCard } from '../../src/lib/postCard.ts'

const publicDir = mkdtempSync(join(tmpdir(), 'public-'))
mkdirSync(join(publicDir, 'posts'))
writeFileSync(join(publicDir, 'posts/card.png'), new Uint8Array([1, 2, 3]))
writeFileSync(join(publicDir, 'posts/card.svg'), '<svg/>')
writeFileSync(join(publicDir, 'large.jpg'), new Uint8Array(CARD_LIMIT + 1))
writeFileSync(join(publicDir, '..', 'outside.png'), new Uint8Array([1]))
after(() => {
  rmSync(publicDir, { recursive: true })
  rmSync(join(publicDir, '..', 'outside.png'))
})

const card = (thumbnail?: string | null, thumbnailAlt?: unknown) =>
  postCard(
    'a-post',
    { thumbnail, site: thumbnailAlt === undefined ? {} : { thumbnailAlt } },
    publicDir,
  )

test('a post without a thumbnail has no card', () => {
  assert.equal(card(), undefined)
  assert.equal(card(null), undefined)
})

test("a card is an image of the site's files, with its text alternative", () => {
  assert.deepEqual(card('/posts/card.png', ' Shapes of a post. '), {
    path: '/posts/card.png',
    alt: 'Shapes of a post.',
    mimeType: 'image/png',
    file: join(publicDir, 'posts/card.png'),
  })
})

test('a card that cannot be one fails, by the name of its post', () => {
  const fails = (pattern: RegExp, thumbnail: string, alt: unknown = 'An alt') =>
    assert.throws(() => card(thumbnail, alt), pattern)

  fails(/post "a-post" is a path of the site/, 'posts/card.png')
  fails(/is a path of the site/, 'https://example.com/card.png')
  fails(/is a path of the site/, '//example.com/card.png')
  fails(/PNG, a JPEG or a WebP/, '/posts/card.svg')
  assert.throws(() => card('/posts/card.png'), /needs its text alternative/)
  fails(/needs its text alternative/, '/posts/card.png', '  ')
  fails(/needs its text alternative/, '/posts/card.png', 3)
  fails(/not a file of the site/, '/posts/missing.png')
  fails(/outside the site's files/, '/../outside.png')
  fails(/more than the 1000000 a record takes/, '/large.jpg')
})
