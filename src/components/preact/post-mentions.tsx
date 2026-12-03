import { useEffect, useState } from 'preact/hooks'

import { formatDay } from '@/lib/days'
import { countNoun, formatCount } from '@/lib/intl'
import { type Entry, type MentionsAnswer } from '@/lib/mentions'
import { hasPassage } from '@/lib/passageText'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import Avatar from './avatar.tsx'

/** The words a passage names: those between its start and end are unknown */
function passageWords({ start, end }: TextDirective): string {
  return end ? `${start} … ${end}` : start
}

/** Who picked out a passage, where and when, as one line */
export function Byline({ entry }: { entry: Entry }) {
  const name = entry.displayName || entry.handle || entry.author
  return (
    // One line while there is room: on a phone the source and the date go
    // to the next, and the name is cut only when it is longer than a line
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-(--muted)">
      <Avatar src={entry.avatar} name={name} />
      <a
        href={`https://bsky.app/profile/${entry.author}`}
        target="_blank"
        rel="noopener noreferrer"
        className="max-w-full min-w-0 truncate font-medium text-current hover:underline"
      >
        {name}
      </a>
      <span className="flex-none" aria-hidden="true">
        ·
      </span>
      <a
        href={entry.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex-none hover:underline"
      >
        {entry.source}
      </a>
      {entry.createdAt && (
        <>
          <span className="flex-none" aria-hidden="true">
            ·
          </span>
          <time className="flex-none" dateTime={entry.createdAt}>
            {formatDay(entry.createdAt)}
          </time>
        </>
      )}
    </div>
  )
}

/** What the author of a passage wrote with it */
export function EntryText({ entry }: { entry: Entry }) {
  if (!entry.text) return null
  return (
    <p className="my-3 wrap-break-word text-gray-600 dark:text-gray-300">
      {entry.text}
    </p>
  )
}

/**
 * The link to a passage: on the page the record names, the post's or the
 * permalink of a version, which then shows the words as they were picked
 * out. On this page, its fragment alone.
 */
function passageLink(entry: Entry, passage: TextDirective): string {
  const fragment = textFragment(passage)
  if (!entry.address?.match(/^https?:\/\//)) return fragment
  const { pathname } = new URL(entry.address)
  return pathname === location.pathname ? fragment : `${pathname}${fragment}`
}

function Passage({
  entry,
  missing,
}: {
  entry: Entry
  missing: (passage: TextDirective) => boolean
}) {
  return (
    <li className="my-6">
      <Byline entry={entry} />
      {entry.passages.map((passage) => (
        <blockquote
          key={JSON.stringify(passage)}
          className="my-3 border-l-2 border-(--rule) pl-4"
        >
          {/* The browser scrolls to these words and highlights them. It
              stays on the site: underlined with dots */}
          <a
            href={passageLink(entry, passage)}
            className={`underline decoration-dotted${missing(passage) ? ' text-(--muted)' : ''}`}
          >
            {passageWords(passage)}
          </a>
          {missing(passage) && (
            <span className="passage-missing">No longer in the post</span>
          )}
        </blockquote>
      ))}
      <EntryText entry={entry} />
    </li>
  )
}

/**
 * Whether the post's title and text no longer have a passage's words,
 * once the page is read: its list and the reactions are not the post
 */
function useMissing(entries: Entry[]): (passage: TextDirective) => boolean {
  const [missing, setMissing] = useState<Set<string>>(new Set())
  useEffect(() => {
    const post = [
      ...document.querySelectorAll('.post > header h1, .post-content'),
    ]
    if (post.length === 0) return
    setMissing(
      new Set(
        entries
          .flatMap((entry) => entry.passages)
          .filter((passage) => !hasPassage(post, passage))
          .map((passage) => JSON.stringify(passage)),
      ),
    )
  }, [entries])
  return (passage) => missing.has(JSON.stringify(passage))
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

/** The counts of what points at the post, each leading to all of it */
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
    <a
      key={noun}
      href={seeAll}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:underline"
    >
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
      mentions.shown.length > 0),
  )
}

/**
 * The passages picked out by the accounts the site trusts, folded: they
 * come after the replies, which speak to the post
 */
export function MentionPassages({ entries }: { entries: Entry[] }) {
  const missing = useMissing(entries)
  if (entries.length === 0) return null
  return (
    <details className="post-mention-passages">
      <summary className="cursor-pointer text-(--muted)">
        {formatCount(entries.length)}{' '}
        {countNoun(entries.length, 'reader annotation', 'reader annotations')}
      </summary>
      <ul className="list-none p-0">
        {entries.map((entry) => (
          <Passage key={entry.uri} entry={entry} missing={missing} />
        ))}
      </ul>
    </details>
  )
}
