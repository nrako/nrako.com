/**
 * A record of the AT Protocol as the site shows it wherever it shows one:
 * a reply under the post, an annotation, a mention on the page of mentions.
 * Who wrote it, where and when, then its body in the order its app shows
 * it, then what its app counted of it. What differs from one place to the
 * next is decided before: who is named (`Who`), whether its links are
 * followed (`vouched`), and what the place adds (its passages, an embed,
 * actions).
 */

import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'

import { formatDay } from '@/lib/days'
import { countNoun, formatCount, formatDateTime } from '@/lib/intl'
import type { Counts, Listed, Profile, TextPart } from '@/lib/mentions'
import { SITE_NAME } from '@/lib/site'

import TbArrowBackUp from '../icons/TbArrowBackUp.tsx'
import TbBookmark from '../icons/TbBookmark.tsx'
import TbEyeOff from '../icons/TbEyeOff.tsx'
import TbHeart from '../icons/TbHeart.tsx'
import TbHighlight from '../icons/TbHighlight.tsx'
import TbHourglassEmpty from '../icons/TbHourglassEmpty.tsx'
import TbInfoCircle from '../icons/TbInfoCircle.tsx'
import TbMessage from '../icons/TbMessage.tsx'
import TbMessageCircle from '../icons/TbMessageCircle.tsx'
import TbRepeat from '../icons/TbRepeat.tsx'
import TbShare2 from '../icons/TbShare2.tsx'
import Avatar from './avatar.tsx'

/** A link to what others wrote: theirs, not the site's to vouch for */
export const UGC = 'nofollow ugc noopener noreferrer'

/** Who wrote a record, as far as the place may say */
export type Who =
  | { named: true; did: string; name: string; avatar?: string }
  | {
      named: false
      /** Why they are not named, in a word or two, when the line says it */
      line?: string
      /** The same at length, under the pointer */
      title?: string
      /** The first letters of their handle */
      start?: string
    }

export interface RecordData {
  /** Its `at://` address, whose collection says what it is */
  uri: string
  /** Where it is from: an app, or the kind of a record of another */
  app: string
  /** Where it is read, off the site */
  url?: string
  createdAt?: string
  who: Who
  text?: string
  parts?: TextPart[]
  /** Its links to other sites are followed: the site stands by it */
  vouched?: boolean
  /** The site's account likes it */
  liked?: boolean
  /** What a margin.at note is for (`highlighting`, `bookmarking`…) */
  motivation?: string
  /** What its app counted of it; none when it was not read */
  counts?: Counts
  /** Why what was written is not shown: the labels its author set */
  sensitive?: string
  /** Why neither it nor its author is shown: an account not known yet */
  quarantined?: string
}

/** An author who shows their posts to signed-in accounts only */
const NOT_PUBLIC = {
  line: 'Not public',
  title: 'Its author shows their posts to signed-in accounts only',
}

const BLUESKY_POST = 'app.bsky.feed.post'
const MARGIN_NOTE = 'at.margin.note'

const collectionOf = (uri: string) => uri.split('/')[3]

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

/** What its author labelled a mention, as Bluesky names the labels */
function labelNames(labels: string[]): string {
  const names = [...new Set(labels.map((label) => LABEL_NAMES[label] ?? label))]
  return names.length > 0 ? names.join(', ') : 'Content warning'
}

/** A mention as the shared view takes it: who, as far as its level says */
export function mentionRecord(mention: Listed): RecordData {
  const hidden =
    mention.notPublic || mention.level === 'link' || !mention.author
  const who: Who = hidden
    ? {
        named: false,
        ...(mention.notPublic && NOT_PUBLIC),
        // The first letters of a handle: one account's mentions read as one
        start: mention.handleStart,
      }
    : {
        named: true,
        did: mention.author ?? '',
        name: mention.displayName || mention.handle || mention.author || '',
        avatar: mention.avatar,
      }
  return {
    uri: mention.uri,
    app: mention.app ?? mention.kind,
    url: mention.url,
    createdAt: mention.createdAt,
    who,
    text: mention.text,
    parts: mention.parts,
    // The answer has the links the site stands by, and no other
    vouched: true,
    liked: mention.liked,
    motivation: mention.motivation,
    counts: mention.counts,
    // Of an account the site does not know: neither named nor read, yet
    ...(hidden &&
      !mention.notPublic && {
        quarantined: mention.recent
          ? 'From a new account. Hidden for now.'
          : 'From an unknown account. Hidden for now.',
      }),
    // A label is of what was written, which then does not show: said in
    // its place. An answer kept from before the labels were named says `true`
    ...(mention.labelled && {
      sensitive: labelNames(
        Array.isArray(mention.labelled) ? mention.labelled : [],
      ),
    }),
  }
}

/**
 * A link of a record's text, as it reads: no scheme, and its fragment as
 * it is when it names a place of the page (`#math`). A text fragment, whose
 * words are quoted under the text, is only said to be there (`#…`).
 */
function linkText(link: string, site = false): string {
  const { hostname, pathname, search, hash } = new URL(link)
  const path = pathname === '/' ? '' : pathname
  const fragment = hash.length < 2 ? '' : hash.includes(':~:') ? '#…' : hash
  return `${hostname.replace(/^www\./, '')}${path}${site ? '' : search}${fragment}`
}

/** A link of the text: whole, and followed when the site may vouch for it */
function TextLink({ part, vouched }: { part: TextPart; vouched?: boolean }) {
  if (!part.link) return part.text
  if (part.site) {
    // The site's own page: the address on this origin, its fragment kept
    const { pathname, search, hash } = new URL(part.link)
    return (
      <a href={`${pathname}${search}${hash}`} className="break-all underline">
        {linkText(part.link, true)}
      </a>
    )
  }
  return vouched ? (
    <a
      href={part.link}
      target="_blank"
      rel={UGC}
      className="break-all underline"
    >
      {linkText(part.link)}
    </a>
  ) : (
    // Someone else's link, which the site does not stand by: text alone
    <span className="break-all">{linkText(part.link)}</span>
  )
}

/** Each part with where it starts in the text: its key */
function withOffsets(parts: TextPart[]) {
  let offset = 0
  return parts.map((part) => {
    const at = { part, offset }
    offset += part.text.length
    return at
  })
}

/** What the author of a record wrote, its links whole */
export function RecordText({
  text,
  parts,
  vouched,
}: {
  text?: string
  parts?: TextPart[]
  vouched?: boolean
}) {
  if (!text) return null
  return (
    <p className="record-text">
      {parts
        ? withOffsets(parts).map(({ part, offset }) => (
            <TextLink key={offset} part={part} vouched={vouched} />
          ))
        : text}
    </p>
  )
}

/** The site's account, small, with the heart of its like */
export function LikedBy({ site }: { site?: Profile }) {
  const name = site?.displayName || site?.handle || SITE_NAME
  return (
    <span className="passage-liked flex-none" title={`Liked by ${name}`}>
      {site?.avatar ? (
        <img src={site.avatar} alt="" />
      ) : (
        <span className="bg-blue-100 text-blue-600" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
      )}
      <TbHeart />
      <span className="sr-only">Liked by {name}</span>
    </span>
  )
}

/** A round place where an avatar would be: who wrote it is not shown */
function NoAvatar() {
  return (
    <span className="record-no-avatar" aria-hidden="true">
      <TbEyeOff />
    </span>
  )
}

/** Who wrote a record, where and when, as one line */
function Byline({ record, site }: { record: RecordData; site?: Profile }) {
  const { who } = record
  return (
    // One line while there is room: on a phone the app and the date go to
    // the next, and the name is cut only when it is longer than a line
    <div className="record-byline">
      {who.named ? (
        <>
          <Avatar src={who.avatar} name={who.name} />
          <a
            href={`https://bsky.app/profile/${who.did}`}
            target="_blank"
            rel={UGC}
            className="max-w-full min-w-0 truncate font-medium text-current hover:underline"
          >
            {who.name}
          </a>
        </>
      ) : (
        <>
          <NoAvatar />
          {who.start && <span className="font-medium">{who.start}…</span>}
          {who.start && who.line && <span aria-hidden="true">·</span>}
          {who.line && (
            <span className="max-w-full min-w-0" title={who.title}>
              {who.line}
            </span>
          )}
        </>
      )}
      {(who.named || who.start || who.line) && (
        <span className="flex-none" aria-hidden="true">
          ·
        </span>
      )}
      {record.url ? (
        <a
          href={record.url}
          target="_blank"
          rel={UGC}
          className="flex-none hover:underline"
        >
          {record.app}
        </a>
      ) : (
        // An app the site does not know: named by the kind of its record
        <span className="min-w-0 break-all">{record.app}</span>
      )}
      {/* The like goes with the date: never alone on a line */}
      {(record.createdAt || record.liked) && (
        <span className="flex flex-none items-center gap-x-2">
          {record.createdAt && (
            <>
              <span aria-hidden="true">·</span>
              <time
                dateTime={record.createdAt}
                title={formatDateTime(new Date(record.createdAt))}
              >
                {formatDay(record.createdAt)}
              </time>
            </>
          )}
          {record.liked && <LikedBy site={site} />}
        </span>
      )}
    </div>
  )
}

/**
 * What a margin.at note is when it is no annotation: by its motivation,
 * else a passage with no words of its author's. A highlight is annotated
 * where it is read; anything else is replied to.
 */
function noteKind(
  record: RecordData,
  hasPassages: boolean,
): 'highlight' | 'bookmark' | undefined {
  if (collectionOf(record.uri) !== MARGIN_NOTE) return undefined
  if (record.motivation === 'bookmarking') return 'bookmark'
  if (record.motivation === 'highlighting') return 'highlight'
  if (!record.motivation && !record.text && hasPassages) return 'highlight'
  return undefined
}

function NoteKind({ kind }: { kind?: 'highlight' | 'bookmark' }) {
  if (!kind) return null
  return (
    <p className="record-kind">
      {kind === 'bookmark' ? <TbBookmark /> : <TbHighlight />}
      {kind === 'bookmark' ? 'Bookmarked' : 'Highlighted'}
    </p>
  )
}

/** The counts of a record, in the order of Bluesky's bar */
const COUNTS = [
  ['replies', TbMessageCircle, 'reply', 'replies'],
  ['reposts', TbRepeat, 'repost', 'reposts'],
  ['likes', TbHeart, 'like', 'likes'],
] as const

/** A count with its noun: "2 replies" */
const counted = (count: number, one: string, many: string) =>
  `${formatCount(count)} ${countNoun(count, one, many)}`

/**
 * What a record's app counted of it, small and muted under it: the counts
 * its app has, a zero as the icon alone. A Bluesky post's quotes count
 * with its reposts, as in Bluesky's own bar, which the pointer tells
 * apart; margin.at has no reposts. Each number says its noun aloud, and
 * leads to the record where it is read.
 */
export function RecordCounts({
  counts,
  app,
  url,
  reposts,
}: {
  counts: Counts
  app: string
  /** Where the record is read: each count leads there, to add to it */
  url?: string
  /** Its app has reposts */
  reposts: boolean
}) {
  const quotes = counts.quotes ?? 0
  return (
    <p className="record-counts" title={`As ${app} counted them`}>
      {COUNTS.filter(([key]) => reposts || key !== 'reposts').map(
        ([key, Icon, one, many]) => {
          const own = counts[key] ?? 0
          const count = key === 'reposts' ? own + quotes : own
          const said =
            count === 0
              ? `no ${many}`
              : key === 'reposts' && quotes > 0
                ? `${counted(own, one, many)}, ${counted(quotes, 'quote', 'quotes')}`
                : counted(count, one, many)
          const shown = (
            <>
              <Icon />
              {count > 0 && (
                <span aria-hidden="true">{formatCount(count)}</span>
              )}
              <span className="sr-only">{said}</span>
            </>
          )
          return url ? (
            <a key={key} href={url} target="_blank" rel={UGC} title={said}>
              {shown}
            </a>
          ) : (
            <span key={key} title={said}>
              {shown}
            </span>
          )
        },
      )}
    </p>
  )
}

/** What became of a link shared without the system's sheet */
export type Shared = 'copied' | 'not-copied'

/** How long the button says what became of a link shared */
const SHARED_DELAY = 3000

/**
 * Shares the address of a record, off the site: by the system's sheet where
 * the browser has one, else copied. Says what became of it, and nothing
 * when the sheet took it or the reader dismissed it.
 */
async function shareRecord(url: string): Promise<Shared | undefined> {
  if (navigator.share) {
    try {
      await navigator.share({ url })
      return undefined
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return undefined
      }
      console.warn('Sharing failed, copying the link instead', error)
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch (error) {
    console.warn('Copying the link failed', error)
    return 'not-copied'
  }
}

/**
 * What can be done with a record. In a list, its counts already lead to
 * where it is read: its address is shared, by an icon after them. Where
 * the place asks for them (`labelled`, the popover of a mark), the actions
 * are said in words: a highlight is annotated where it is read, anything
 * else replied to, and its address shared.
 */
function RecordActions({
  url,
  highlight,
  labelled,
  onShare,
}: {
  url: string
  highlight: boolean
  labelled: boolean
  onShare?: (shared: Shared) => void
}) {
  // Without a place that says it (a toast), the button says it itself
  const [shared, setShared] = useState<Shared>()
  const timerRef = useRef(0)
  useEffect(() => () => clearTimeout(timerRef.current), [])
  const share = async () => {
    const result = await shareRecord(url)
    if (!result) return
    if (onShare) return onShare(result)
    setShared(result)
    clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(
      () => setShared(undefined),
      SHARED_DELAY,
    )
  }
  const said =
    shared === 'copied'
      ? 'Link copied'
      : shared === 'not-copied'
        ? 'Could not copy'
        : undefined
  if (!labelled) {
    return (
      <button
        type="button"
        className="record-share"
        title="Share"
        onClick={() => void share()}
      >
        <TbShare2 />
        <span className={said ? undefined : 'sr-only'} aria-live="polite">
          {said ?? 'Share'}
        </span>
      </button>
    )
  }
  return (
    <div className="record-actions">
      <a href={url} target="_blank" rel={UGC}>
        {highlight ? <TbMessage /> : <TbArrowBackUp />}
        {highlight ? 'Annotate' : 'Reply'}
      </a>
      <button type="button" onClick={() => void share()}>
        <TbShare2 />
        <span aria-live="polite">{said ?? 'Share'}</span>
      </button>
    </div>
  )
}

/**
 * In place of what was written, which its author labelled: not shown. As
 * Bluesky says it: the labels by their names, and who set them.
 */
function Sensitive({ labels }: { labels?: string }) {
  if (!labels) return null
  return (
    <div className="record-sensitive">
      <p>
        <TbInfoCircle />
        {labels}
      </p>
      <p>Labeled by the author.</p>
    </div>
  )
}

/** In place of what a quarantined account wrote: a word, the rest under it */
function Quarantined({ why }: { why?: string }) {
  if (!why) return null
  return (
    <p className="record-quarantined" title={why}>
      <TbHourglassEmpty />
      Quarantined
    </p>
  )
}

export function RecordView({
  record,
  site,
  passages,
  picksOut,
  children,
  actions = false,
  onShare,
}: {
  record: RecordData
  /** The site's account, for the mark of its like */
  site?: Profile
  /** The words of the post it picks out, as the place shows them */
  passages?: ComponentChildren
  /** It picks out words of the post shown elsewhere: marked in the text */
  picksOut?: boolean
  /** What the place shows after its text: an embed */
  children?: ComponentChildren
  /** Its actions in words, after its counts: where there is room for them */
  actions?: boolean
  /** Where the place says what became of a link shared: a toast */
  onShare?: (shared: Shared) => void
}) {
  const hasPassages =
    picksOut ??
    (Array.isArray(passages) ? passages.length > 0 : Boolean(passages))
  const text = (
    <RecordText
      text={record.text}
      parts={record.parts}
      vouched={record.vouched}
    />
  )
  const bluesky = collectionOf(record.uri) === BLUESKY_POST
  const kind = noteKind(record, hasPassages)
  // A Bluesky post counts always; another record only once it was read
  const counts = bluesky ? (record.counts ?? {}) : record.counts
  return (
    <>
      <Byline record={record} site={site} />
      {/* In the order its app shows them: a Bluesky post's text, then the
          passage its link names, as its card; a note's passage, then what
          was written of it */}
      {bluesky ? (
        <>
          {text}
          <Quarantined why={record.quarantined} />
          <Sensitive labels={record.sensitive} />
          {passages}
        </>
      ) : (
        <>
          {passages}
          <NoteKind kind={kind} />
          {text}
          <Quarantined why={record.quarantined} />
          <Sensitive labels={record.sensitive} />
        </>
      )}
      {children}
      {/* Last, on one line: what was counted of it, what can be done */}
      {(counts || record.url) && (
        <div className="record-foot">
          {counts && (
            <RecordCounts
              counts={counts}
              app={record.app}
              url={record.url}
              reposts={bluesky}
            />
          )}
          {record.url && (
            <RecordActions
              url={record.url}
              highlight={kind === 'highlight'}
              labelled={actions}
              onShare={onShare}
            />
          )}
        </div>
      )}
    </>
  )
}
