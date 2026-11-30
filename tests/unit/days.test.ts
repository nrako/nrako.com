import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dayOf, formatDay } from '../../src/lib/days.ts'

test('a day is the one its date is written with', () => {
  assert.equal(dayOf('2026-11-30'), '2026-11-30')
  // A commit's day is at its own offset, not UTC's (November 30 there)
  assert.equal(dayOf('2026-12-01T00:30:00+01:00'), '2026-12-01')
  assert.equal(dayOf('2026-11-30T23:30:00-08:00'), '2026-11-30')
  assert.equal(dayOf(new Date('2026-11-30T23:30:00Z')), '2026-11-30')
})

test('a day reads the same in whatever timezone the site is built', () => {
  const timezone = process.env.TZ
  try {
    for (const zone of ['America/Los_Angeles', 'UTC', 'Pacific/Auckland']) {
      process.env.TZ = zone
      assert.equal(formatDay('2026-11-30'), 'November 30, 2026')
      assert.equal(formatDay('2026-12-01T00:30:00+01:00'), 'December 1, 2026')
    }
  } finally {
    if (timezone === undefined) delete process.env.TZ
    else process.env.TZ = timezone
  }
})
