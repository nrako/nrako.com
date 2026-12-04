import { useEffect, useState } from 'preact/hooks'

import { formatDay } from '@/lib/days'
import { countNoun, formatCount } from '@/lib/intl'
import type { Counts, Listed, MentionsAnswer, Profile } from '@/lib/mentions'
import { readText } from '@/lib/passageText'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import TbBookmark from '../icons/TbBookmark.tsx'
import TbEyeOff from '../icons/TbEyeOff.tsx'
import TbHeart from '../icons/TbHeart.tsx'
import TbHighlight from '../icons/TbHighlight.tsx'
import TbHourglassEmpty from '../icons/TbHourglassEmpty.tsx'
import TbMessageCircle from '../icons/TbMessageCircle.tsx'
import TbQuote from '../icons/TbQuote.tsx'
import TbRepeat from '../icons/TbRepeat.tsx'
import Avatar from './avatar.tsx'
import { LikedBy, passageWords, RecordText } from './post-mentions.tsx'

/** A link to what others wrote: theirs, not the site's to vouch for */
const UGC = 'nofollow ugc noopener noreferrer'

/** The page a passage's words are on: the post's, or a version's */
function passagePage(mention: Listed, post: string): string {
  return mention.address?.match(/^https?:\/\//)
    ? new URL(mention.address).pathname
    : post
}

/**
 * The text of the pages the passages are on, read once from the site: a
 * passage then shows its words whole, not its start and its end
 */
function usePageTexts(
  listed: Listed[] | undefined,
  post: string,
): Map<string, string> {
  const [texts, setTexts] = useState(new Map<string, string>())
  useEffect(() => {
    if (!listed) return
    const pages = [
      ...new Set(
        listed
          .filter((mention) => mention.passages?.length)
          .map((mention) => passagePage(mention, post)),
      ),
    ]
    let current = true
    void Promise.all(
      pages.map(async (page): Promise<[string, string] | undefined> => {
        try {
          const response = await fetch(page)
          if (!response.ok) return undefined
          const html = await response.text()
          const document = new DOMParser().parseFromString(html, 'text/html')
          const roots = [
            ...document.querySelectorAll('.post > header h1, .post-content'),
          ]
          const text = roots
            .map((root) => readText(root, { styles: false }).text)
            .join('\n')
          return [page, text]
        } catch {
          return undefined
        }
      }),
    ).then((read) => {
      if (current) {
        setTexts(new Map(read.filter((entry) => entry !== undefined)))
      }
    })
    return () => {
      current = false
    }
  }, [listed, post])
  return texts
}

/**
 * The self labels of Bluesky, named as its app names them; another value
 * is shown as it is
 */
const LABEL_NAMES: Record<string, string> = {
  porn: 'Adult Content',
  sexual: 'Sexually Suggestive',
  nudity: 'Non-sexual Nudity',
  'graphic-media': 'Graphic Media',
  gore: 'Graphic Media',
}

/** What its author labelled a mention, as one line */
export function labelLine(labels: string[]): string {
  const names = [...new Set(labels.map((label) => LABEL_NAMES[label] ?? label))]
  return names.length > 0
    ? `${names.join(', ')}, labelled by its author`
    : 'Labelled by its author'
}

/**
 * A round place where an avatar would be: who wrote it is not shown,
 * hidden (an eye shut) or quarantined (an hourglass)
 */
function NoAvatar({ waiting = false }: { waiting?: boolean }) {
  return (
    <span
      className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--muted)_22%,transparent)] text-(--muted)"
      aria-hidden="true"
    >
      {waiting ? <TbHourglassEmpty /> : <TbEyeOff />}
    </span>
  )
}

/** Who wrote a mention, as far as its level says: always a line */
function Author({ mention }: { mention: Listed }) {
  if (mention.notPublic || mention.level === 'link' || !mention.author) {
    // The first letters of a handle: one account's mentions read as one
    const who = mention.handleStart ? `${mention.handleStart}…` : undefined
    const why = mention.notPublic
      ? 'An account that is not public'
      : mention.labelled
        ? // An answer kept from before the labels were named says `true`
          labelLine(Array.isArray(mention.labelled) ? mention.labelled : [])
        : `Quarantined: ${mention.recent ? 'a new account' : 'an unknown account'}`
    return (
      <>
        <NoAvatar waiting={!mention.notPublic && !mention.labelled} />
        {who && (
          <>
            <span className="font-medium">{who}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span>{why}</span>
      </>
    )
  }
  const name = mention.displayName || mention.handle || mention.author
  return (
    <>
      <Avatar src={mention.avatar} name={name} />
      <a
        href={`https://bsky.app/profile/${mention.author}`}
        target="_blank"
        rel={UGC}
        className="max-w-full min-w-0 truncate font-medium text-current hover:underline"
      >
        {name}
      </a>
    </>
  )
}

/**
 * What Bluesky counted of a post, laid out as its own bar: replies, reposts
 * and likes in their places, a zero as the icon alone; quotes only when
 * there are some. Each number says its noun aloud.
 */
const COUNTS = [
  ['replies', TbMessageCircle, 'reply', 'replies'],
  ['reposts', TbRepeat, 'repost', 'reposts'],
  ['likes', TbHeart, 'like', 'likes'],
  // After the likes, so that the others keep their places
  ['quotes', TbQuote, 'quote', 'quotes'],
] as const

function MentionCounts({
  counts = {},
  app,
}: {
  counts?: Counts
  /** Where they were counted; margin.at counts no reposts nor quotes */
  app: 'Bluesky' | 'margin.at'
}) {
  return (
    <p className="mention-counts" title={`As ${app} counted them`}>
      {COUNTS.map(([key, Icon, one, many]) => {
        const count = counts[key] ?? 0
        if (key === 'quotes' && count === 0) return null
        // An empty place, for the likes to keep theirs
        if (key === 'reposts' && app === 'margin.at') {
          return <span key={key} aria-hidden="true" />
        }
        return (
          <span key={key}>
            <Icon />
            {count > 0 && formatCount(count)}
            <span className="sr-only">
              {' '}
              {count === 0 ? `no ${many}` : countNoun(count, one, many)}
            </span>
          </span>
        )
      })}
    </p>
  )
}

/**
 * What a margin.at note shown whole is, when it is not an annotation: by
 * its motivation, else a passage with no words of its author's
 */
function NoteKind({ mention }: { mention: Listed }) {
  if (mention.level !== 'whole' || mention.kind !== 'at.margin.note') {
    return null
  }
  const kind =
    mention.motivation === 'bookmarking'
      ? 'bookmark'
      : mention.motivation === 'highlighting' ||
          (!mention.motivation && !mention.text && mention.passages?.length)
        ? 'highlight'
        : undefined
  if (!kind) return null
  return (
    <p className="passage-panel-highlighted">
      {kind === 'bookmark' ? <TbBookmark /> : <TbHighlight />}
      {kind === 'bookmark' ? 'Bookmarked' : 'Highlighted'}
    </p>
  )
}

function Mention({
  mention,
  post,
  texts,
  site,
}: {
  mention: Listed
  post: string
  texts: Map<string, string>
  /** The site's account, for the mark of its like */
  site?: Profile
}) {
  const where = mention.app ?? mention.kind
  const page = passagePage(mention, post)
  const passages = mention.passages?.map((passage: TextDirective) => (
    <blockquote
      key={JSON.stringify(passage)}
      className="my-3 border-l-2 border-(--rule) pl-4"
    >
      <a
        href={`${page}${textFragment(passage)}`}
        className="underline decoration-dotted"
      >
        {passageWords(passage, texts.get(page))}
      </a>
    </blockquote>
  ))
  const text = (
    <RecordText
      text={mention.text}
      parts={mention.parts}
      vouched={mention.vouched}
    />
  )
  return (
    <li className="mention">
      {/* One line while there is room: on a phone the app and the date go
          to the next, together */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-(--muted)">
        <Author mention={mention} />
        <span className="flex-none" aria-hidden="true">
          ·
        </span>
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
          {mention.liked && <LikedBy site={site} />}
        </span>
      </div>
      {/* In the order its app shows them: a Bluesky post's text, then
          the passage its link names, as its card; a note's passage, then
          what was written of it */}
      {mention.kind === 'app.bsky.feed.post' ? (
        <>
          {text}
          {passages}
        </>
      ) : (
        <>
          {passages}
          <NoteKind mention={mention} />
          {text}
        </>
      )}
      {mention.kind === 'app.bsky.feed.post' && (
        <MentionCounts counts={mention.counts} app="Bluesky" />
      )}
      {mention.kind === 'at.margin.note' && mention.counts && (
        <MentionCounts counts={mention.counts} app="margin.at" />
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
  const listed = typeof state === 'object' ? state.listed : undefined
  const texts = usePageTexts(listed, post)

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

  const { recommendations, incomplete, readAt } = state
  return (
    <section aria-label="Mentions">
      <p className="text-(--muted)">
        {formatCount(state.listed.length)}{' '}
        {countNoun(state.listed.length, 'mention', 'mentions')}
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
      {state.listed.length > 0 && (
        <ol className="mentions-list">
          {state.listed.map((mention) => (
            <Mention
              key={mention.uri}
              mention={mention}
              post={post}
              texts={texts}
              site={state.site}
            />
          ))}
        </ol>
      )}
    </section>
  )
}
