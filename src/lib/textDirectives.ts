/**
 * The text directives of a fragment (`#:~:text=…`), read and written without
 * any dependency: the browser islands use them too.
 */

/**
 * What separates the anchor of a fragment from its directives
 * (`#anchor:~:text=…`), which a browser reads and takes out of the address
 * before the page sees it.
 */
const DIRECTIVES = ':~:'

/**
 * A text directive (`text=prefix-,start,end,-suffix`): the passage of a page
 * a browser scrolls to and highlights. With an `end`, the passage runs from
 * `start` to `end` and the address does not hold what is between them.
 */
export interface TextDirective {
  prefix?: string
  start: string
  end?: string
  suffix?: string
}

/**
 * The text directives of a fragment, given without its `#`. A fragment can
 * have several (`text=one&text=another`): a browser highlights them all.
 */
export function textDirectives(fragment: string): TextDirective[] {
  const at = fragment.indexOf(DIRECTIVES)
  if (at === -1) return []

  return fragment
    .slice(at + DIRECTIVES.length)
    .split('&')
    .filter((directive) => directive.startsWith('text='))
    .flatMap((directive) => {
      const terms = directive.slice('text='.length).split(',')
      const prefix = terms[0]?.endsWith('-') ? terms.shift() : undefined
      const suffix = terms.at(-1)?.startsWith('-') ? terms.pop() : undefined
      const [start, end] = terms
      if (!start || terms.length > 2) return []

      try {
        return [
          {
            prefix: prefix && decodeURIComponent(prefix.slice(0, -1)),
            start: decodeURIComponent(start),
            end: end && decodeURIComponent(end),
            suffix: suffix && decodeURIComponent(suffix.slice(1)),
          },
        ]
      } catch {
        // Not percent-encoded as an address is: no browser reads it either
        return []
      }
    })
}

/** A term of a text directive, encoded so that `-`, `,` and `&` stay text */
function encodeTerm(term: string): string {
  return encodeURIComponent(term).replace(
    /[-,&]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

/** The fragment of an address that names a passage, with its `#` */
export function textFragment(directive: TextDirective): string {
  const terms = [
    directive.prefix && `${encodeTerm(directive.prefix)}-`,
    encodeTerm(directive.start),
    directive.end && encodeTerm(directive.end),
    directive.suffix && `-${encodeTerm(directive.suffix)}`,
  ].filter(Boolean)
  return `#:~:text=${terms.join(',')}`
}
