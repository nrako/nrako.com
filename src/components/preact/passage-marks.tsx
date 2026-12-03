import { useEffect, useRef, useState } from 'preact/hooks'

import type { Entry } from '@/lib/mentions'
import { passageRange, readText } from '@/lib/passageText'

import { Byline, EntryText } from './post-mentions.tsx'

/** The name the marks are painted under (`::highlight(passage-marks)`) */
const HIGHLIGHT = 'passage-marks'
/** The marks under the mouse, which a press would open */
const HOVERED = 'passage-marks-hover'

/** A press inside one of these does what it does, and opens nothing */
const CONTROLS =
  'a, button, input, select, textarea, label, summary, [contenteditable]'
/**
 * Words wholly within one of these, a snippet's button say, are no text of
 * the post to mark, and could never be pressed: the list under the post
 * has them. A link's are: the words of a sentence, which a passage that
 * spills past it is pressed from.
 */
const UNMARKED =
  'button, input, select, textarea, label, summary, [contenteditable]'

interface Mark {
  range: Range
  entry: Entry
}

/** The marks of the post's text, for each passage marked that it has */
function findMarks(entries: Entry[], content: Element): Mark[] {
  // A browser searches the whole document: words that come first in the
  // title are not the ones a link to the passage leads to
  const text = readText(document.body)
  return entries.flatMap((entry) =>
    entry.passages.flatMap((passage) => {
      const range = passageRange(text, passage, content)
      if (!range) return []
      const within = range.commonAncestorContainer
      const element = within instanceof Element ? within : within.parentElement
      return element?.closest(UNMARKED) ? [] : [{ range, entry }]
    }),
  )
}

function contains(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * The passages marked in the post's text: painted over its words with the
 * CSS Custom Highlight API, which adds no element to the post. A press on a
 * mark opens a panel that says who picked the words out, where, when and
 * what they wrote, every record on those words listed together. A browser
 * without the API shows the list under the post alone, as does a keyboard
 * or a screen reader: a painted mark is no element to stop on.
 */
export default function PassageMarks({ entries }: { entries: Entry[] }) {
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<Entry[]>([])

  useEffect(() => {
    const content = document.querySelector('.post-content')
    const marked = entries.filter((entry) => entry.marked)
    if (!content || marked.length === 0 || !('highlights' in CSS)) return

    const marks = findMarks(marked, content)
    if (marks.length === 0) return
    // Words two records pick out are painted once
    const painted = new Highlight(...marks.map(({ range }) => range))

    /**
     * The marks at a point of the window, and the rectangle of words it is
     * in. A caret from the point snaps to the nearest letter, past the end
     * of a line: the rectangles of the words say whether they are under it.
     */
    const marksAt = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return undefined
      // A link or a control within a mark does what it does
      if (!content.contains(target) || target.closest(CONTROLS)) return
      const { clientX: x, clientY: y } = event
      let at: DOMRect | undefined
      const under = marks.filter(({ range }) =>
        [...range.getClientRects()].some((rect) => {
          if (!contains(rect, x, y)) return false
          at ??= rect
          return true
        }),
      )
      return at ? { under, at } : undefined
    }

    // Under the mouse, a mark turns to the accent and the pointer to a
    // hand: it can be pressed. Once a frame at most.
    const hovered = new Highlight()
    hovered.priority = 1

    CSS.highlights.set(HIGHLIGHT, painted)
    CSS.highlights.set(HOVERED, hovered)
    const root = content as HTMLElement
    let frame = 0
    // The marks pressed keep the accent while their panel is open
    let pressed: Range[] = []
    let pointed: Range[] = []
    const accent = () => {
      hovered.clear()
      for (const range of [...pressed, ...pointed]) hovered.add(range)
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const found = marksAt(event)
        pointed = found?.under.map(({ range }) => range) ?? []
        accent()
        root.style.cursor = found ? 'pointer' : ''
      })
    }
    const onToggle = () => {
      if (panel.current?.matches(':popover-open')) return
      pressed = []
      accent()
    }

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return
      // Selecting text opens nothing
      if (!(getSelection()?.isCollapsed ?? true)) return
      const found = marksAt(event)
      if (!found || !panel.current) return
      const { under, at } = found
      pressed = under.map(({ range }) => range)
      accent()

      setOpen([...new Set(under.map(({ entry }) => entry))])
      const element = panel.current
      element.showPopover()
      // Under the words pressed, in the page: it scrolls with them
      const width = element.offsetWidth
      const left = Math.min(
        Math.max(at.left, 8),
        document.documentElement.clientWidth - width - 8,
      )
      element.style.left = `${left + scrollX}px`
      element.style.top = `${at.bottom + scrollY + 6}px`
    }

    document.addEventListener('click', onClick)
    document.addEventListener('pointermove', onMove)
    panel.current?.addEventListener('toggle', onToggle)
    const element = panel.current
    return () => {
      element?.removeEventListener('toggle', onToggle)
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(frame)
      root.style.cursor = ''
      CSS.highlights.delete(HIGHLIGHT)
      CSS.highlights.delete(HOVERED)
    }
  }, [entries])

  return (
    <div
      ref={panel}
      popover="auto"
      className="passage-panel not-prose"
      aria-label="Who picked out these words"
      onToggle={(event) => {
        if ((event as ToggleEvent).newState === 'closed') setOpen([])
      }}
    >
      <ul className="list-none p-0">
        {open.map((entry) => (
          <li key={entry.uri}>
            <Byline entry={entry} />
            <EntryText entry={entry} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="passage-panel-close"
        onClick={() => panel.current?.hidePopover()}
      >
        Close
      </button>
    </div>
  )
}
