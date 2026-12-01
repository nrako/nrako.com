import assert from 'node:assert/strict'
import { test } from 'node:test'

import { renderSample, samples } from '../renderSample.ts'

// The sample posts are built together when the site is served with them
// (`POSTS_DIR=samples/posts`): each has to render.
for (const slug of samples) {
  test(`the sample post "${slug}" renders without an error`, async () => {
    const { html, messages } = await renderSample(slug)

    assert.ok(html.length > 0)
    assert.equal(messages.errors, undefined)
  })
}

test('the sample of snippets at work has a page for each of its demos', async () => {
  const { snippets, messages } = await renderSample('snippets-at-work')

  assert.deepEqual(
    snippets.map((snippet) => snippet.label),
    [
      'hidden-by-transform',
      'hidden-by-position',
      'hidden-by-opacity',
      'hidden-unselectable',
      'hidden-in-a-record',
      'text-in-a-field',
      'flex-center',
      'svg-ring',
      'counter',
      'debounce',
    ],
  )
  // The counter's script is part of its demo
  assert.ok(
    snippets.at(-2)?.demo.includes('<script type="module">\nlet count = 0'),
  )
  // The function alone has a console, and no other snippet does
  assert.deepEqual(
    snippets.filter((snippet) => snippet.console).map(({ label }) => label),
    ['debounce'],
  )
  assert.deepEqual(messages, {})
})
