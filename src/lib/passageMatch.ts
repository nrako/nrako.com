/**
 * The rule by which a text directive finds its passage in a page's text, as
 * the browsers match it, and what of the markup that text is read from. No
 * dependency: the server reads a page's HTML with it (`passages.ts`), and the
 * browser the post's own text (`passageText.ts`).
 */

import type { TextDirective } from './textDirectives.ts'

/** Elements whose text a browser does not search, or that hold none to read */
export const UNSEARCHED = new Set([
  'audio',
  'canvas',
  'embed',
  'head',
  'iframe',
  'math',
  'noscript',
  'object',
  'script',
  'select',
  'style',
  'svg',
  'template',
  'textarea',
  'video',
])

/** Elements that are blocks: a term of a text directive does not cross one */
export const BLOCKS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'caption',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

/** An inline style that hides its element */
export const HIDING_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i

const WORD = /[\p{L}\p{N}]/u

/** Whether a word ends or starts at an index: no word runs across it */
function wordBoundary(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return true
  return !(WORD.test(text[index - 1]) && WORD.test(text[index]))
}

/** Where a term is found as whole words, from an index on */
function* occurrences(text: string, term: string, from: number) {
  for (
    let at = text.indexOf(term, from);
    at !== -1;
    at = text.indexOf(term, at + 1)
  ) {
    if (wordBoundary(text, at) && wordBoundary(text, at + term.length)) {
      yield at
    }
  }
}

/** A text without its case, when that keeps every character at its index */
function caseless(text: string): string {
  const lower = text.toLowerCase()
  return lower.length === text.length ? lower : text
}

/**
 * Where a text directive finds a passage in a page's text (`Page.text`, one
 * line per block): from an index to another, the first place first.
 *
 * This follows the browsers' matching in what the markup can tell: whole
 * words, without case, a term within one block, a passage from its start to
 * the first end after it, a prefix and a suffix around it. Accents are
 * compared as written.
 */
export function* rangesOf(
  text: string,
  directive: TextDirective,
): Generator<{ from: number; to: number }> {
  const searched = caseless(text)
  const start = caseless(directive.start)
  if (!start) return

  for (const from of occurrences(searched, start, 0)) {
    let to = from + start.length

    if (directive.end) {
      const { value: end } = occurrences(
        searched,
        caseless(directive.end),
        to,
      ).next()
      // No end after this start, so none after a later one
      if (end === undefined) return
      to = end + directive.end.length
    }

    if (
      directive.prefix &&
      !searched.slice(0, from).trimEnd().endsWith(caseless(directive.prefix))
    ) {
      continue
    }
    if (
      directive.suffix &&
      !searched.slice(to).trimStart().startsWith(caseless(directive.suffix))
    ) {
      continue
    }

    yield { from, to }
  }
}
