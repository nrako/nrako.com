import { useEffect, useState } from 'preact/hooks'

import { formatDay } from '@/lib/days'
import { countNoun, formatCount } from '@/lib/intl'
import {
  readMentions,
  type Entry,
  type Mentions,
  type MentionsSubject,
} from '@/lib/mentions'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import Avatar from './avatar.tsx'

/** The words a passage names: those between its start and end are unknown */
function passageWords({ start, end }: TextDirective): string {
  return end ? `${start} … ${end}` : start
}

function Passage({ entry }: { entry: Entry }) {
  const name = entry.displayName || entry.handle || entry.author
  return (
    <li className="my-6">
      {/* One line while there is room: on a phone the source and the date
          go to the next, and the name is cut only when it is longer than a
          line */}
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
      {entry.passages.map((passage) => (
        <blockquote
          key={JSON.stringify(passage)}
          className="my-3 border-l-2 border-(--rule) pl-4"
        >
          {/* The browser scrolls to these words in the post and highlights
              them; a passage edited out since leads to the post alone. It
              stays on the page: underlined with dots */}
          <a
            href={textFragment(passage)}
            className="underline decoration-dotted"
          >
            {passageWords(passage)}
          </a>
        </blockquote>
      ))}
      {entry.text && (
        <p className="my-3 wrap-break-word text-gray-600 dark:text-gray-300">
          {entry.text}
        </p>
      )}
    </li>
  )
}

/**
 * What points at a post, read once the page is shown: undefined until then.
 * A source that cannot be read is left out of it.
 */
export function useMentions(subject: MentionsSubject): Mentions | undefined {
  const [mentions, setMentions] = useState<Mentions>()

  useEffect(() => {
    let current = true
    void readMentions((address) => fetch(address), subject).then((read) => {
      if (current) setMentions(read)
    })
    return () => {
      current = false
    }
    // The subject is the page's: it does not change
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return mentions
}

/** The counts of what points at the post, each leading to all of it */
export function MentionCounts({
  mentions,
  seeAll,
}: {
  mentions: Mentions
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
export function hasMentions(mentions: Mentions | undefined): boolean {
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
  if (entries.length === 0) return null
  return (
    <details className="post-mention-passages">
      <summary className="cursor-pointer text-(--muted)">
        {formatCount(entries.length)}{' '}
        {countNoun(entries.length, 'passage', 'passages')} picked out
      </summary>
      <ul className="list-none p-0">
        {entries.map((entry) => (
          <Passage key={entry.uri} entry={entry} />
        ))}
      </ul>
    </details>
  )
}
