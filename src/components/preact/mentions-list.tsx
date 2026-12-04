import { useEffect, useState } from 'preact/hooks'

import { formatDay } from '@/lib/days'
import { countNoun, formatCount } from '@/lib/intl'
import type { Listed, MentionsAnswer } from '@/lib/mentions'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import Avatar from './avatar.tsx'

/** A link to what others wrote: theirs, not the site's to vouch for */
const UGC = 'nofollow ugc noopener noreferrer'

/** The words a passage names: those between its start and end are unknown */
function passageWords({ start, end }: TextDirective): string {
  return end ? `${start} … ${end}` : start
}

/** The link to a passage's words, on the page the record names */
function passageLink(mention: Listed, post: string, passage: TextDirective) {
  const page = mention.address?.match(/^https?:\/\//)
    ? new URL(mention.address).pathname
    : post
  return `${page}${textFragment(passage)}`
}

/** Who wrote a mention, as far as its level says */
function Author({ mention }: { mention: Listed }) {
  if (mention.notPublic) {
    return <span>An account that is not public</span>
  }
  if (mention.level === 'link' || !mention.author) return null
  const name = mention.displayName || mention.handle || mention.author
  return (
    <span className="flex min-w-0 items-center gap-x-2">
      <Avatar src={mention.avatar} name={name} />
      <a
        href={`https://bsky.app/profile/${mention.author}`}
        target="_blank"
        rel={UGC}
        className="min-w-0 truncate font-medium text-current hover:underline"
      >
        {name}
      </a>
      {mention.handle && mention.handle !== name && (
        <span className="min-w-0 truncate">@{mention.handle}</span>
      )}
    </span>
  )
}

function Mention({ mention, post }: { mention: Listed; post: string }) {
  const where = mention.app ?? mention.kind
  return (
    <li className="mention">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-(--muted)">
        {(mention.notPublic || mention.level !== 'link') && (
          <>
            <Author mention={mention} />
            <span className="flex-none" aria-hidden="true">
              ·
            </span>
          </>
        )}
        {/* The app and the date go together: never alone on a line */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          {mention.url ? (
            <a
              href={mention.url}
              target="_blank"
              rel={UGC}
              className="hover:underline"
            >
              {where}
            </a>
          ) : (
            // An app the site does not know: named by the kind of its record
            <span className="min-w-0 break-all">{where}</span>
          )}
          {mention.createdAt && (
            <>
              <span aria-hidden="true">·</span>
              <time dateTime={mention.createdAt}>
                {formatDay(mention.createdAt)}
              </time>
            </>
          )}
        </span>
      </div>
      {mention.passages?.map((passage) => (
        <blockquote
          key={JSON.stringify(passage)}
          className="my-3 border-l-2 border-(--rule) pl-4"
        >
          <a
            href={passageLink(mention, post, passage)}
            className="underline decoration-dotted"
          >
            {passageWords(passage)}
          </a>
        </blockquote>
      ))}
      {mention.text && (
        <p className="my-3 wrap-break-word whitespace-pre-line">
          {mention.text}
        </p>
      )}
    </li>
  )
}

type State = 'reading' | 'failed' | MentionsAnswer

/**
 * Every mention of a post, as the site's endpoint answers them once the
 * page is shown: nothing of it is built
 */
export default function MentionsList({
  url,
  post,
}: {
  /** The site's endpoint for the post */
  url: string
  /** The post's page, where a passage's words are */
  post: string
}) {
  const [state, setState] = useState<State>('reading')

  useEffect(() => {
    let current = true
    void fetch(url)
      .then((response) =>
        response.ok ? (response.json() as Promise<MentionsAnswer>) : undefined,
      )
      .catch(() => undefined)
      .then((answer) => {
        if (current) setState(answer?.listed ? answer : 'failed')
      })
    return () => {
      current = false
    }
  }, [url])

  if (state === 'reading') {
    return <p className="text-(--muted)">Reading the mentions…</p>
  }
  if (state === 'failed') {
    return (
      <output className="mentions-status">
        The mentions could not be read. Try again in a few minutes.
      </output>
    )
  }

  const { listed, recommendations, incomplete, readAt } = state
  return (
    <section aria-label="Mentions">
      <p className="text-(--muted)">
        {formatCount(listed.length)}{' '}
        {countNoun(listed.length, 'mention', 'mentions')}
        {recommendations !== undefined &&
          recommendations > 0 &&
          `, and ${formatCount(recommendations)} ${countNoun(recommendations, 'recommendation', 'recommendations')} of its record`}
        , as read on{' '}
        <time dateTime={readAt}>
          {new Date(readAt).toLocaleString('en', {
            dateStyle: 'long',
            timeStyle: 'short',
          })}
        </time>
        .
      </p>
      {incomplete && (
        <output className="mentions-status">
          A source did not answer: the list may be incomplete.
        </output>
      )}
      {listed.length > 0 && (
        <ol className="mentions-list">
          {listed.map((mention) => (
            <Mention key={mention.uri} mention={mention} post={post} />
          ))}
        </ol>
      )}
    </section>
  )
}
