import { useEffect, useRef, useState } from 'preact/hooks'

import TbEyeOff from '@/components/icons/TbEyeOff'
import TbHelpCircle from '@/components/icons/TbHelpCircle'
import TbX from '@/components/icons/TbX'
import TextSize from '@/components/icons/TextSize'
import type { Entry, Profile } from '@/lib/mentions'
import { passageRange, readText } from '@/lib/passageText'
import {
  applyReadingSetting,
  READING_SETTINGS_ID,
  readingSettings,
  readReadingSetting,
} from '@/lib/reading'

import { Byline, EntryText } from './post-mentions.tsx'

/** The name the marks are painted under (`::highlight(passage-marks)`) */
const HIGHLIGHT = 'passage-marks'
/**
 * The words two passages pick out, and three or more, painted over the
 * marks a step stronger each (`::highlight(passage-marks-2)`, `-3`)
 */
const DEPTHS = ['passage-marks-2', 'passage-marks-3']
/** The marks under the mouse, which a press would open, over the rest */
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

/** A point of the text, as a range that starts and ends there */
function point(node: Node, offset: number): Range {
  const range = document.createRange()
  range.setStart(node, offset)
  return range
}

/**
 * The stretches of words that two passages pick out, then three or more:
 * the text cut at every start and end of a passage, each piece counted by
 * the passages that hold it
 */
function overlaps(ranges: Range[]): [Range[], Range[]] {
  const before = (a: Range, b: Range) =>
    a.compareBoundaryPoints(Range.START_TO_START, b)
  const points = ranges
    .flatMap((range) => [
      point(range.startContainer, range.startOffset),
      point(range.endContainer, range.endOffset),
    ])
    .sort(before)
    .filter((cut, index, all) => index === 0 || before(all[index - 1], cut))

  const two: Range[] = []
  const more: Range[] = []
  points.slice(1).forEach((end, index) => {
    const start = points[index]
    const depth = ranges.filter(
      (range) =>
        range.compareBoundaryPoints(Range.START_TO_START, start) <= 0 &&
        range.compareBoundaryPoints(Range.START_TO_END, end) >= 0,
    ).length
    if (depth < 2) return
    const piece = document.createRange()
    piece.setStart(start.startContainer, start.startOffset)
    piece.setEnd(end.startContainer, end.startOffset)
    if (piece.toString().trim() === '') return
    ;(depth === 2 ? two : more).push(piece)
  })
  return [two, more]
}

/**
 * The words every range holds, which the records listed together share:
 * all hold the point pressed, so there are some
 */
function shared(ranges: Range[]): Range[] {
  if (ranges.length === 0) return []
  const common = ranges[0].cloneRange()
  for (const range of ranges.slice(1)) {
    if (range.compareBoundaryPoints(Range.START_TO_START, common) > 0) {
      common.setStart(range.startContainer, range.startOffset)
    }
    if (range.compareBoundaryPoints(Range.END_TO_END, common) < 0) {
      common.setEnd(range.endContainer, range.endOffset)
    }
  }
  return common.collapsed ? [] : [common]
}

/** How long the annotations just hidden can be shown again from the toast */
const UNDO_DELAY = 6000

/** Whether the reader keeps the annotations shown (the "Tt" menu) */
function annotationsShown(): boolean {
  return readReadingSetting('annotations') === 'shown'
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
 * or a screen reader: a painted mark is no element to stop on. The reader
 * can hide the annotations, from the panel or the "Tt" menu: nothing is
 * then painted, and a press opens nothing.
 */
export default function PassageMarks({
  entries,
  site,
  onMarked,
}: {
  entries: Entry[]
  site?: Profile
  /** Told how many records have words marked in the text */
  onMarked?: (count: number) => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  // Accents the words of a record of the panel, or none
  const showRecordRef = useRef<((entry?: Entry) => void) | undefined>(undefined)
  const [open, setOpen] = useState<Entry[]>([])
  const [help, setHelp] = useState(false)
  // Hidden from the panel a moment ago: the toast offers to undo it
  const [undoable, setUndoable] = useState(false)
  const undoTimerRef = useRef(0)
  useEffect(() => () => clearTimeout(undoTimerRef.current), [])

  const hideAll = () => {
    applyReadingSetting('annotations', 'hidden')
    panel.current?.hidePopover()
    setUndoable(true)
    clearTimeout(undoTimerRef.current)
    undoTimerRef.current = window.setTimeout(
      () => setUndoable(false),
      UNDO_DELAY,
    )
  }
  const undo = () => {
    applyReadingSetting('annotations', 'shown')
    setUndoable(false)
    clearTimeout(undoTimerRef.current)
  }

  useEffect(() => {
    const content = document.querySelector('.post-content')
    const marked = entries.filter((entry) => entry.marked)
    if (!content || marked.length === 0 || !('highlights' in CSS)) return

    const marks = findMarks(marked, content)
    onMarked?.(new Set(marks.map(({ entry }) => entry)).size)
    if (marks.length === 0) return
    // Words two records pick out are painted once, and again a step
    // stronger for each record up to three
    const ranges = marks.map(({ range }) => range)
    const painted = new Highlight(...ranges)
    const deeper = overlaps(ranges).map((pieces, index) => {
      const layer = new Highlight(...pieces)
      layer.priority = index + 1
      return layer
    })

    /**
     * The marks at a point of the window, and the rectangle of words it is
     * in. A caret from the point snaps to the nearest letter, past the end
     * of a line: the rectangles of the words say whether they are under it.
     */
    const marksAt = (event: MouseEvent) => {
      const target = event.target
      if (!annotationsShown() || !(target instanceof Element)) return undefined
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

    // Under the mouse, the words the marks there share turn to the accent
    // and the pointer to a hand: they can be pressed. Once a frame at most.
    const hovered = new Highlight()
    hovered.priority = DEPTHS.length + 1

    const root = content as HTMLElement
    // Painted while the annotations are shown, at once as the setting changes
    const paint = () => {
      if (annotationsShown()) {
        CSS.highlights.set(HIGHLIGHT, painted)
        DEPTHS.forEach((name, index) => CSS.highlights.set(name, deeper[index]))
        CSS.highlights.set(HOVERED, hovered)
        return
      }
      for (const name of [HIGHLIGHT, ...DEPTHS, HOVERED]) {
        CSS.highlights.delete(name)
      }
      hovered.clear()
      root.style.cursor = ''
    }
    paint()
    const setting = new MutationObserver(paint)
    setting.observe(document.documentElement, {
      attributeFilter: [readingSettings.annotations.attribute],
    })
    let frame = 0
    // The words pressed keep the accent while their panel is open; a record
    // of the panel under the mouse or the focus takes it, its words whole
    let pressed: Range[] = []
    let pointed: Range[] = []
    let record: Range[] = []
    const accent = () => {
      hovered.clear()
      const accented = record.length > 0 ? record : [...pressed, ...pointed]
      for (const range of accented) hovered.add(range)
    }
    showRecordRef.current = (entry) => {
      record = marks
        .filter((mark) => mark.entry === entry)
        .map(({ range }) => range)
      accent()
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const found = marksAt(event)
        pointed = shared(found?.under.map(({ range }) => range) ?? [])
        accent()
        root.style.cursor = found ? 'pointer' : ''
      })
    }
    const onToggle = () => {
      if (panel.current?.matches(':popover-open')) return
      pressed = []
      record = []
      accent()
    }

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return
      // Selecting text opens nothing
      if (!(getSelection()?.isCollapsed ?? true)) return
      const found = marksAt(event)
      if (!found || !panel.current) return
      const { under, at } = found
      pressed = shared(under.map(({ range }) => range))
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
      showRecordRef.current = undefined
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointermove', onMove)
      setting.disconnect()
      cancelAnimationFrame(frame)
      root.style.cursor = ''
      for (const name of [HIGHLIGHT, ...DEPTHS, HOVERED]) {
        CSS.highlights.delete(name)
      }
    }
  }, [entries, onMarked])

  return (
    <>
      <div
        ref={panel}
        popover="auto"
        className="passage-panel not-prose"
        aria-label="Annotations of these words"
        onToggle={(event) => {
          if ((event as ToggleEvent).newState !== 'closed') return
          setOpen([])
          setHelp(false)
        }}
      >
        <button
          type="button"
          className="passage-panel-close"
          aria-label="Close"
          onClick={() => panel.current?.hidePopover()}
        >
          <TbX />
        </button>
        <ul className="list-none p-0">
          {open.map((entry) => (
            <li
              key={entry.uri}
              onPointerEnter={() => showRecordRef.current?.(entry)}
              onPointerLeave={() => showRecordRef.current?.()}
              onFocusIn={() => showRecordRef.current?.(entry)}
              onFocusOut={() => showRecordRef.current?.()}
            >
              <Byline entry={entry} site={site} />
              <EntryText entry={entry} />
            </li>
          ))}
        </ul>
        {/* The site's own controls, below the records and quieter than them */}
        <footer className="passage-panel-footer">
          <div>
            <button
              type="button"
              className="passage-panel-hide"
              onClick={hideAll}
            >
              <TbEyeOff />
              Hide annotations
            </button>
            <button
              type="button"
              aria-label="About annotations"
              aria-expanded={help}
              aria-controls="passage-panel-help"
              onClick={() => setHelp(!help)}
            >
              <TbHelpCircle />
            </button>
          </div>
          <p id="passage-panel-help" hidden={!help}>
            Annotations are the words of the post that readers picked out, and
            what they wrote of them. You can show or hide them in the reading
            settings at the top of the page{' '}
            <button
              type="button"
              className="passage-panel-settings"
              popoverTarget={READING_SETTINGS_ID}
              aria-label="Open the reading settings"
              onClick={() => {
                // The menu takes the panel's place, at the top of the page
                panel.current?.hidePopover()
                scrollTo({
                  top: 0,
                  behavior: matchMedia('(prefers-reduced-motion: reduce)')
                    .matches
                    ? 'instant'
                    : 'smooth',
                })
              }}
            >
              <TextSize />
            </button>
            .
          </p>
        </footer>
      </div>
      <output className="passage-toast">
        {undoable && (
          <>
            Annotations hidden
            <button type="button" onClick={undo}>
              Undo
            </button>
          </>
        )}
      </output>
    </>
  )
}
