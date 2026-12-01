/**
 * A post's feed entry as GFM, for the readers that show a post's text from its
 * record.
 */

import type { Nodes as HastNodes } from 'hast'
import { toMdast } from 'hast-util-to-mdast'
import { parseHTML } from 'linkedom'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown, gfmToMarkdown } from 'mdast-util-gfm'
import { toMarkdown } from 'mdast-util-to-markdown'
import { gfm } from 'micromark-extension-gfm'
import rehypeParse from 'rehype-parse'
import { unified } from 'unified'
import { EXIT, visit } from 'unist-util-visit'

/**
 * The GFM of a post's HTML as a feed carries it (`feedContent`).
 *
 * The readers do not agree beyond CommonMark and GFM's tables and deletions,
 * so the text uses nothing else: no HTML, no note, callout or math syntax.
 * What Markdown has a word for is converted as it comes, and the rest is its
 * text, but for:
 * - a line of code marked removed or added, which starts with `-` or `+`;
 * - math, which is its TeX source as code;
 * - a callout, which is a block quotation that starts with its title;
 * - a note's ways back to where it is called, a comment and a drawing (`svg`),
 *   which are left out;
 * - the title of a link that repeats its text, which is left out.
 */
export function feedMarkdown(html: string): string {
  const { document } = parseHTML(`<html><body>${html}</body></html>`)

  for (const line of document.querySelectorAll('pre .line.diff')) {
    line.prepend(line.classList.contains('remove') ? '-' : '+')
  }

  // A block first: the formula it holds goes with it
  for (const math of document.querySelectorAll('.katex-display')) {
    const pre = document.createElement('pre')
    const code = document.createElement('code')
    code.className = 'language-tex'
    code.textContent = texSource(math)
    pre.append(code)
    math.replaceWith(pre)
  }
  // KaTeX leaves a formula it cannot read as its source
  for (const math of document.querySelectorAll('.katex, .katex-error')) {
    const code = document.createElement('code')
    code.textContent = texSource(math)
    math.replaceWith(code)
  }

  for (const callout of document.querySelectorAll('aside.admonition')) {
    const quotation = document.createElement('blockquote')
    quotation.append(...callout.childNodes)
    callout.replaceWith(quotation)
  }

  const unread = 'a[data-footnote-backref], svg'
  for (const element of document.querySelectorAll(unread)) element.remove()

  for (const link of document.querySelectorAll('a[title]')) {
    if (link.getAttribute('title') === link.textContent?.trim()) {
      link.removeAttribute('title')
    }
  }

  const tree: HastNodes = unified()
    .use(rehypeParse, { fragment: true })
    .parse(document.body.innerHTML)

  return toMarkdown(
    toMdast(tree, { nodeHandlers: { comment: () => undefined } }),
    {
      extensions: [gfmToMarkdown()],
      bullet: '-',
      fences: true,
      // A dollar is math to one of the readers
      unsafe: [{ character: '$', inConstruct: 'phrasing' }],
    },
  )
}

function texSource(math: Element): string {
  const source = math.querySelector('annotation[encoding="application/x-tex"]')
  return (source ?? math).textContent ?? ''
}

/** The first raw HTML of a GFM text, if it has some */
export function rawHtml(markdown: string): string | undefined {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })
  let found: string | undefined
  visit(tree, 'html', ({ value }) => {
    found = value
    return EXIT
  })
  return found
}
