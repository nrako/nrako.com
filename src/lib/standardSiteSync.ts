/**
 * The sync of the site's standard.site records: what differs between the
 * records the site should have and those the AT Protocol repository holds,
 * and the writing of it. Neither touches the network by itself.
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

import { parseHTML } from 'linkedom'

import type { BlogOptions, Post } from './blogData.ts'
import { getListedPosts } from './blogData.ts'
import { postPath } from './permalinks.ts'
import {
  DOCUMENT,
  documentUri,
  parseRecordUri,
  PUBLICATION,
} from './standardSite.ts'
import {
  documentRecord,
  publicationRecord,
  type Blob,
  type RecordValue,
  type StrongRef,
} from './standardSiteRecords.ts'

/** A record of an AT Protocol repository */
export interface RepositoryRecord extends StrongRef {
  value: Record<string, unknown>
}

/** Reads records, which are public: no credential is needed */
export interface RecordReader {
  /** A record of any account, or undefined when there is none */
  get(uri: string): Promise<RepositoryRecord | undefined>
  /** The records of a collection of an account */
  list(did: string, collection: string): Promise<RepositoryRecord[]>
}

/**
 * Writes the records of an account. `current` is the CID of the record that is
 * replaced or deleted, null when there is none: the write fails when the
 * repository holds another.
 */
export interface RecordWriter {
  uploadBlob(bytes: Uint8Array, mimeType: string): Promise<Blob>
  put(uri: string, value: RecordValue, current: string | null): Promise<void>
  delete(uri: string, current: string): Promise<void>
}

/** Reads a page of the deployed site as it answers, following no redirect */
export type FetchDeployed = (
  path: string,
) => Promise<{ status: number; body: string }>

/** What the records are made from */
export interface SyncSource {
  publicationUri: string
  publication: { url: string; name: string; description: string }
  /** The publication's icon, a PNG */
  icon: Uint8Array
  /** The listed posts */
  posts: Post[]
}

/** The address of a record, what it says, and what it should say */
export type Change = { uri: string } & (
  | { kind: 'create'; value: RecordValue }
  | { kind: 'update'; value: RecordValue; current: RepositoryRecord }
  | { kind: 'delete'; current: RepositoryRecord }
)

export interface SyncPlan {
  /** What is written: the publication, the documents, then the deletions */
  changes: Change[]
  /** What differs and is not written, with the reason */
  refused: { change: Change; reason: string }[]
  /** The listed posts that have no document URI, so no record */
  withoutUri: string[]
  /** The bytes of the blobs the records name, by their CID */
  blobs: Map<string, BlobBytes>
}

/** What is uploaded of a blob */
export interface BlobBytes {
  bytes: Uint8Array
  mimeType: string
}

const ICON_TYPE = 'image/png'

/** The CID of a blob: a CIDv1 of its bytes, by their SHA-256, in base32 */
export function blobCid(bytes: Uint8Array): string {
  const digest = createHash('sha256').update(bytes).digest()
  let bits = ''
  for (const byte of [0x01, 0x55, 0x12, 0x20, ...digest]) {
    bits += byte.toString(2).padStart(8, '0')
  }
  const letters = 'abcdefghijklmnopqrstuvwxyz234567'
  const groups = bits.match(/.{1,5}/g) ?? []
  return `b${groups.map((group) => letters[parseInt(group.padEnd(5, '0'), 2)]).join('')}`
}

/** A blob as a record names it, kept with its bytes to be uploaded */
function blobOf(
  blobs: Map<string, BlobBytes>,
  bytes: Uint8Array,
  mimeType: string,
): Blob {
  const cid = blobCid(bytes)
  blobs.set(cid, { bytes, mimeType })
  return { $type: 'blob', ref: { $link: cid }, mimeType, size: bytes.length }
}

/**
 * The listed posts as `origin/main` has them. Fails, as a build to deploy
 * does, when the posts' directory is otherwise.
 */
export function publishedPosts(options: BlogOptions): Promise<Post[]> {
  if (!options.versioning) throw new Error('Versioning is not enabled')
  return getListedPosts({
    ...options,
    versioning: { ...options.versioning, published: true },
  })
}

/** The difference between two records, none when they say the same */
function difference(
  uri: string,
  value: RecordValue,
  current: RepositoryRecord | undefined,
): Change | undefined {
  if (!current) return { kind: 'create', uri, value }
  if (isDeepStrictEqual(current.value, value)) return undefined
  return { kind: 'update', uri, value, current }
}

/** A post's Bluesky post, at the version the network has */
async function bskyPostRef(
  post: Post,
  reader: RecordReader,
): Promise<StrongRef | undefined> {
  const uri: unknown = post.frontmatter.site?.bskyUri
  if (uri === undefined) return undefined
  if (typeof uri !== 'string') {
    throw new Error(`"site.bskyUri" of post "${post.slug}" is not an address`)
  }
  const record = await reader.get(uri)
  if (!record) {
    throw new Error(
      `The Bluesky post of post "${post.slug}" does not exist: ${uri}`,
    )
  }
  return { uri, cid: record.cid }
}

/** Why a post's deployed page does not let its document be written, if so */
async function undeclared(
  path: string,
  uri: string,
  fetchDeployed: FetchDeployed,
): Promise<string | undefined> {
  const { status, body } = await fetchDeployed(path)
  if (status !== 200) return `the deployed page ${path} answers ${status}`

  const { document } = parseHTML(body)
  const declared = [
    ...document.querySelectorAll(`head link[rel="${DOCUMENT}"]`),
  ].map((link) => link.getAttribute('href'))
  return declared.length === 1 && declared[0] === uri
    ? undefined
    : `the deployed page ${path} does not declare it`
}

/**
 * Works out what differs, reading the records of the repository and, for what
 * is to be created or updated, what the deployed site declares: a record never
 * comes before its page.
 *
 * A document of another publication, in the same repository, is left alone.
 */
export async function planSync(
  { publicationUri, publication, icon, posts }: SyncSource,
  reader: RecordReader,
  fetchDeployed: FetchDeployed,
): Promise<SyncPlan> {
  const { did, collection } = parseRecordUri(publicationUri)
  if (collection !== PUBLICATION) {
    throw new Error(`Not the address of a publication: ${publicationUri}`)
  }

  const plan: SyncPlan = {
    changes: [],
    refused: [],
    withoutUri: [],
    blobs: new Map(),
  }
  const held = new Map(
    (await reader.list(did, DOCUMENT)).map((record) => [record.uri, record]),
  )

  // The records the site should have, each with the post it is of
  const wanted = new Map<string, Post>()
  for (const post of posts) {
    const uri = documentUri(post, publicationUri)
    if (!uri) {
      plan.withoutUri.push(post.slug)
      continue
    }
    const other = wanted.get(uri)
    if (other) {
      throw new Error(
        `Posts "${other.slug}" and "${post.slug}" have the same "site.documentUri"`,
      )
    }
    wanted.set(uri, post)
  }

  const written: { change: Change; path?: string }[] = []
  const publicationChange = difference(
    publicationUri,
    publicationRecord({
      ...publication,
      icon: blobOf(plan.blobs, icon, ICON_TYPE),
    }),
    await reader.get(publicationUri),
  )
  if (publicationChange) written.push({ change: publicationChange })

  for (const [uri, post] of wanted) {
    const value = documentRecord(post, {
      publicationUri,
      url: publication.url,
      bskyPostRef: await bskyPostRef(post, reader),
      coverImage:
        post.card &&
        blobOf(plan.blobs, readFileSync(post.card.file), post.card.mimeType),
    })
    const change = difference(uri, value, held.get(uri))
    if (change) written.push({ change, path: postPath(post.slug) })
  }

  if (written.length > 0) {
    const endpoint = await fetchDeployed(`/.well-known/${PUBLICATION}`)
    const named =
      endpoint.status === 200 && endpoint.body.trim() === publicationUri
    for (const { change, path } of written) {
      const reason = !named
        ? 'the deployed site does not name the publication'
        : path && (await undeclared(path, change.uri, fetchDeployed))
      if (reason) plan.refused.push({ change, reason })
      else plan.changes.push(change)
    }
  }

  for (const [uri, current] of held) {
    if (wanted.has(uri) || current.value.site !== publicationUri) continue
    plan.changes.push({ kind: 'delete', uri, current })
  }

  return plan
}

const isBlob = (value: unknown): value is Blob =>
  typeof value === 'object' &&
  value !== null &&
  (value as { $type?: unknown }).$type === 'blob'

/**
 * Writes the changes of a plan, in order, and says each once it is made. The
 * blobs a record names (the publication's icon, a post's card) are uploaded
 * before it, but those the record already has.
 */
export async function applyChanges(
  changes: Change[],
  blobs: Map<string, BlobBytes>,
  writer: RecordWriter,
  made: (change: Change) => void = () => {},
): Promise<void> {
  for (const change of changes) {
    if (change.kind === 'delete') {
      await writer.delete(change.uri, change.current.cid)
    } else {
      const current = change.kind === 'update' ? change.current : undefined
      const { value } = change
      for (const [field, named] of Object.entries(value)) {
        if (!isBlob(named) || isDeepStrictEqual(current?.value[field], named)) {
          continue
        }
        const blob = blobs.get(named.ref.$link)
        if (!blob) throw new Error(`No bytes for the ${field} of ${change.uri}`)
        const uploaded = await writer.uploadBlob(blob.bytes, blob.mimeType)
        if (!isDeepStrictEqual({ ...uploaded }, named)) {
          throw new Error(
            `The ${field} uploaded is not the one of the record: ${JSON.stringify(uploaded)}`,
          )
        }
      }
      await writer.put(change.uri, value, current?.cid ?? null)
    }
    made(change)
  }
}

/** A value in a line; of a long text, what is around where it differs */
function shown(value: unknown, other: unknown): string {
  if (typeof value !== 'string' || value.length <= 200) {
    return JSON.stringify(value)
  }
  let at = 0
  if (typeof other === 'string') {
    while (at < value.length && value[at] === other[at]) at += 1
  }
  const start = Math.max(0, at - 40)
  const excerpt = value.slice(start, start + 120)
  return `${start > 0 ? '…' : ''}${JSON.stringify(excerpt)}… (${value.length} characters)`
}

/** The fields of a record, each by its path: `content.text.markdown` */
function fields(value: object, path = ''): [string, unknown][] {
  return Object.entries(value).flatMap(([key, field]: [string, unknown]) =>
    typeof field === 'object' && field !== null && !Array.isArray(field)
      ? fields(field, `${path}${key}.`)
      : [[`${path}${key}`, field] as [string, unknown]],
  )
}

/** A change in words, a line by field */
export function describeChange(change: Change): string {
  const before = new Map(
    fields(change.kind === 'create' ? {} : change.current.value),
  )
  const after = new Map(fields(change.kind === 'delete' ? {} : change.value))
  const lines = [`${change.kind} ${change.uri}`]
  for (const field of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(field)
    const is = after.get(field)
    if (isDeepStrictEqual(was, is)) continue
    if (was !== undefined) lines.push(`  - ${field}: ${shown(was, is)}`)
    if (is !== undefined) lines.push(`  + ${field}: ${shown(is, was)}`)
  }
  return lines.join('\n')
}
