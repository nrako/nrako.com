import assert from 'node:assert/strict'
import { test } from 'node:test'

import astroConfig from '../../astro.config.ts'
import { defaultOptions } from '../../src/lib/blogData.ts'
import processor, { withoutSiteKeys } from '../../src/lib/processor.ts'
import { SITE_URL } from '../../src/lib/site.ts'
import {
  accountUri,
  addDocumentUri,
  documentUri,
  newDocumentUri,
  newRecordKey,
  parseRecordUri,
  postAtTags,
  siteAtTags,
  recommendUrl,
} from '../../src/lib/standardSite.ts'

const { publicationUri } = defaultOptions
const { did } = parseRecordUri(publicationUri)
const uri = `at://${did}/site.standard.document/3aaaaaaaaaaaa`

const post = (site?: Record<string, unknown>, listed?: boolean) => ({
  slug: 'a-post',
  frontmatter: { title: 'A post', site, listed },
})

test('the publication is named by the DID of its account, and its key is a TID', () => {
  assert.match(
    publicationUri,
    /^at:\/\/did:plc:[a-z2-7]{24}\/site\.standard\.publication\/[2-7a-j][2-7a-z]{12}$/,
  )
  assert.equal(astroConfig.site, SITE_URL)
})

test('an address that names a handle is refused', () => {
  assert.throws(
    () => parseRecordUri('at://nrako.com/site.standard.document/3aaaaaaaaaaaa'),
    /by its account's DID/,
  )
})

test('a record key is a TID, and a later one sorts after', () => {
  const now = Date.now()
  const keys = [0, 1, 2].map((later) => newRecordKey(now + later))

  for (const key of keys) assert.match(key, /^[2-7a-j][2-7a-z]{12}$/)
  assert.deepEqual(keys.toSorted(), keys)
  // The specification's zero, and a known time: 2024-01-01T00:00:00Z
  assert.match(newRecordKey(0), /^22222222222/)
  assert.ok(newRecordKey(1704067200000).startsWith('3khu'))
})

test('a listed post declares the document its frontmatter names', () => {
  assert.equal(documentUri(post({ documentUri: uri }), publicationUri), uri)
  assert.equal(
    documentUri(post({ documentUri: uri }, true), publicationUri),
    uri,
  )
})

test('an unlisted post declares no document, nor does one that names none', () => {
  assert.equal(
    documentUri(post({ documentUri: uri }, false), publicationUri),
    undefined,
  )
  assert.equal(documentUri(post({}), publicationUri), undefined)
  assert.equal(documentUri(post(), publicationUri), undefined)
})

test('an address that is no document of the account fails', () => {
  for (const wrong of [
    'at://nrako.com/site.standard.document/3aaaaaaaaaaaa',
    'at://did:plc:another/site.standard.document/3aaaaaaaaaaaa',
    `at://${did}/app.bsky.feed.post/3aaaaaaaaaaaa`,
    `at://${did}/site.standard.document/a-post`,
    `${uri}/more`,
    12,
    null,
  ]) {
    assert.throws(
      () => documentUri(post({ documentUri: wrong }), publicationUri),
      /"site.documentUri" of post "a-post" is/,
    )
  }
})

test('every page names the account of the site, by its DID alone', () => {
  assert.equal(accountUri(publicationUri), `at://${did}`)
  assert.deepEqual(siteAtTags(publicationUri), [
    { name: 'at:me', content: `at://${did}` },
  ])
})

test('a post that has its document names it, then the records it stands without', () => {
  const bskyUri = `at://${did}/app.bsky.feed.post/3aaaaaaaaaaab`
  const author = { name: 'at:author', content: `at://${did}` }

  assert.deepEqual(postAtTags(post({ documentUri: uri }), publicationUri), [
    { name: 'at:canonical', content: uri },
    { name: 'at:alternate', content: publicationUri },
    author,
  ])
  assert.deepEqual(
    postAtTags(post({ documentUri: uri, bskyUri }), publicationUri),
    [
      { name: 'at:canonical', content: uri },
      { name: 'at:alternate', content: publicationUri },
      { name: 'at:alternate', content: bskyUri },
      author,
    ],
  )
})

test('a post without a document names its author and no record', () => {
  const bskyUri = `at://${did}/app.bsky.feed.post/3aaaaaaaaaaab`
  const author = [{ name: 'at:author', content: `at://${did}` }]

  assert.deepEqual(postAtTags(post(), publicationUri), author)
  assert.deepEqual(postAtTags(post({ bskyUri }), publicationUri), author)
  assert.deepEqual(
    postAtTags(post({ documentUri: uri, bskyUri }, false), publicationUri),
    author,
  )
})

test('a Bluesky post that is no address fails', () => {
  for (const bskyUri of [3, 'https://bsky.app/profile/a/post/b']) {
    assert.throws(
      () => postAtTags(post({ documentUri: uri, bskyUri }), publicationUri),
      /"site.bskyUri" of post "a-post" is not the address of a record/,
    )
  }
})

test('a new address is one a post can have', () => {
  const made = newDocumentUri(publicationUri)

  assert.equal(documentUri(post({ documentUri: made }), publicationUri), made)
})

const bsky = 'at://did:plc:fixture/app.bsky.feed.post/fixture'
const body = '---\n\nThe text.\n\nsite: is a word\n'

for (const [name, before, after] of [
  [
    'with no site key',
    `title: 'A post' # quoted\ndate: 2026-11-30\n`,
    `title: 'A post' # quoted\ndate: 2026-11-30\nsite:\n  documentUri: ${uri}\n`,
  ],
  [
    'that names its Bluesky post',
    `title: A post\nsite:\n  bskyUri: ${bsky}\n`,
    `title: A post\nsite:\n  bskyUri: ${bsky}\n  documentUri: ${uri}\n`,
  ],
  [
    'whose site key is not the last',
    `title: A post\nsite:\n    # a comment\n    bskyUri: ${bsky}\n\nlisted: true\ntags: ["a",   b]\n`,
    `title: A post\nsite:\n    # a comment\n    bskyUri: ${bsky}\n    documentUri: ${uri}\n\nlisted: true\ntags: ["a",   b]\n`,
  ],
  [
    'whose site key is empty',
    `title: A post\nsite:\ndate: 2026-11-30\n`,
    `title: A post\nsite:\n  documentUri: ${uri}\ndate: 2026-11-30\n`,
  ],
]) {
  test(`a post ${name} is given its document and no other change`, async () => {
    const text = `---\n${before}${body}`
    const added = addDocumentUri(text, uri)

    assert.equal(added, `---\n${after}${body}`)
    // No version of it, and no draft
    assert.equal(withoutSiteKeys(added), withoutSiteKeys(text))

    const { frontmatter, messages } = await processor(added, defaultOptions)
    assert.equal(frontmatter.site?.documentUri, uri)
    assert.deepEqual(messages, {})
  })
}

test('a post that has its document is left as it is', () => {
  const text = `---\ntitle: A post\nsite:\n  documentUri: ${uri}\n${body}`

  assert.throws(() => addDocumentUri(text, uri), /already has/)
})

test('a post whose frontmatter takes no line is refused', () => {
  for (const site of ['site: { bskyUri: a }\n', '"site":\n  bskyUri: a\n']) {
    assert.throws(
      () => addDocumentUri(`---\ntitle: A post\n${site}${body}`, uri),
      /write "site.documentUri" by hand/,
    )
  }
  for (const text of ['The text.\n', '---\ntitle: [\n---\n']) {
    assert.throws(() => addDocumentUri(text, uri), /no frontmatter/)
  }
})

test('a document is recommended on its page in Standard Reader', () => {
  assert.equal(
    recommendUrl('at://did:plc:abc/site.standard.document/3n3megwhs3sk4'),
    'https://standard-reader.app/a/did:plc:abc/3n3megwhs3sk4',
  )
  assert.throws(() => recommendUrl('https://example.com/'))
})
