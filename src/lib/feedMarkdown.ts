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

import { ZOOM_CLASS } from './imageZoom.ts'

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
 * - a post of Bluesky or of X, which is a line that says who posted it and when, then
 *   its text as a block quotation (`networkPost`);
 * - a note's ways back to where it is called, a comment and a drawing (`svg`),
 *   which are left out;
 * - the title of a link that repeats its text, which is left out;
 * - an image marked `:zoom:`, which is its image without the link to its own
 *   file: a reader opens the image itself, and some show no image in a link.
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

  for (const post of document.querySelectorAll('figure.network-post')) {
    // The post one quotes goes with it
    if (post.parentElement?.closest('.network-post')) continue
    post.replaceWith(...networkPost(post))
  }

  for (const link of document.querySelectorAll(`a.${ZOOM_CLASS}`)) {
    link.replaceWith(...link.childNodes)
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

/**
 * A post of Bluesky or of X, or a note of margin.at, as every reader renders
 * it: none shows one from an address in a text, and one of them keeps
 * nothing of a block quotation but its paragraphs. So the quotation is the
 * post's text alone, under the line that says who posted it and leads to it
 * and, for a note, the line of the page it is about and the words it picks
 * out of it; what the post shows with its text follows as paragraphs: its pictures, the page it links
 * to as its title and its host, and the post it quotes, set the same way
 * after the word "Quoting", then what its network counted of it and, for a
 * post shown from its copy, the line that says so.
 */
function networkPost(figure: Element, quoted = false): Element[] {
  const document = figure.ownerDocument
  const paragraph = (...content: (Node | string)[]) => {
    const p = document.createElement('p')
    p.append(...content)
    return p
  }
  const child = (name: string) =>
    [...figure.children].find((element) => element.localName === name)

  const caption = child('figcaption')
  const quotation = child('blockquote')
  // What its network counted of it, last, as its embed has them, and what
  // the site says of a post shown from its copy
  const counted = [...figure.children].flatMap((element) =>
    element.localName === 'p'
      ? [element]
      : // A note's counts, set on a line with what is done to it
        element.matches('.network-post-foot')
        ? [...element.children].filter((part) => part.localName === 'p')
        : [],
  )
  const lines = caption
    ? [paragraph(...(quoted ? ['Quoting '] : []), ...caption.childNodes)]
    : []
  if (!quotation) return [...lines, ...counted]

  const shown: Element[] = []
  // As they are now: a part that is set elsewhere leaves the quotation
  for (const part of Array.from(quotation.children)) {
    if (part.matches('.network-post-target')) {
      const page = part.querySelector('.network-post-target-page a')
      const passage = part.querySelector('.network-post-passage a')
      if (page) {
        lines.push(
          paragraph('On ', page, ...(passage ? [': “', passage, '”'] : [])),
        )
      }
    } else if (part.matches('.network-post-kind')) {
      lines.push(paragraph(...part.childNodes))
    } else if (part.matches('.network-post-media')) {
      shown.push(...[...part.children].map((picture) => paragraph(picture)))
    } else if (part.matches('.network-post-card')) {
      const title = part.querySelector('.network-post-card-title a')
      const host = part.querySelector('.network-post-card-host')?.textContent
      if (title) shown.push(paragraph(title, host ? `, ${host}` : ''))
    } else if (part.matches('figure.network-post')) {
      shown.push(...networkPost(part, true))
    } else {
      continue
    }
    part.remove()
  }
  return [
    ...lines,
    ...(quotation.children.length > 0 ? [quotation] : []),
    ...shown,
    ...counted,
  ]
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
