import { createHash, randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

export const CARDS = 'https://cardyb.bsky.app/v1/extract'
const day = 24 * 60 * 60 * 1000

interface Entry {
  saved: number
  body: string
  status: number
  type: string
  etag?: string
  modified?: string
}

function read(file: string): Entry | undefined {
  try {
    const entry = JSON.parse(readFileSync(file, 'utf8'))
    if (
      typeof entry?.saved !== 'number' ||
      typeof entry.body !== 'string' ||
      typeof entry.type !== 'string' ||
      ![200, 404].includes(entry.status)
    )
      throw new Error('Invalid cache entry')
    return entry
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      console.warn('Ignoring unreadable link cache entry', file, error)
    return undefined
  }
}

function replay(entry: Entry) {
  return new Response(entry.body, {
    status: entry.status,
    headers: { 'content-type': entry.type },
  })
}

// Cache only public link previews and publication discovery. Other JSON
// requests (including social posts and profiles) always go to the network.
export function linkCache(directory?: string, fresh = false) {
  return async (address: string, accept: 'application/json' | 'text/plain') => {
    const headers = new Headers({ accept })
    const request = () =>
      fetch(address, { headers, signal: AbortSignal.timeout(15_000) })
    const card = accept === 'application/json'
    if (
      !directory ||
      (card
        ? !address.startsWith(CARDS + '?url=')
        : new URL(address).pathname !==
          '/.well-known/site.standard.publication')
    )
      return request()

    const key = createHash('sha256').update(address).digest('hex')
    const file = join(directory, key + '.json')
    const previous = fresh ? undefined : read(file)
    if (previous) {
      const age = Date.now() - previous.saved
      if (age >= 0 && age < day) return replay(previous)
      if (previous.etag) headers.set('if-none-match', previous.etag)
      if (previous.modified) headers.set('if-modified-since', previous.modified)
    }

    const response = await request()
    const renewed = response.status === 304 && previous
    if (
      !renewed &&
      response.status !== 200 &&
      (card || response.status !== 404)
    )
      return response
    const entry: Entry = renewed
      ? { ...previous, saved: Date.now() }
      : {
          saved: Date.now(),
          body: response.status === 404 ? '' : await response.text(),
          status: response.status,
          type: response.headers.get('content-type') ?? '',
          etag: response.headers.get('etag') ?? undefined,
          modified: response.headers.get('last-modified') ?? undefined,
        }
    const policy = response.headers.get('cache-control') ?? ''
    const temp = file + '.' + randomUUID()
    try {
      if (/\bno-store\b/i.test(policy) || (card && !validCard(entry))) {
        rmSync(file, { force: true })
      } else {
        mkdirSync(directory, { recursive: true })
        writeFileSync(temp, JSON.stringify(entry))
        renameSync(temp, file)
      }
    } catch (error) {
      console.warn('Could not update link cache', file, error)
    }
    return replay(entry)
  }
}

function validCard(entry: Entry) {
  if (!entry.type.includes('json')) return false
  try {
    const body = JSON.parse(entry.body)
    return (
      body !== null &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      !body.error
    )
  } catch {
    return false
  }
}

export const linkResponse = linkCache(
  import.meta.env?.PROD ? '.cache/links' : undefined,
  process.env.FRESH_LINKS === '1',
)
