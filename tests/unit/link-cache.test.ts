import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { CARDS, linkCache } from '../../src/lib/linkCache.ts'

const card = CARDS + '?url=https%3A%2F%2Fexample.com'
const discovery = 'https://example.com/.well-known/site.standard.publication'
const json = 'application/json'
const text = 'text/plain'

function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'link-cache-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('another build reuses cards and missing declarations, a fresh build replaces them', async (t) => {
  const dir = directory(t)
  const ask = t.mock.method(globalThis, 'fetch', async (url: string) =>
    url === card
      ? Response.json({ title: 'first' })
      : new Response(null, { status: 404 }),
  )
  for (let i = 0; i < 2; i++) {
    const read = linkCache(dir)
    assert.deepEqual(await (await read(card, json)).json(), { title: 'first' })
    assert.equal((await read(discovery, text)).status, 404)
  }
  assert.equal(ask.mock.callCount(), 2)
  ask.mock.mockImplementation(async () => Response.json({ title: 'new' }))
  await linkCache(dir, true)(card, json)
  assert.deepEqual(await (await linkCache(dir)(card, json)).json(), {
    title: 'new',
  })
  assert.equal(ask.mock.callCount(), 3)
})

test('after a day a declaration is revalidated and 304 renews the stored body', async (t) => {
  const dir = directory(t)
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const ask = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('at://example', { headers: { etag: '"a"' } }),
  )
  await linkCache(dir)(discovery, text)
  t.mock.timers.tick(86400000)
  ask.mock.mockImplementation(async (_url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('if-none-match'), '"a"')
    return new Response(null, { status: 304 })
  })
  for (let i = 0; i < 2; i++)
    assert.equal(
      await (await linkCache(dir)(discovery, text)).text(),
      'at://example',
    )
  assert.equal(ask.mock.callCount(), 2)
})

test('errors, no-store, ordinary API requests and dev leave no cache files', async (t) => {
  const dir = directory(t)
  const read = linkCache(dir)
  const ask = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 503 }),
  )
  assert.equal((await read(discovery, text)).status, 503)
  ask.mock.mockImplementation(async () => Response.json({ error: 'failed' }))
  await read(card, json)
  ask.mock.mockImplementation(async () =>
    Response.json(
      { title: 'private' },
      { headers: { 'cache-control': 'no-store' } },
    ),
  )
  await read(card, json)
  ask.mock.mockImplementation(async () => Response.json({ title: 'ok' }))
  await read('https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts', json)
  await linkCache()(card, json)
  assert.deepEqual(readdirSync(dir), [])
})

test('a corrupt file warns and is replaced from the network', async (t) => {
  const dir = directory(t)
  const warn = t.mock.method(console, 'warn', () => {})
  const ask = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ title: 'ok' }),
  )
  await linkCache(dir)(card, json)
  writeFileSync(join(dir, readdirSync(dir)[0]), '{')
  await linkCache(dir)(card, json)
  await linkCache(dir)(card, json)
  assert.equal(warn.mock.callCount(), 1)
  assert.equal(ask.mock.callCount(), 2)
})
