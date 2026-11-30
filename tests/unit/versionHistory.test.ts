import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { CommitInfo } from '../../src/lib/gitVersioning.ts'
import {
  dateLine,
  dateLineName,
  dateLineText,
  entryStatus,
  versionEntries,
} from '../../src/lib/versionHistory.ts'

function commit(shortSha: string, date = '2026-01-01T00:00:00Z'): CommitInfo {
  return {
    sha: shortSha === 'draft' ? 'draft' : shortSha.padEnd(40, '0'),
    shortSha,
    message: 'A change',
    date,
    author: 'Someone',
    verified: false,
  }
}

const created = commit('aaaaaaa')
const edited = commit('bbbbbbb', '2026-02-02T10:00:00+01:00')
const editedAgain = commit('ccccccc', '2026-03-03T10:00:00+01:00')
const posted = '2026-01-05'
const draft = commit('draft')

/** An entry in short: what it is, and its status */
function list(versions: CommitInfo[], shortSha?: string) {
  return versionEntries(versions, shortSha).map((entry) => [
    entry.kind,
    entryStatus(entry),
  ])
}

test('a post never edited says when it was posted, by its frontmatter', () => {
  assert.deepEqual(dateLine([created], posted), {
    words: 'Posted',
    date: posted,
    draft: false,
  })
})

test('an edited post says when its latest version was committed', () => {
  assert.deepEqual(dateLine([edited, created], posted), {
    words: 'Last edited',
    date: edited.date,
    draft: false,
  })
  assert.deepEqual(dateLine([editedAgain, edited, created], posted), {
    words: 'Last edited',
    date: editedAgain.date,
    draft: false,
  })
})

test('a draft is named after the line of the version it starts from', () => {
  assert.deepEqual(dateLine([draft, created], posted), {
    words: 'Posted',
    date: posted,
    draft: true,
  })
  assert.deepEqual(dateLine([draft, edited, created], posted), {
    words: 'Last edited',
    date: edited.date,
    draft: true,
  })
})

test('a post without history was posted on its date, if it has one', () => {
  assert.deepEqual(dateLine([], posted), {
    words: 'Posted',
    date: posted,
    draft: false,
  })
  assert.deepEqual(dateLine([created]), {
    words: 'Posted',
    date: undefined,
    draft: false,
  })
})

test("a version's page says the date of its own version", () => {
  const versions = [draft, editedAgain, edited, created]
  assert.deepEqual(dateLine(versions, posted, 'aaaaaaa'), {
    words: 'Posted',
    date: posted,
    draft: false,
  })
  assert.deepEqual(dateLine(versions, posted, 'bbbbbbb'), {
    words: 'Edited',
    date: edited.date,
    draft: false,
  })
  assert.deepEqual(dateLine(versions, posted, 'ccccccc'), {
    words: 'Last edited',
    date: editedAgain.date,
    draft: false,
  })
})

test('the line reads as a date in words, and its button says what it opens', () => {
  const line = (versions: CommitInfo[], date?: string, shortSha?: string) =>
    dateLineText(dateLine(versions, date, shortSha))
  assert.equal(line([created], posted), 'Posted January 5, 2026')
  assert.equal(line([edited, created], posted), 'Last edited February 2, 2026')
  assert.equal(
    line([editedAgain, edited, created], posted),
    'Last edited March 3, 2026',
  )
  assert.equal(
    line([editedAgain, edited, created], posted, 'bbbbbbb'),
    'Edited February 2, 2026',
  )
  assert.equal(
    line([draft, edited, created], posted),
    'Last edited February 2, 2026, draft',
  )
  assert.equal(line([], posted), 'Posted January 5, 2026')
  assert.equal(line([created]), 'Version history')

  assert.equal(
    dateLineName(dateLine([draft, created], posted)),
    'Posted January 5, 2026, draft, version history',
  )
  assert.equal(dateLineName(dateLine([created])), 'Version history')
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
