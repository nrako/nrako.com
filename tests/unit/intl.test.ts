import assert from 'node:assert/strict'
import { test } from 'node:test'

import { countNoun } from '../../src/lib/intl.ts'

test('one of something is in the singular, none or several in the plural', () => {
  assert.equal(countNoun(1, 'reply', 'replies'), 'reply')
  assert.equal(countNoun(0, 'reply', 'replies'), 'replies')
  assert.equal(countNoun(2, 'reply', 'replies'), 'replies')
  assert.equal(countNoun(1200, 'like', 'likes'), 'likes')
})
