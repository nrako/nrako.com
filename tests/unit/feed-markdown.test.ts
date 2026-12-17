import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import type { Nodes } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-math'
import { visit } from 'unist-util-visit'

import { feedMarkdown, rawHtml } from '../../src/lib/feedMarkdown.ts'
import { postMarkdown } from '../../src/lib/standardSiteRecords.ts'
import { renderSample, samples } from '../renderSample.ts'

// What a post's markup becomes in its record. The sample post has every piece
// the site renders: what it becomes here is what a reader of publications
// shows.
const address = 'https://example.com/posts/what-a-post-can-set'
const texts = new Map<string, string>()
let text = ''

before(async () => {
  for (const slug of samples) {
    const { html } = await renderSample(slug)
    texts.set(slug, postMarkdown(html, `https://example.com/posts/${slug}`))
  }
  // A number does not part from what it numbers ("Figure 1")
  text = (texts.get('what-a-post-can-set') ?? '').replaceAll('\u00a0', ' ')
})

const readAsGfm = (markdown: string) =>
  fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })

const readWithMath = (markdown: string) =>
  fromMarkdown(markdown, {
    extensions: [gfm(), math()],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  })

/** What a tree says, without where it was written */
function said(tree: Nodes): unknown {
  const copy = structuredClone(tree)
  visit(copy, (node) => {
    delete node.position
  })
  return copy
}

/** The sample has these blocks, one after the other */
function has(...blocks: string[]) {
  const expected = `\n${blocks.join('\n\n')}\n`
  assert.ok(`\n${text}`.includes(expected), `${expected}\nis not in\n${text}`)
}

const fence = (language: string, ...lines: string[]) =>
  ['```' + language, ...lines, '```'].join('\n')

/** What the readers render alike */
const ALIKE = new Set(
  (
    'root heading paragraph text emphasis strong delete inlineCode code link ' +
    'image blockquote list listItem table tableRow tableCell break'
  ).split(' '),
)

// Read back

for (const slug of samples) {
  test(`the text of the sample "${slug}" is read alike by a parser that knows math`, () => {
    const markdown = texts.get(slug) ?? ''
    assert.ok(markdown.length > 0)

    assert.deepEqual(said(readWithMath(markdown)), said(readAsGfm(markdown)))
  })

  test(`the text of the sample "${slug}" only uses what the readers render alike`, () => {
    const markdown = texts.get(slug) ?? ''
    const types = new Set<string>()
    const words: string[] = []
    visit(readAsGfm(markdown), (node) => {
      types.add(node.type)
      if (node.type === 'text') words.push(node.value)
    })

    assert.deepEqual([...types.difference(ALIKE)], [])
    assert.equal(rawHtml(markdown), undefined)
    // No directive, role, label, citation key or note left as it is typed
    for (const word of words) {
      assert.doesNotMatch(word, /:::|\{[\w:-]+\}|\)=|\[@|\[\^|\[!|\$|↩/)
    }
    // Every address leads somewhere from anywhere
    visit(readAsGfm(markdown), ['link', 'image'], (node) => {
      assert.match('url' in node ? node.url : '', /^https?:\/\//)
    })
  })
}

// Each piece of the sample

test('headings, emphasis, links, deletions and lists are the same', () => {
  has('## Text')
  has('### When the page changes')
  assert.ok(
    text.includes(
      '*emphasis*, **strong emphasis**, `inline code` and [links](https://mystmd.org/guide)',
    ),
  )
  assert.ok(text.includes('~~left in the text on purpose~~'))
  has(
    '1. A numbered item',
    '   - with a nested one',
    '   - and another',
    '2. A second numbered item',
  )
  has('- [x] Write the post', '- [ ] Publish it')
  has(
    '- Role',
    '  Markup inside a line, written as `` {name}`text` ``.',
    '- Directive',
  )
})

test('a table is the same, and its caption is a line', () => {
  has(
    '| Syntax       | Renders as |\n' +
      '| ------------ | ---------- |\n' +
      '| `*text*`     | *text*     |\n' +
      '| `**text**`   | **text**   |\n' +
      '| `` `text` `` | `text`     |',
  )
  has(
    'Table 1: What each citation syntax gives',
    '| Syntax             | In the text               |\n' +
      '| ------------------ | ------------------------- |\n' +
      '| `@key`             | Authors (year)            |\n' +
      '| `[@key]`           | (Authors, year)           |\n' +
      '| `[-@key]`          | (year)                    |\n' +
      '| `[see @key, p. 3]` | (see Authors, year, p. 3) |',
  )
})

test('code has its language, and its caption is a line', () => {
  has(
    fence(
      'c',
      '#include <stdio.h>',
      '',
      'int main(void)',
      '{',
      String.raw`    printf("hello, world\n");`,
      '    return 0;',
      '}',
    ),
  )
  has(
    fence(
      'ts',
      'export function greet(name: string): string {',
      '  return `hello, ${name}`',
      '}',
    ),
    'Program 1: A function with a caption',
  )
})

test('a line removed or added says so', () => {
  has(
    fence(
      'ts',
      "-const greeting = 'hello'",
      "+const greeting = 'hello, world'",
    ),
  )
})

test('a quotation is followed by who said it', () => {
  has(
    '> Programs must be written for people to read, and only incidentally for machines to execute.',
    'Harold Abelson and Gerald Jay Sussman',
  )
})

test('a linked quote is followed by the link to the page it is read from', () => {
  has(
    '> This domain is for use in documentation examples without needing permission.',
    'The Example Domain, [example.com](https://example.com/#:~:text=This%20domain%20is%20for%20use%20in%20documentation%20examples%20without%20needing%20permission.)',
  )
  has(
    '> Use context only if one of the following is true:\n' +
      '>\n' +
      '> - The UA determines the quoted text is ambiguous\n' +
      '> - The quoted text contains 3 or fewer words',
  )
  has(
    '> without needing permission',
    '[example.com](https://example.com/#:~:text=without%20needing%20permission) (changed since it was quoted)',
  )
})

test('a post of Bluesky or of X, or a note of margin.at, is who posted it, then its text, then what it shows', () => {
  const bluesky = 'https://bsky.app/profile'
  has(
    `[daniel holmgren 🫠](${bluesky}/did:plc:yk4dd2qkboz2yv6tpubpc6co) @dholms.at · [December 2, 2026 on Bluesky](${bluesky}/did:plc:yk4dd2qkboz2yv6tpubpc6co/post/3n3pp5ecxv227)`,
    '> just a reminder that atproto has no protocol-level ciphertext! we onlyuse ECDH to compute a shared secret for HMACs, not encryption\n' +
      '>\n' +
      '> so atproto is not susceptible to "store now, decrypt later" attacks (which my reading is that\'s what this is about)\n' +
      '>\n' +
      '> TLS is the most important thing to upgrade rn',
    `Quoting [bryan newbold](${bluesky}/did:plc:44ybard66vv44zksje25o7dz) @bnewbold.net · [December 2, 2026 on Bluesky](${bluesky}/did:plc:44ybard66vv44zksje25o7dz/post/3n3plqadppc2k)`,
  )
  // The page the quoted post links to, after its text
  has(
    '> [discourse.atmosphere.community/t/what-would...](https://discourse.atmosphere.community/t/what-would-a-post-quantum-upgrade-path-look-like/1492/2)',
    '[What to Make of the NSA Advisory](https://words.filippo.io/nsa-advisory/), words.filippo.io',
    '24 likes · 1 reply · 1 repost',
  )
  has(
    '[Elon Musk](https://x.com/elonmusk) @elonmusk · [October 26, 2022 on X](https://x.com/elonmusk/status/1585341984679469056)',
    '> Entering Twitter HQ – let that sink in!',
    '[Play the video on X](https://x.com/elonmusk/status/1585341984679469056)',
    '1.2M likes · 58K replies',
  )
  has(
    '[Acme](https://x.com/acme) @acme · [November 19, 2026 on X](https://x.com/acme/status/9000000000000000001)',
    '> Our requests over the week, before and after the cache. Monday is the day we turned it on.',
    'Image no longer available “A chart of the requests over a week: high until Monday, then a third of that”',
    'Image no longer available',
    '42 likes · 3 replies',
    'No longer on X: shown as it was copied on November 20, 2026.',
  )
  has(
    `[A post on Bluesky](${bluesky}/did:plc:vtkhwe3kf5awbwey2ryipjoy/post/3k2aaaaaaaa2a) (no longer found there)`,
    '> A post that its author deleted since.',
  )
  // A note of margin.at: the page it is about and the words it picks out,
  // before what it says
  has(
    '[nrako.com](https://margin.at/profile/did:plc:vtkhwe3kf5awbwey2ryipjoy) @nrako.com · [December 1, 2026 on margin.at](https://margin.at/did:plc:vtkhwe3kf5awbwey2ryipjoy/note/3n3nf5aqppr2k)',
    'On [nrako.com/posts/hello-again-open-web](https://nrako.com/posts/hello-again-open-web): “[AT Protocol for networking](https://nrako.com/posts/hello-again-open-web#:~:text=Bluesky%20and%20the-,AT%20Protocol%20for%20networking,-%2C%20aka%20reactions)”',
    "> I'm also re-discovering that the ATProto has progressed a lot since I stopped paying attention to it",
  )
  // A highlight says so, and has no quotation
  has(
    "On [nrako.com/posts/hello-again-open-web](https://nrako.com/posts/hello-again-open-web): “[Cool URIs don't change](https://nrako.com/posts/hello-again-open-web#:~:text=Cool%20URIs%20don't%20change)”",
    'Highlighted',
    '## Callouts',
  )
})

test('a callout is a block quotation that starts with its title', () => {
  has(
    '> Note\n' +
      '>\n' +
      '> The body of a callout is ordinary markup: a list, a link, `some code`.',
  )
  has('> Mind the order\n>\n> A label goes above what it names, not below.')
  has('> A callout with its own title\n>\n> It is the plainest of them.')
})

test('a note is its number, linked, and has no way back', () => {
  assert.ok(text.includes(`of the post.[1](${address}#user-content-fn-short)`))
  has(
    '## Footnotes',
    '1. A short note. The arrow after it leads back to where it was called.',
    '2. A long note starts like any other.',
    '   Its next paragraphs are indented under it.',
    '## References',
  )
})

test('a citation is its text, linked, and the references are listed', () => {
  assert.ok(
    text.includes(
      `([Lamport, 1994](${address}#cite-lamport1994); [see also Bringhurst, 2004](${address}#cite-bringhurst2004))`,
    ),
  )
  has(
    '## References',
    '1. Berners-Lee, T., Fielding, R. T., & Masinter, L. (2005). *Uniform Resource Identifier (URI): Generic Syntax* (RFC No. 3986). Internet Engineering Task Force. <https://www.rfc-editor.org/rfc/rfc3986>\n' +
      '2. Bringhurst, R. (2004). *The Elements of Typographic Style* (3rd ed.). Hartley & Marks.',
  )
})

test('a reference is its text, linked to its place on the page', () => {
  for (const [name, id] of [
    ['References between parts', 'labels'],
    ['Figure 1', 'fig-pipeline'],
    ['Table 1', 'tbl-syntax'],
    ['Program 1', 'code-greet'],
    ['(1)', 'eq-pythagoras'],
    ['Example 1', 'ex-unseen'],
  ]) {
    assert.ok(text.includes(`[${name}](${address}#${id})`), name)
  }
})

test('a figure is its image, and its caption is a line', () => {
  // Marked `:zoom:`: the image alone, without the link to its own file
  assert.ok(!text.includes('[![A post goes from Markdown'))
  has(
    '![A post goes from Markdown to a tree, then to HTML](https://example.com/samples/from-source-to-page.svg)',
    'Figure 1: A figure has a caption and a number. This one draws what the site does with a post, and is marked `:zoom:`: a press opens it in full size.',
  )
})

test('an image that is a link is its image in the link', () => {
  has(
    "[![The same drawing, which leads to MyST's guide to figures](https://example.com/samples/from-source-to-page.svg)](https://mystmd.org/guide/figures)",
  )
})

test('math is its source, as code', () => {
  has(
    'Math is set inline, as `e^{i\\pi} + 1 = 0` or between dollars as `a^2 + b^2 = c^2`, and as a block that can carry a label:',
    fence('tex', 'a^2 + b^2 = c^2'),
    '## Code',
  )
})

test('a snippet is its caption, where its demo runs, its sources and its console', () => {
  const runs = (what: string, label: string) =>
    `*The ${what} runs on the site: [see it](${address}/snippets/${label}) or [edit its sources](${address}/snippets/${label}?source).*`

  has(
    'Example 1: Words that are there and cannot be seen',
    runs('demo', 'ex-unseen'),
    'HTML',
    fence(
      'html',
      '<p>A sentence with <span class="unseen">words nobody sees</span> in it.</p>',
    ),
    'CSS',
    fence('css', '.unseen {', '  opacity: 0;', '}'),
  )
  has(
    'Example 3: A sum that says its result',
    runs('script', 'ex-said'),
    'JavaScript',
    fence('js', "console.log('2 + 2 =', 2 + 2)"),
    fence('', '2 + 2 = 4'),
    '## Raw HTML',
  )
})

test('an abbreviation, a subscript, a superscript and a highlight are their text', () => {
  has(
    '- an abbreviation that spells itself out on hover, as MyST;',
    '- subscript and superscript, as in H2O and the 4th of July;',
    '- a key to press, `Ctrl` + `C`;',
  )
  assert.ok(text.includes('which gives a *highlight* when one is needed'))
})

test('a block of HTML is its text, and a comment is left out', () => {
  has(
    'A disclosure, closed by default',
    'Its content is *Markdown*.',
    'A line that starts with a percent sign is a comment: there is one in the source below this paragraph, and it does not show.',
    '## Not rendered yet',
  )
})

// What the sample does not have

test('a drawing in a line of text is left out, and the line reads without it', () => {
  assert.equal(
    feedMarkdown(
      '<p>They lead there: <svg><text>A</text></svg> to the bench.</p>',
    ),
    'They lead there: to the bench.\n',
  )
})

test('what is markup to a reader and text in the post stays text', () => {
  const words =
    'It costs $5, then $6: $$x$$, [^1], [!NOTE], *a*, <b>, `c` and ~~d~~ | e'
  const escaped = words.replaceAll('<', '&lt;')
  const markdown = feedMarkdown(
    `<p>${escaped}</p><p>$$</p><p>x</p><p>$$</p>` +
      `<p><a href="https://example.com/$a_$b">$5</a> <a href="https://example.com/$a">https://example.com/$a</a></p>` +
      `<table><tr><th>${escaped}</th></tr></table>`,
  )
  const read = readWithMath(markdown)

  assert.deepEqual(said(read), said(readAsGfm(markdown)))
  const texts: string[] = []
  const urls: string[] = []
  visit(read, (node) => {
    if (node.type === 'text') texts.push(node.value)
    if (node.type === 'link') urls.push(node.url)
  })
  assert.deepEqual(texts, [
    words,
    '$$',
    'x',
    '$$',
    '$5',
    ' ',
    'https://example.com/$a',
    words,
  ])
  assert.deepEqual(urls, [
    'https://example.com/$a_$b',
    'https://example.com/$a',
  ])
})

test('a title of a link stays when it says something else', () => {
  assert.equal(
    feedMarkdown('<p><a href="https://example.com/" title="Else">A</a></p>'),
    '[A](https://example.com/ "Else")\n',
  )
})

test('a formula KaTeX cannot read is the source it leaves', () => {
  assert.equal(
    feedMarkdown('<p>As <span class="katex-error">\\a{</span>.</p>'),
    'As `\\a{`.\n',
  )
})
