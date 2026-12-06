import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { deployedSite, recordReader, signIn } from '../../src/lib/atproto.ts'
import {
  defaultOptions,
  getListedPosts,
  type Post,
} from '../../src/lib/blogData.ts'
import {
  documentRecord,
  publicationRecord,
  withoutHtml,
  type RecordValue,
} from '../../src/lib/standardSiteRecords.ts'
import {
  applyChanges,
  blobCid,
  describeChange,
  planSync,
  publishedPosts,
  type RecordReader,
  type RecordWriter,
  type RepositoryRecord,
} from '../../src/lib/standardSiteSync.ts'

const did = 'did:plc:fixture'
const url = 'https://example.com'
const publicationUri = `at://${did}/site.standard.publication/3pppppppppppp`
const documentAt = (key: string) => `at://${did}/site.standard.document/${key}`
const uri = documentAt('3aaaaaaaaaaaa')
const bskyUri = `at://${did}/app.bsky.feed.post/3cccccccccccc`
const icon = new Uint8Array([1, 2, 3])
const publication = { url, name: 'A name', description: 'A description' }

function post(
  frontmatter: Post['frontmatter'] = {},
  fields: Partial<Post> = {},
): Post {
  return {
    slug: 'a-post',
    frontmatter: {
      title: 'A post',
      date: '2026-11-30',
      site: { documentUri: uri },
      ...frontmatter,
    },
    content: '<p>Some text.</p>',
    messages: {},
    snippets: [],
    tableOfContents: [],
    readingTimeMinutes: 1,
    ...fields,
  }
}

const version = (shortSha: string, date: string) => ({
  sha: shortSha.repeat(6),
  shortSha,
  message: '',
  date,
  author: 'Someone',
  verified: false,
})

/** A repository in memory, which counts its writes, and the site deployed */
function world(posts: Post[]) {
  const records = new Map<string, RepositoryRecord>()
  const writes: string[] = []
  let count = 0
  const set = (at: string, value: Record<string, unknown>) =>
    records.set(at, { uri: at, cid: `cid-${(count += 1)}`, value })

  const reader: RecordReader = {
    get: async (at) => records.get(at),
    list: async (account, collection) =>
      [...records.values()].filter((record) =>
        record.uri.startsWith(`at://${account}/${collection}/`),
      ),
  }
  const expect = (at: string, current: string | null) =>
    assert.equal(records.get(at)?.cid ?? null, current)
  const writer: RecordWriter = {
    async uploadBlob(bytes, mimeType) {
      writes.push('upload')
      return {
        $type: 'blob',
        ref: { $link: blobCid(bytes) },
        mimeType,
        size: bytes.length,
      }
    },
    async put(at, value, current) {
      expect(at, current)
      writes.push(`put ${at}`)
      set(at, JSON.parse(JSON.stringify(value)))
    },
    async delete(at, current) {
      expect(at, current)
      writes.push(`delete ${at}`)
      records.delete(at)
    },
  }

  const pages = new Map([
    ['/.well-known/site.standard.publication', publicationUri],
  ])
  const deploy = (deployed: Post[]) => {
    for (const { slug, frontmatter } of deployed) {
      pages.set(
        `/posts/${slug}`,
        `<html><head><link rel="site.standard.document" href="${frontmatter.site?.documentUri}"></head><body></body></html>`,
      )
    }
  }
  deploy(posts)
  const fetchDeployed = async (path: string) => {
    const page = pages.get(path)
    return { status: page === undefined ? 404 : 200, body: page ?? '' }
  }

  const plan = (listed = posts) =>
    planSync(
      { publicationUri, publication, icon, posts: listed },
      reader,
      fetchDeployed,
    )
  const sync = async (listed = posts) => {
    const planned = await plan(listed)
    writes.length = 0
    await applyChanges(planned.changes, planned.blobs, writer)
    return planned
  }
  return { records, set, writes, writer, pages, deploy, plan, sync }
}

const kinds = ({ changes }: Awaited<ReturnType<typeof planSync>>) =>
  changes.map((change) => `${change.kind} ${change.uri}`)

// The records

const recordOf = (written: Post, ref?: { uri: string; cid: string }) =>
  documentRecord(written, { publicationUri, url, bskyPostRef: ref })

test("a post's record says what its feed entry says, and nothing else", () => {
  const ref = { uri: bskyUri, cid: 'a-cid' }
  const written = post({ description: 'What it is.', tags: ['One', 'Two'] })

  assert.deepEqual(recordOf(written, ref), {
    $type: 'site.standard.document',
    site: publicationUri,
    path: '/posts/a-post',
    title: 'A post',
    description: 'What it is.',
    tags: ['One', 'Two'],
    publishedAt: '2026-11-30T00:00:00.000Z',
    bskyPostRef: ref,
    content: {
      $type: 'at.markpub.markdown',
      flavor: 'gfm',
      text: { $type: 'at.markpub.text', markdown: 'Some text.\n' },
    },
    textContent: 'Some text.',
  })
})

test('what a post does not have is left out of its record', () => {
  assert.deepEqual(Object.keys(recordOf(post())), [
    '$type',
    'site',
    'path',
    'title',
    'publishedAt',
    'content',
    'textContent',
  ])
})

test('a post edited says when, by its header, and never before it was posted', () => {
  const edited = (date: string) =>
    recordOf(
      post(
        {},
        {
          versions: [
            version('bbbbbbb', date),
            version('aaaaaaa', '2026-11-28T10:00:00+01:00'),
          ],
        },
      ),
    ).updatedAt

  assert.equal(edited('2026-12-02T10:00:00+01:00'), '2026-12-02T09:00:00.000Z')
  assert.equal(edited('2026-11-29T10:00:00+01:00'), '2026-11-30T00:00:00.000Z')
  const { updatedAt } = recordOf(
    post({}, { versions: [version('aaaaaaa', '2026-12-28T10:00:00+01:00')] }),
  )
  assert.equal(updatedAt, undefined)
})

test('the text has a paragraph by block, code its lines, and no demo', () => {
  const content =
    '<h2>A <em>title</em><a aria-hidden="true">#</a></h2><p>One\ntwo.</p>' +
    '<div class="snippet-demo"><p>The demo</p></div>' +
    '<pre><code>a = 1\n  b = 2\n</code></pre><ul><li>An item</li></ul>'

  assert.equal(
    recordOf(post({}, { content })).textContent,
    'A title\n\nOne two.\n\n' +
      'The demo runs on the site: see it in the post.\n\n' +
      'a = 1\n  b = 2\n\nAn item',
  )
})

test('a fixture post keeps the sources of its snippets and no markup', async () => {
  const posts = await getListedPosts({
    ...defaultOptions,
    contentDir: fileURLToPath(new URL('../fixtures/posts', import.meta.url)),
    versioning: undefined,
  })
  const fixture = posts.find(({ slug }) => slug === 'fixture-post')
  assert.ok(fixture)
  const text = String(recordOf(fixture).textContent)

  assert.match(text, /A post shows its date and its reading time\./)
  assert.doesNotMatch(text, /anchorsign|snippet-demo|shiki/)
})

test('a post a record cannot be made of fails', () => {
  assert.throws(
    () => recordOf(post({ date: undefined })),
    /date of post "a-post"/,
  )
  assert.throws(
    () => recordOf(post({ title: 'a'.repeat(501) })),
    /title of post "a-post" is too long/,
  )
  assert.throws(
    () => recordOf(post({ tags: ['a'.repeat(129)] })),
    /is too long/,
  )
})

test('a text that holds raw HTML fails, by the name of its post', () => {
  const name = 'The text of post "a-post"'

  for (const html of ['<b>', '<!-- -->']) {
    assert.throws(
      () => withoutHtml(name, `Some text, ${html} in it.`),
      new Error(`${name} holds raw HTML in its record: ${html}`),
    )
  }
  const text = 'Some `<b>`, \\<b> and <https://example.com>.'
  assert.equal(withoutHtml(name, text), text)
})

test('a text too long for a record fails the sync, by the name of its post', async () => {
  // The record holds the text twice
  const long = (characters: number) =>
    post({}, { content: `<p>${'a'.repeat(characters)}</p>` })

  assert.ok(recordOf(long(499_000)))
  await assert.rejects(
    world([long(500_000)]).plan(),
    /^Error: The text of post "a-post" is too long for its record/,
  )
})

test('the publication has an icon its lexicon takes, and nothing optional else', () => {
  const file = readFileSync(
    new URL('../../standard-site/icon.png', import.meta.url),
  )
  assert.equal(file.toString('latin1', 1, 4), 'PNG')
  assert.ok(file.length <= 1_000_000)
  assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [512, 512])

  const blob = {
    $type: 'blob' as const,
    ref: { $link: blobCid(file) },
    mimeType: 'image/png',
    size: file.length,
  }
  assert.deepEqual(publicationRecord({ ...publication, icon: blob }), {
    $type: 'site.standard.publication',
    ...publication,
    icon: blob,
  })
})

test('the CID of a blob is that of its bytes', () => {
  // Of no byte, as IPFS names it
  assert.equal(
    blobCid(new Uint8Array()),
    'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
  )
})

// The plan and its writing

test('a first run writes the publication, then the document', async () => {
  const site = world([post()])
  await site.sync()

  assert.deepEqual(site.writes, [
    'upload',
    `put ${publicationUri}`,
    `put ${uri}`,
  ])
  assert.deepEqual(site.records.get(uri)?.value, recordOf(post()))
})

test('a second run has nothing to change and writes nothing', async () => {
  const site = world([post()])
  await site.sync()
  // A record's fields come in the order the server keeps them
  const { value } = site.records.get(uri)!
  site.set(uri, Object.fromEntries(Object.entries(value).toReversed()))
  const plan = await site.sync()

  assert.deepEqual(
    { ...plan, blobs: undefined },
    { changes: [], refused: [], withoutUri: [], blobs: undefined },
  )
  assert.deepEqual(site.writes, [])
})

test('planning writes nothing', async () => {
  const site = world([post()])
  await site.plan()

  assert.deepEqual(site.writes, [])
  assert.equal(site.records.size, 0)
})

test('an edit updates the same record', async () => {
  const site = world([post()])
  await site.sync()
  const edited = post(
    {},
    {
      content: '<p>Other text.</p>',
      versions: [
        version('bbbbbbb', '2026-12-02T10:00:00Z'),
        version('aaaaaaa', '2026-11-30T10:00:00Z'),
      ],
    },
  )
  await site.sync([edited])

  assert.deepEqual(site.writes, [`put ${uri}`])
  const { value } = site.records.get(uri)!
  assert.equal(value.updatedAt, '2026-12-02T10:00:00.000Z')
  assert.equal(value.textContent, 'Other text.')
})

test('naming the Bluesky post adds it with its CID', async () => {
  const site = world([post()])
  await site.sync()
  site.set(bskyUri, { text: 'A post' })
  const named = post({ site: { documentUri: uri, bskyUri } })
  await site.sync([named])

  assert.deepEqual(site.records.get(uri)?.value.bskyPostRef, {
    uri: bskyUri,
    cid: site.records.get(bskyUri)?.cid,
  })
})

test("a post's card is the cover of its record, uploaded once", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'card-'))
  const file = join(dir, 'card.png')
  const withCard = () =>
    post(
      {},
      {
        card: { path: '/card.png', alt: 'A card', mimeType: 'image/png', file },
      },
    )
  try {
    writeFileSync(file, new Uint8Array([4, 5, 6]))
    const site = world([withCard()])
    await site.sync()

    assert.deepEqual(site.writes, [
      'upload',
      `put ${publicationUri}`,
      'upload',
      `put ${uri}`,
    ])
    assert.deepEqual(site.records.get(uri)?.value.coverImage, {
      $type: 'blob',
      ref: { $link: blobCid(new Uint8Array([4, 5, 6])) },
      mimeType: 'image/png',
      size: 3,
    })

    // The same card is not uploaded again; another one is
    await site.sync([withCard()])
    assert.deepEqual(site.writes, [])
    writeFileSync(file, new Uint8Array([7, 8]))
    await site.sync([withCard()])
    assert.deepEqual(site.writes, ['upload', `put ${uri}`])

    // A card taken out is taken out of the record
    await site.sync([post()])
    assert.deepEqual(site.writes, [`put ${uri}`])
    assert.equal(site.records.get(uri)?.value.coverImage, undefined)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a Bluesky post that does not exist fails', async () => {
  const site = world([post({ site: { documentUri: uri, bskyUri } })])

  await assert.rejects(site.plan(), /does not exist/)
})

test('a post renamed keeps its record, with the new path', async () => {
  const site = world([post()])
  await site.sync()
  const renamed = post({}, { slug: 'another-name' })
  // Not before it is deployed, and its record is not deleted meanwhile
  const early = await site.sync([renamed])
  assert.deepEqual([early.changes.length, early.refused.length], [0, 1])

  site.deploy([renamed])
  await site.sync([renamed])
  assert.deepEqual(site.writes, [`put ${uri}`])
  assert.equal(site.records.get(uri)?.value.path, '/posts/another-name')
})

test('the document of a post no longer listed is deleted, then made again', async () => {
  const site = world([post()])
  await site.sync()
  assert.deepEqual(kinds(await site.sync([])), [`delete ${uri}`])
  assert.ok(!site.records.has(uri))

  assert.deepEqual(kinds(await site.sync()), [`create ${uri}`])
})

test('an unlisted post has no record planned', async () => {
  const { changes } = await world([post({ listed: false })]).plan()

  assert.deepEqual(
    changes.map((change) => change.uri),
    [publicationUri],
  )
})

test('the documents of another publication are left alone', async () => {
  const site = world([])
  await site.sync()
  site.set(documentAt('3zzzzzzzzzzzz'), {
    $type: 'site.standard.document',
    site: `at://${did}/site.standard.publication/3oooooooooooo`,
  })

  assert.deepEqual((await site.plan()).changes, [])
})

test('a post with no document URI is said to have no record', async () => {
  const plan = await world([post({ site: {} })]).plan()

  assert.deepEqual(plan.withoutUri, ['a-post'])
  assert.deepEqual(kinds(plan), [`create ${publicationUri}`])
})

test('two posts with one document URI fail', async () => {
  const site = world([post(), post({}, { slug: 'another' })])

  await assert.rejects(site.plan(), /have the same "site.documentUri"/)
})

for (const [name, page] of [
  ['answers 404', undefined],
  ['declares none', '<html><head></head><body></body></html>'],
  [
    'declares another',
    `<html><head><link rel="site.standard.document" href="${documentAt('3bbbbbbbbbbbb')}"></head></html>`,
  ],
  [
    'shows the link in its text',
    `<html><head></head><body><link rel="site.standard.document" href="${uri}"></body></html>`,
  ],
] as const) {
  test(`the document of a post whose page ${name} is refused`, async () => {
    const site = world([post()])
    if (page === undefined) site.pages.delete('/posts/a-post')
    else site.pages.set('/posts/a-post', page)
    const { refused } = await site.sync()

    assert.deepEqual(
      refused.map(({ change }) => change.uri),
      [uri],
    )
    assert.match(refused[0].reason, /the deployed page \/posts\/a-post/)
    assert.ok(!site.records.has(uri))
    assert.ok(site.records.has(publicationUri))
  })
}

test('nothing is created while the site does not name the publication', async () => {
  const site = world([post()])
  site.pages.set('/.well-known/site.standard.publication', 'another')
  const plan = await site.sync()

  assert.equal(plan.refused.length, 2)
  assert.deepEqual(site.writes, [])
})

test('an icon the server takes as another fails before the record', async () => {
  const site = world([])
  const { changes, blobs } = await site.plan()
  const writer = {
    ...site.writer,
    uploadBlob: async () => ({
      $type: 'blob' as const,
      ref: { $link: 'another' },
      mimeType: 'image/png',
      size: 3,
    }),
  }

  await assert.rejects(applyChanges(changes, blobs, writer), /not the one/)
  assert.equal(site.records.size, 0)
})

test('a change is shown field by field', async () => {
  const site = world([post()])
  await site.sync()
  const long = 'word '.repeat(60)
  const { changes } = await site.plan([
    post({ title: 'Another' }, { content: `<p>${long}</p>` }),
  ])

  const shown = describeChange(changes[0]).split('\n')
  assert.deepEqual(shown.slice(0, 3), [
    `update ${uri}`,
    '  - title: "A post"',
    '  + title: "Another"',
  ])
  assert.match(
    shown[4],
    /\+ content\.text\.markdown: "word word.*… \(300 characters\)$/,
  )
  assert.match(shown[6], /\+ textContent: "word word.*… \(299 characters\)$/)
  assert.equal(shown.length, 7)
})

test('the posts are refused while they are not as the ref has them', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'standard-site-'))
  try {
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' })
    const contentDir = join(cwd, 'posts')
    const file = join(contentDir, 'a-post.md')
    const text = '---\ntitle: A post\ndate: 2026-11-30\n---\n\nText.\n'
    mkdirSync(contentDir)
    git('init', '--initial-branch=main')
    writeFileSync(file, text)
    git('add', 'posts')
    git('config', 'user.name', 'Someone')
    git('config', 'user.email', 'someone@example.com')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', '/dev/null')
    git('commit', '--message', 'A post')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    const options = {
      ...defaultOptions,
      contentDir,
      versioning: {
        cwd,
        ref: 'refs/remotes/origin/main',
        postsPath: 'posts',
      },
    }
    assert.equal((await publishedPosts(options)).length, 1)

    // The site's own keys too have to be pushed
    writeFileSync(file, text.replace('---\n\n', 'listed: true\n---\n\n'))
    await assert.rejects(
      publishedPosts(options),
      /not as refs\/remotes\/origin/,
    )
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

// The network, against a server on this machine

type Answer = {
  status?: number
  body?: unknown
  headers?: Record<string, string>
}

async function withServer(
  answer: (request: IncomingMessage, path: string, body: Buffer) => Answer,
  run: (server: string) => Promise<void>,
) {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const {
        status = 200,
        body = {},
        headers,
      } = answer(request, request.url ?? '', Buffer.concat(chunks))
      response.writeHead(status, {
        'content-type': 'application/json',
        ...headers,
      })
      response.end(JSON.stringify(body))
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const { port } = server.address() as AddressInfo
    await run(`http://127.0.0.1:${port}`)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('a record that does not exist is none, and another error is an error', async () => {
  let error = 'RecordNotFound'
  await withServer(
    () => ({ status: 400, body: { error } }),
    async (server) => {
      const reader = recordReader(async () => server)
      assert.equal(await reader.get(uri), undefined)
      error = 'RepoDeactivated'
      await assert.rejects(reader.get(uri), /RepoDeactivated/)
      await assert.rejects(reader.list(did, 'a.b.c'), /RepoDeactivated/)
    },
  )
})

test('every page of a collection is read', async () => {
  const record = (key: string) => ({
    uri: documentAt(key),
    cid: key,
    value: {},
  })
  await withServer(
    (_, path) => ({
      body: path.includes('cursor=next')
        ? { records: [record('b')] }
        : { records: [record('a')], cursor: 'next' },
    }),
    async (server) => {
      const records = await recordReader(async () => server).list(did, 'a.b.c')
      assert.deepEqual(
        records.map(({ cid }) => cid),
        ['a', 'b'],
      )
    },
  )
})

test('a deployed page that redirects answers its redirect', async () => {
  await withServer(
    () => ({ status: 307, headers: { location: '/elsewhere' } }),
    async (server) => {
      assert.equal((await deployedSite(server)('/posts/a')).status, 307)
    },
  )
})

const session = (account: string) => {
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  const jwt = `${part({ alg: 'none' })}.${part({ exp: 4102444800 })}.x`
  return {
    did: account,
    handle: 'fixture.example',
    accessJwt: jwt,
    refreshJwt: jwt,
  }
}

test('records are written as they were planned, over what was compared', async () => {
  const site = world([post()])
  const { changes, blobs } = await site.plan()
  const calls: { method: string; body: unknown }[] = []
  const blob = (changes[0] as { value: RecordValue }).value.icon
  await withServer(
    (_, path, body) => {
      const method = path.replace('/xrpc/com.atproto.', '')
      if (method === 'server.createSession') return { body: session(did) }
      if (method === 'repo.uploadBlob') {
        calls.push({ method, body: [...body] })
        return { body: { blob } }
      }
      calls.push({ method, body: JSON.parse(body.toString()) })
      return { body: { uri, cid: blobCid(icon) } }
    },
    async (server) => {
      const writer = await signIn(did, 'a-fake-password', async () => server)
      await applyChanges(changes, blobs, writer)
      await writer.delete(uri, 'a-cid')
    },
  )

  const [publicationChange, documentChange] = changes as {
    value: RecordValue
  }[]
  assert.deepEqual(calls, [
    { method: 'repo.uploadBlob', body: [...icon] },
    {
      method: 'repo.putRecord',
      body: {
        repo: did,
        collection: 'site.standard.publication',
        rkey: '3pppppppppppp',
        record: publicationChange.value,
        swapRecord: null,
      },
    },
    {
      method: 'repo.putRecord',
      body: {
        repo: did,
        collection: 'site.standard.document',
        rkey: '3aaaaaaaaaaaa',
        record: documentChange.value,
        swapRecord: null,
      },
    },
    {
      method: 'repo.deleteRecord',
      body: {
        repo: did,
        collection: 'site.standard.document',
        rkey: '3aaaaaaaaaaaa',
        swapRecord: 'a-cid',
      },
    },
  ])
})

test('signing in fails on a wrong password and on another account', async () => {
  let answer: Answer = {
    status: 401,
    body: { error: 'AuthenticationRequired', message: 'Invalid password' },
  }
  await withServer(
    () => answer,
    async (server) => {
      const attempt = () => signIn(did, 'a-fake-password', async () => server)
      await assert.rejects(attempt(), /Invalid password/)
      answer = { body: session('did:plc:another') }
      await assert.rejects(attempt(), /another account/)
    },
  )
})

test('a write the server refuses fails', async () => {
  await withServer(
    (_, path) =>
      path.endsWith('createSession')
        ? { body: session(did) }
        : {
            status: 400,
            body: { error: 'InvalidSwap', message: 'Record was at another' },
          },
    async (server) => {
      const writer = await signIn(did, 'a-fake-password', async () => server)
      await assert.rejects(writer.put(uri, recordOf(post()), null), /another/)
    },
  )
})
