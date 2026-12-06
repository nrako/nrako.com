import type { GenericNode } from 'myst-common'
import { visit } from 'unist-util-visit'
import type { VFile } from 'vfile'

import { ZOOM_CLASS } from './imageZoom.ts'

/** The options of each directive read here, which MyST does not declare */
const OPTIONS: Record<string, string[]> = {
  image: ['target', 'zoom'],
  figure: ['zoom'],
}

/** An address of the web, or a path of the site */
function isTarget(target: string): boolean {
  if (target.startsWith('/') && !target.startsWith('//')) return true
  try {
    const { protocol } = new URL(target)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

/** Takes back MyST's warning of an option it does not declare */
function forgetWarning(file: VFile, node: GenericNode, option: string) {
  const reason = `unexpected option "${option}" provided (in ${node.name})`
  const { start, end } = node.position ?? {}
  file.messages = file.messages.filter(
    (message) =>
      message.reason !== reason ||
      (message.line ?? 0) < (start?.line ?? 0) ||
      (message.line ?? 0) > (end?.line ?? Infinity),
  )
}

/** The image of a directive's output, among its siblings */
function imageOf(node: GenericNode) {
  for (const parent of [node, ...(node.children ?? [])]) {
    const siblings: GenericNode[] = parent.children ?? []
    const index = siblings.findIndex((child) => child.type === 'image')
    if (index >= 0) return { siblings, index }
  }
  return undefined
}

/**
 * Two options of the `{image}` and `{figure}` directives that make their
 * image a link, which MyST's directives do not declare. MyST warns of them
 * and leaves them on the directive's node, where they are read once the
 * post is parsed, and the warnings taken back.
 *
 * - `:target:`, of `{image}`, docutils' option: the image leads to that
 *   address, an `http` or `https` address or a path of the site. Any other
 *   target leaves the image without a link, with a warning.
 * - `:zoom:`, a flag of the site's own: the image leads to its own file, in
 *   full size, which the post's page opens over itself (`ImageZoom.astro`).
 *   With a target too, the target wins, with a warning. The image is only
 *   marked here, and made a link by `zoomTransform`.
 */
export function imageLinks(tree: GenericNode, file: VFile) {
  visit(tree, 'mystDirective', (node: GenericNode) => {
    const options = OPTIONS[node.name ?? '']
    if (!options) return
    const given = options.filter((option) => node.options?.[option] != null)
    if (given.length === 0) return
    for (const option of given) forgetWarning(file, node, option)

    const found = imageOf(node)
    if (!found) return
    const { siblings, index } = found
    const image = siblings[index]

    let link: GenericNode | undefined
    if (node.options.target != null) {
      const target = String(node.options.target).trim()
      if (isTarget(target)) {
        link = { type: 'link', url: target }
      } else {
        file.message(
          `The target of an image is an http or https address or a path of the site, not "${target}"`,
          { place: node.position },
        )
      }
      if (node.options.zoom != null) {
        file.message(
          'An image with a target does not zoom: it leads to its target',
          { place: node.position },
        )
      }
    } else if (node.options.zoom != null) {
      // Made a link once MyST has made the figure of its children, which
      // would take a link for its caption (`zoomTransform`)
      image.zoom = true
    }
    if (link) siblings[index] = { ...link, children: [image] }
  })
}

/**
 * Makes each image marked `:zoom:` a link to its own file, which the post's
 * page opens over itself. Run once MyST's transforms have made the figures.
 */
export function zoomTransform(tree: GenericNode) {
  visit(
    tree,
    'image',
    (
      image: GenericNode,
      index: number | undefined,
      parent: GenericNode | undefined,
    ) => {
      const siblings = parent?.children
      if (!image.zoom || !siblings || index === undefined) return
      delete image.zoom
      siblings[index] = {
        type: 'link',
        url: image.url,
        data: {
          hProperties: { className: [ZOOM_CLASS], ariaHasPopup: 'dialog' },
        },
        children: [image],
      }
    },
  )
}
