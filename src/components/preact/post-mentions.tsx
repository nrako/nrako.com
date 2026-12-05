import { useEffect, useState } from 'preact/hooks'

import LikesMark from '@/components/icons/LikesMark'
import PhHandsClapping from '@/components/icons/PhHandsClapping'
import TbArrowUpRight from '@/components/icons/TbArrowUpRight'
import TbHeart from '@/components/icons/TbHeart'
import TbHighlight from '@/components/icons/TbHighlight'
import TbLink from '@/components/icons/TbLink'
import { countNoun, formatCount } from '@/lib/intl'
import {
  annotations,
  type Listed,
  type MentionsAnswer,
  type Profile,
} from '@/lib/mentions'
import { passageWordsIn, readText } from '@/lib/passageText'
import { SITE_NAME } from '@/lib/site'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import { mentionRecord, RecordView } from './record-view.tsx'

/**
 * The words a passage names: whole when the post's text has them, else its
 * start and its end, the words between them being unknown
 */
export function passageWords(passage: TextDirective, text?: string): string {
  const whole = text === undefined ? undefined : passageWordsIn(text, passage)
  if (whole) return whole
  return passage.end ? `${passage.start} … ${passage.end}` : passage.start
}

/**
 * Words of the post a record picks out, quoted and linked to where they
 * are: the browser scrolls to them and highlights them. The link stays on
 * the site: underlined with dots. Words the post no longer has say so.
 */
export function PassageQuote({
  href,
  words,
  missing = false,
}: {
  href: string
  words: string
  missing?: boolean
}) {
  return (
    <blockquote className="my-3 border-l-2 border-(--rule) pl-4">
      <a
        href={href}
        className={`underline decoration-dotted${missing ? ' text-(--muted)' : ''}`}
      >
        {words}
      </a>
      {missing && (
        <span className="passage-missing">No longer in the post</span>
      )}
    </blockquote>
  )
}

/**
 * The link to a passage: on the page the record names, the post's or the
 * permalink of a version, which then shows the words as they were picked
 * out. On this page, its fragment alone.
 */
function passageLink(entry: Listed, passage: TextDirective): string {
  const fragment = textFragment(passage)
  if (!entry.address?.match(/^https?:\/\//)) return fragment
  const { pathname } = new URL(entry.address)
  return pathname === location.pathname ? fragment : `${pathname}${fragment}`
}

function Passage({
  entry,
  site,
  postText,
}: {
  entry: Listed
  site?: Profile
  /** The post's text, once read */
  postText?: string
}) {
  const missing = (passage: TextDirective) =>
    postText !== undefined && !passageWordsIn(postText, passage)
  return (
    <li className="my-6">
      <RecordView
        record={mentionRecord(entry)}
        site={site}
        passages={entry.passages?.map((passage) => (
          <PassageQuote
            key={JSON.stringify(passage)}
            href={passageLink(entry, passage)}
            words={passageWords(passage, postText)}
            missing={missing(passage)}
          />
        ))}
      />
    </li>
  )
}

/** How many of the annotations listed are marked in the text, if any */
function markedLine(marked: number, listed: number): string {
  if (marked === 0) return ''
  const which =
    marked < listed
      ? `${formatCount(marked)} of them`
      : listed === 1
        ? 'It'
        : 'All of them'
  return `${which} ${marked === 1 ? 'is' : 'are'} marked in the text.`
}

/**
 * The post's title and text as a browser searches them, once the page is
 * read: its list and the reactions are not the post
 */
function usePostText(): string | undefined {
  const [text, setText] = useState<string>()
  useEffect(() => {
    const post = [
      ...document.querySelectorAll('.post > header h1, .post-content'),
    ]
    if (post.length > 0) {
      setText(post.map((root) => readText(root).text).join('\n'))
    }
  }, [])
  return text
}

/**
 * What points at a post, as the site's endpoint answers it once the page is
 * shown, and whether it has: no answer until then, and when it does not
 * answer.
 */
export function useMentions(
  url: string,
): [answer: MentionsAnswer | undefined, settled: boolean] {
  const [mentions, setMentions] = useState<MentionsAnswer>()
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    let current = true
    void fetch(url)
      .then((response) =>
        response.ok ? (response.json() as Promise<MentionsAnswer>) : undefined,
      )
      .catch(() => undefined)
      .then((answer) => {
        if (!current) return
        setMentions(answer)
        setSettled(true)
      })
    return () => {
      current = false
    }
  }, [url])

  return [mentions, settled]
}

/** The popover of a post's likes, for its button */
const LIKES_ID = 'reactions-likes'

/**
 * One heart for the post: the recommendations of its document and the likes
 * of its announcement on Bluesky, added. An account that made both counts
 * twice. Pressed, it tells them apart in a popover, each with where a
 * reader adds theirs: the site has no sign-in to write either with.
 */
function PostLikes({
  recommendations,
  likes,
  recommend,
  announcement,
}: {
  recommendations: number
  likes: number
  /** The post's page in a reader that recommends it */
  recommend: string
  /** The announcement on Bluesky, when the post has one */
  announcement?: string
}) {
  const total = recommendations + likes
  // Placed under the button before it opens: a dialog takes the focus as it
  // opens, and the window would scroll to where it last was
  const place = (event: MouseEvent) => {
    const dialog = document.getElementById(LIKES_ID)
    if (!dialog || dialog.matches(':popover-open')) return
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect()
    dialog.style.top = `${button.bottom + scrollY + 8}px`
    dialog.style.left = `${button.left + scrollX}px`
  }
  return (
    <>
      <button
        type="button"
        className="reactions-recommended"
        popoverTarget={LIKES_ID}
        onClick={place}
      >
        <LikesMark />
        {formatCount(total)} {countNoun(total, 'like', 'likes')}
      </button>
      <dialog
        popover="auto"
        id={LIKES_ID}
        className="reactions-likes"
        aria-label="Likes of this post"
      >
        <ul>
          <li>
            <PhHandsClapping />
            <p>
              <strong>{formatCount(recommendations)}</strong>{' '}
              {countNoun(recommendations, 'recommendation', 'recommendations')}
              <small>of the article</small>
            </p>
            <a href={recommend} target="_blank" rel="noopener noreferrer">
              Recommend
              <TbArrowUpRight />
            </a>
          </li>
          {announcement && (
            <li>
              <TbHeart />
              <p>
                <strong>{formatCount(likes)}</strong>{' '}
                {countNoun(likes, 'like', 'likes')}
                <small>of the post that announces it</small>
              </p>
              <a href={announcement} target="_blank" rel="noopener noreferrer">
                Like
                <TbArrowUpRight />
              </a>
            </li>
          )}
        </ul>
      </dialog>
    </>
  )
}

/** Where the annotations listed under the counts are, for their button */
export const ANNOTATIONS_ID = 'reactions-annotations'

/**
 * The counts of what points at the post, one row: its likes open what they
 * are made of, its mentions to the site's list of them, and
 * its annotations open the list of them under the row
 */
export function MentionCounts({
  mentions,
  seeAll,
  recommend,
  likes = 0,
  announcement,
  annotated,
  open,
  onToggle,
}: {
  mentions: MentionsAnswer
  seeAll: string
  /** Where a reader recommends the post, off the site */
  recommend?: string
  /** The likes of the post's announcement on Bluesky */
  likes?: number
  /** Where the announcement is liked */
  announcement?: string
  /** How many mentions show their passages under the post */
  annotated: number
  /** Whether their list is open */
  open: boolean
  onToggle: () => void
}) {
  const { recommendations, mentions: mentioned } = mentions
  return (
    <div className="reactions-counts">
      {/* What a reader does to the post itself comes first, in the ink */}
      {recommendations !== undefined && recommend && (
        <PostLikes
          recommendations={recommendations}
          likes={likes}
          recommend={recommend}
          announcement={announcement}
        />
      )}
      {mentioned !== undefined && (
        <a href={seeAll}>
          <TbLink />
          {formatCount(mentioned)} {countNoun(mentioned, 'mention', 'mentions')}
        </a>
      )}
      {annotated > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={ANNOTATIONS_ID}
          onClick={onToggle}
        >
          <TbHighlight />
          {formatCount(annotated)}{' '}
          {countNoun(annotated, 'annotation', 'annotations')}
        </button>
      )}
    </div>
  )
}

/** Whether anything points at the post that the page has to say */
export function hasMentions(mentions: MentionsAnswer | undefined): boolean {
  return Boolean(
    mentions &&
    ((mentions.mentions ?? 0) > 0 ||
      (mentions.recommendations ?? 0) > 0 ||
      annotations(mentions.listed).length > 0),
  )
}

/**
 * The passages picked out by the accounts the site trusts, under the counts
 * of what points at the post, shown once their count is pressed
 */
export function MentionPassages({
  entries,
  site,
  seeAll,
  marked,
  mentions,
  open,
}: {
  entries: Listed[]
  site?: Profile
  seeAll: string
  /** How many of them have words marked in the text */
  marked: number
  /** The mentions listed; none: unread */
  mentions?: number
  open: boolean
}) {
  const postText = usePostText()
  if (entries.length === 0) return null
  return (
    <div id={ANNOTATIONS_ID} className="post-mention-passages" hidden={!open}>
      <p className="passage-about">
        Mentions that highlight words of this post. Only those {SITE_NAME}{' '}
        liked, or made by an account {SITE_NAME} follows, are listed here.{' '}
        {markedLine(marked, entries.length)}{' '}
        <a href={seeAll} className="underline">
          {mentions === undefined
            ? 'Every mention'
            : mentions === 1
              ? 'The mention'
              : `All ${formatCount(mentions)} mentions`}
        </a>{' '}
        {mentions === 1 ? 'is' : 'are'} listed on a page of their own.
      </p>
      <ul className="list-none p-0">
        {entries.map((entry) => (
          <Passage
            key={entry.uri}
            entry={entry}
            site={site}
            postText={postText}
          />
        ))}
      </ul>
    </div>
  )
}
