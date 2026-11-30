import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BEACON_SRC, beacon } from '../../src/lib/analytics.ts'

test('the deployed site reports with its token', () => {
  assert.deepEqual(beacon({ token: 'abc123', deployed: true }), {
    src: BEACON_SRC,
    config: '{"token":"abc123"}',
  })
})

test('a build that is not deployed does not report', () => {
  assert.equal(beacon({ token: 'abc123', deployed: false }), undefined)
})

test('without a token, the deployed site does not report', () => {
  assert.equal(beacon({ token: '', deployed: true }), undefined)
})

test('the tests are not run as the deployed site', () => {
  assert.equal(beacon(), undefined)
})
