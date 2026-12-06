import type { GenericNode } from 'myst-common'
import { visit } from 'unist-util-visit'
import type { VFile } from 'vfile'

const UNDECLARED = 'unexpected option "target" provided (in image)'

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

/**
 * `:target:` of the `{image}` directive, the option docutils gives it: the
 * image is a link to that address. MyST's directive does not declare it, so
 * MyST warns of it and leaves it on the directive's node, where it is read
 * here once the post is parsed, and the warning taken back.
 *
 * A target that is neither an `http` or `https` address nor a path of the
 * site leaves the image without a link, with a warning.
 */
export function imageTargets(tree: GenericNode, file: VFile) {
  visit(tree, 'mystDirective', (node: GenericNode) => {
    if (node.name !== 'image' || node.options?.target === undefined) return
    const { start, end } = node.position ?? {}
    file.messages = file.messages.filter(
      (message) =>
        message.reason !== UNDECLARED ||
        (message.line ?? 0) < (start?.line ?? 0) ||
        (message.line ?? 0) > (end?.line ?? Infinity),
    )

    const target = String(node.options.target).trim()
    if (!isTarget(target)) {
      file.message(
        `The target of an image is an http or https address or a path of the site, not "${target}"`,
        { place: node.position },
      )
      return
    }
    node.children = [{ type: 'link', url: target, children: node.children }]
  })
}
