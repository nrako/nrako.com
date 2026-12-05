import { useEffect, useState } from 'preact/hooks'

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
 * shown: undefined until then, and when it does not answer.
 */
export function useMentions(url: string): MentionsAnswer | undefined {
  const [mentions, setMentions] = useState<MentionsAnswer>()

  useEffect(() => {
    let current = true
    void fetch(url)
      .then((response) =>
        response.ok ? (response.json() as Promise<MentionsAnswer>) : undefined,
      )
      .catch(() => undefined)
      .then((answer) => {
        if (current) setMentions(answer)
      })
    return () => {
      current = false
    }
  }, [url])

  return mentions
}

/** The counts of what points at the post, each leading to the site's list */
export function MentionCounts({
  mentions,
  seeAll,
}: {
  mentions: MentionsAnswer
  seeAll: string
}) {
  const counts = [
    mentions.mentions !== undefined && {
      count: mentions.mentions,
      noun: countNoun(mentions.mentions, 'mention', 'mentions'),
    },
    mentions.recommendations !== undefined && {
      count: mentions.recommendations,
      noun: countNoun(
        mentions.recommendations,
        'recommendation',
        'recommendations',
      ),
    },
  ].filter((count) => count !== false)

  return counts.map(({ count, noun }) => (
    <a key={noun} href={seeAll} className="hover:underline">
      <span className="text-xl font-medium text-gray-600 dark:text-gray-300">
        {formatCount(count)}
      </span>{' '}
      {noun}
    </a>
  ))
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
 * The passages picked out by the accounts the site trusts, folded: they
 * come after the replies, which speak to the post
 */
export function MentionPassages({
  entries,
  site,
  seeAll,
  marked,
  mentions,
}: {
  entries: Listed[]
  site?: Profile
  seeAll: string
  /** How many of them have words marked in the text */
  marked: number
  /** The mentions listed; none: unread */
  mentions?: number
}) {
  const postText = usePostText()
  if (entries.length === 0) return null
  return (
    <details className="post-mention-passages">
      <summary className="cursor-pointer text-(--muted)">
        {formatCount(entries.length)}{' '}
        {countNoun(entries.length, 'reader annotation', 'reader annotations')}
      </summary>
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
    </details>
  )
}
