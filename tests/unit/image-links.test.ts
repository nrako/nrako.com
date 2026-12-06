import assert from 'node:assert/strict'
import { test } from 'node:test'

import { feedContent } from '../../src/lib/feeds.ts'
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

const zoomLink = (url: string) =>
  `<a href="${url}" class="image-zoom" aria-haspopup="dialog"><img src="${url}"`

test('an image marked zoom leads to its own file, which the page opens over itself, without a warning', async () => {
  const { html, messages } = await processor(
    [
      ':::{image} /posts/an-image.jpg',
      ':zoom:',
      ':width: 60%',
      ':alt: An image',
      ':::',
    ].join('\n'),
    options,
  )

  assert.ok(html.includes(zoomLink('/posts/an-image.jpg')), html)
  assert.ok(html.includes('class="align-center" width="60%"></a>'), html)
  assert.deepEqual(messages, {})
})

test('a figure marked zoom keeps its caption and its number, its image a link to its file', async () => {
  const { html, messages } = await processor(
    [
      ':::{figure} /posts/an-image.jpg',
      ':zoom:',
      ':label: fig-a',
      '',
      'Its caption',
      ':::',
      '',
      'See [](#fig-a).',
    ].join('\n'),
    options,
  )

  assert.ok(
    html.includes(
      `<figure id="fig-a" class="numbered">${zoomLink('/posts/an-image.jpg')}`,
    ),
    html,
  )
  assert.ok(
    html.includes(
      '<figcaption><p><span class="caption-number">Figure\u00a01: </span>Its caption</p></figcaption>',
    ),
    html,
  )
  assert.ok(html.includes('<a href="#fig-a">Figure\u00a01</a>'), html)
  assert.deepEqual(messages, {})
})

test('an image with a target and zoom leads to its target, with a warning', async () => {
  const { html, messages } = await processor(
    [
      ':::{image} /posts/an-image.jpg',
      ':target: https://example.com/a-page',
      ':zoom:',
      ':::',
    ].join('\n'),
    options,
  )

  assert.ok(html.includes('<a href="https://example.com/a-page"'), html)
  assert.ok(!html.includes('image-zoom'), html)
  assert.deepEqual(messages, {
    warnings: [
      {
        property: 'markup',
        message: 'An image with a target does not zoom: it leads to its target',
      },
    ],
  })
})

test('in a feed, an image marked zoom is a link to its file at its whole address, which opens no dialog', async () => {
  const { html } = await processor(
    [':::{image} /posts/an-image.jpg', ':zoom:', ':::'].join('\n'),
    options,
  )

  const content = feedContent(html, 'https://nrako.com/posts/a-post')
  assert.ok(
    content.includes(
      '<a href="https://nrako.com/posts/an-image.jpg" class="image-zoom"><img src="https://nrako.com/posts/an-image.jpg"',
    ),
    content,
  )
})
