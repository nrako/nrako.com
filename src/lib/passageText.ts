/**
 * The text of a document as a browser searches it for a text fragment, read
 * from the DOM as the server reads a page's HTML (`readPage` in
 * `passages.ts`): one line per block, spaces collapsed, the same elements
 * left out. What is not rendered is left out too, as a browser leaves it,
 * which the server can only tell from the markup. Each character is kept with where it is in the document, so
 * that a passage found in the text is a `Range` over the post's own nodes.
 */

import { BLOCKS, rangesOf, UNSEARCHED } from './passageMatch.ts'
import type { TextDirective } from './textDirectives.ts'

/** A character of the text: a text node and an offset in it */
type Position = readonly [Text, number]

export interface DocumentText {
  /** One line per block, spaces collapsed */
  text: string
  /** Where each character of `text` is; none for a line break */
  at: (Position | undefined)[]
}

/**
 * Whether an element is not rendered, which a browser does not search: what
 * a stylesheet hides included, which the server cannot tell from the markup.
 * The content of `hidden="until-found"` and of a closed `<details>` is not
 * rendered either, and is searched: a browser shows it when it finds a
 * passage there.
 */
function notRendered(element: Element): boolean {
  return getComputedStyle(element).display === 'none'
}

/**
 * Reads the text of a node and everything in it. `styles: false` for a
 * document that is not shown (one parsed from a page's HTML), which has no
 * styles to read: what its markup hides is left out, as the server does.
 */
export function readText(
  root: Node,
  { styles = true }: { styles?: boolean } = {},
): DocumentText {
  const lines: { text: string; at: (Position | undefined)[] }[] = []
  let raw: { character: string; at?: Position }[] = []

  // The block's line, its spaces collapsed as `readPage` collapses them
  const flush = () => {
    const line: { text: string; at: (Position | undefined)[] } = {
      text: '',
      at: [],
    }
    // A run of spaces after a character: one space, where the run starts
    let space: { at?: Position } | undefined
    for (const { character, at } of raw) {
      if (/\s/.test(character)) {
        if (line.text) space ??= { at }
        continue
      }
      if (space) {
        line.text += ' '
        line.at.push(space.at)
        space = undefined
      }
      line.text += character
      line.at.push(at)
    }
    if (line.text) lines.push(line)
    raw = []
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node as Text
      // Text that takes room and is not drawn is not searched
      const parent = text.parentElement
      if (
        styles &&
        parent &&
        getComputedStyle(parent).visibility === 'hidden'
      ) {
        return
      }
      for (let index = 0; index < text.data.length; index++) {
        raw.push({ character: text.data[index], at: [text, index] })
      }
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const element = node as Element
    const tag = element.localName
    if (UNSEARCHED.has(tag) || (styles && notRendered(element))) return
    // A line break is a space; it has no character of its own to mark
    if (tag === 'br') raw.push({ character: ' ' })

    const block = BLOCKS.has(tag)
    if (block) flush()
    for (const child of element.childNodes) walk(child)
    if (block) flush()
  }

  walk(root)
  flush()

  const text = lines.map((line) => line.text).join('\n')
  // A line break between two lines is no character of the document
  const at: (Position | undefined)[] = []
  lines.forEach((line, index) => {
    if (index > 0) at.push(undefined)
    at.push(...line.at)
  })
  return { text, at }
}

/**
 * The words a text directive names, as a `Range`: the first place in the
 * text, as a browser finds it, only when it is within `within`. A passage
 * found first elsewhere (in the title, say) is not where a link to it
 * leads, and one not found is not marked.
 */
export function passageRange(
  { text, at }: DocumentText,
  directive: TextDirective,
  within: Node,
): Range | undefined {
  const { value: found } = rangesOf(text, directive).next()
  if (!found) return undefined
  // A passage starts and ends with a character of a line
  let { from, to } = found
  while (from < to && !at[from]) from += 1
  while (to > from && !at[to - 1]) to -= 1
  const start = at[from]
  const end = at[to - 1]
  if (!start || !end) return undefined
  if (!within.contains(start[0]) || !within.contains(end[0])) return undefined

  const range = document.createRange()
  range.setStart(start[0], start[1])
  range.setEnd(end[0], end[1] + 1)
  return range
}

/**
 * Whether the words a text directive names are anywhere in these elements:
 * those of a passage edited out since are not
 */
export function hasPassage(roots: Node[], directive: TextDirective): boolean {
  const text = roots.map((root) => readText(root).text).join('\n')
  return !rangesOf(text, directive).next().done
}

/**
 * The words a text directive names in a text, whole, as a browser would
 * highlight them; undefined when the text does not have them
 */
export function passageWordsIn(
  text: string,
  directive: TextDirective,
): string | undefined {
  const { value } = rangesOf(text, directive).next()
  return value && text.slice(value.from, value.to)
}
