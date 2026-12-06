import assert from 'node:assert/strict'
import { test } from 'node:test'

import processor from '../../src/lib/processor.ts'

const options = {
  highlighter: { themes: { light: 'github-light', dark: 'github-dark' } },
}

function image(target: string) {
  return [
    ':::{image} /posts/an-image.jpg',
    `:target: ${target}`,
    ':width: 60%',
    ':alt: An image',
    ':::',
  ].join('\n')
}

test('an image with a target is a link to it, its width and alignment kept, without a warning', async () => {
  const { html, messages } = await processor(
    image('https://example.com/a-page'),
    options,
  )

  assert.ok(
    html.includes(
      '<a href="https://example.com/a-page" rel="noopener"><img src="/posts/an-image.jpg" alt="An image" class="align-center" width="60%"></a>',
    ),
    html,
  )
  assert.deepEqual(messages, {})
})

test('the target of an image can be a path of the site', async () => {
  const { html, messages } = await processor(image('/posts/another'), options)

  assert.ok(html.includes('<a href="/posts/another"><img '), html)
  assert.deepEqual(messages, {})
})

test('a target that is no address of the web leaves the image without a link, with a warning', async () => {
  for (const target of ['javascript:alert(1)', '//example.com/a-page']) {
    const { html, messages } = await processor(image(target), options)

    assert.ok(!html.includes('<a '), html)
    assert.ok(html.includes('<img src="/posts/an-image.jpg"'), html)
    assert.deepEqual(messages, {
      warnings: [
        {
          property: 'markup',
          message: `The target of an image is an http or https address or a path of the site, not "${target}"`,
        },
      ],
    })
  }
})

test('another option MyST does not know is still a warning', async () => {
  const { messages } = await processor(
    [':::{image} /posts/an-image.jpg', ':scale: 50', ':::'].join('\n'),
    options,
  )

  assert.deepEqual(messages, {
    warnings: [
      {
        property: 'directive-options-correct',
        message: 'unexpected option "scale" provided (in image)',
      },
    ],
  })
})
