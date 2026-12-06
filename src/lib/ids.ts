/**
 * The ids of a post's page: the one given to a snippet without a label, the
 * link to each snippet, and the warning when two elements have the same id.
 */

import type { Element, ElementContent, Nodes, Root } from 'hast'
import { h } from 'hastscript'
import { createHtmlId } from 'myst-common'

import { ZOOM_DIALOG_ID } from './imageZoom.ts'
import { VERSION_LIST_ID } from './permalinks.ts'
import type { Messages } from './processor.ts'
import { DEMO_CLASS, textOf } from './tableOfContents.ts'

/** The ids the site itself has on a post's page, besides its authors' */
export const SITE_IDS = [
  'post-authors',
  'reactions',
  'reading-settings',
  'theme-toggle-button',
  'versions-button',
  VERSION_LIST_ID,
  ZOOM_DIALOG_ID,
]

/** What the ids of a post's authors start with (`author.tsx`) */
export const AUTHOR_ID_PREFIX = 'author-'

/** What a link to the place it stands at holds: the stylesheet draws a # */
export function anchorSign(): ElementContent[] {
  return [h('span.anchorsign', { ariaHidden: 'true' })]
}

/**
 * Rehype plugin: gives every snippet an `id`, its label's or else one made of
 * its caption, and the link to it that ends its caption. An `id` that is on
 * the page twice adds a warning to `messages`.
 *
 * Only an `id` made here is changed to be unique: the others are referred to.
 */
export function rehypeIds(messages: Messages) {
  return (tree: Root) => {
    const counts = new Map<string, number>()
    const figures: Element[] = []
    collect(tree, counts, figures)
    warn(counts, messages)

    const taken = new Set([...counts.keys(), ...SITE_IDS])
    for (const figure of figures) {
      const caption = find(
        figure,
        (element) => element.tagName === 'figcaption',
      )
      const paragraph = caption && find(caption, (el) => el.tagName === 'p')
      if (!paragraph) continue

      figure.properties.id ??= unique(captionId(paragraph), taken)
      const id = String(figure.properties.id)
      taken.add(id)
      paragraph.children.push(
        h('a', { href: `#${id}`, ariaHidden: 'true', tabIndex: -1 }, [
          ...anchorSign(),
        ]),
      )
    }
  }
}

function collect(
  node: Nodes,
  counts: Map<string, number>,
  figures: Element[],
  inDemo = false,
) {
  if (node.type === 'element') {
    const { id, className } = node.properties
    if (typeof id === 'string' && id) counts.set(id, (counts.get(id) ?? 0) + 1)

    const classes = Array.isArray(className) ? className : []
    if (!inDemo && node.tagName === 'figure' && classes.includes('snippet')) {
      figures.push(node)
    }
    // What a demo holds is its own, but for its ids, which are the page's
    inDemo ||= classes.includes(DEMO_CLASS)
  }
  if ('children' in node) {
    for (const child of node.children) collect(child, counts, figures, inDemo)
  }
}

function warn(counts: Map<string, number>, messages: Messages) {
  for (const [id, count] of counts) {
    const ofSite = SITE_IDS.includes(id) || id.startsWith(AUTHOR_ID_PREFIX)
    if (count === 1 && !ofSite) continue
    // MyST may have said so already: it knows some of the cases
    const known = messages.warnings?.some(
      ({ property, message }) =>
        property === 'identifier-is-unique' && message.includes(`"${id}"`),
    )
    if (known) continue
    messages.warnings ??= []
    messages.warnings.push({
      property: 'id-is-unique',
      message: ofSite
        ? `The id "${id}" is one the site has on a post's page`
        : `The id "${id}" is on the page ${count} times: a link to it leads to the first`,
    })
  }
}

/** The `id` a caption makes, or the snippet's number when it has no words */
function captionId(paragraph: Element): string {
  const [number, ...words] = paragraph.children
  // No text made of letters, as a caption in another script may be, makes none
  const slug = createHtmlId(`example-${words.map(textOf).join('').trim()}`)
  if (slug && slug !== 'example') return slug
  return `example-${/\d+/.exec(number ? textOf(number) : '')?.[0] ?? '1'}`
}

function unique(id: string, taken: Set<string>): string {
  let candidate = id
  for (let n = 2; taken.has(candidate); n++) candidate = `${id}-${n}`
  return candidate
}

function find(
  parent: Element,
  test: (element: Element) => boolean,
): Element | undefined {
  return parent.children.find(
    (child): child is Element => child.type === 'element' && test(child),
  )
}
