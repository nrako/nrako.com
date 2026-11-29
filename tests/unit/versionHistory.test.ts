import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import {
  editsLabel,
  entryStatus,
  versionEntries,
} from '../../src/lib/versionHistory.ts'

function commit(shortSha: string): CommitInfo {
  return {
    sha: shortSha === 'draft' ? 'draft' : shortSha.padEnd(40, '0'),
    shortSha,
    message: 'A change',
    date: '2026-01-01T00:00:00Z',
    author: 'Someone',
    verified: false,
  }
}

const created = commit('aaaaaaa')
const edited = commit('bbbbbbb')
const draft = commit('draft')

/** An entry in short: what it is, and its status */
function list(versions: CommitInfo[], shortSha?: string) {
  return versionEntries(versions, shortSha).map((entry) => [
    entry.kind,
    entryStatus(entry),
  ])
}

test('the creation of a post is not one of its edits', () => {
  assert.equal(editsLabel([created]), '0 edits')
  assert.equal(editsLabel([edited, created]), '1 edit')
  assert.equal(editsLabel([commit('ccccccc'), edited, created]), '2 edits')
})

test('a draft is named apart from the edits', () => {
  assert.equal(editsLabel([draft, created]), '0 edits, draft')
  assert.equal(editsLabel([draft, edited, created]), '1 edit, draft')
})

test("the post's page shows its latest version", () => {
  assert.deepEqual(list([edited, created]), [
    ['edited', 'Latest version, shown here'],
    ['created', undefined],
  ])
  assert.deepEqual(list([created]), [['created', 'Latest version, shown here']])
})

test("a version's page shows that version", () => {
  assert.deepEqual(list([edited, created], 'aaaaaaa'), [
    ['edited', 'Latest version'],
    ['created', 'Shown here'],
  ])
})

test("the post's page shows its draft, which is not the latest version", () => {
  assert.deepEqual(list([draft, edited, created]), [
    ['draft', 'Shown here'],
    ['edited', 'Latest version'],
    ['created', undefined],
  ])
})
