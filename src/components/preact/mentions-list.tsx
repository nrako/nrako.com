import { useEffect, useState } from 'preact/hooks'

import { countNoun, formatCount } from '@/lib/intl'
import type { Listed, MentionsAnswer, Profile } from '@/lib/mentions'
import { readText } from '@/lib/passageText'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import { passageWords } from './post-mentions.tsx'
import {
  NOT_PUBLIC,
  RecordView,
  type RecordData,
  type Who,
} from './record-view.tsx'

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

/** What its author labelled a mention, as Bluesky names the labels */
export function labelNames(labels: string[]): string {
  const names = [...new Set(labels.map((label) => LABEL_NAMES[label] ?? label))]
  return names.length > 0 ? names.join(', ') : 'Content warning'
}

/** A mention as the shared view takes it: who, as far as its level says */
function mentionRecord(mention: Listed): RecordData {
  const hidden =
    mention.notPublic || mention.level === 'link' || !mention.author
  const who: Who = hidden
    ? {
        named: false,
        // A word or two: the rest is under the pointer
        ...(mention.notPublic
          ? NOT_PUBLIC
          : {
              line: 'Quarantined',
              title: mention.recent
                ? 'A new account: not named, nor what it wrote shown'
                : 'An unknown account: not named, nor what it wrote shown',
            }),
        // The first letters of a handle: one account's mentions read as one
        start: mention.handleStart,
        waiting: !mention.notPublic,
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
    vouched: mention.vouched,
    liked: mention.liked,
    motivation: mention.motivation,
    counts: mention.counts,
    // A label is of what was written, which then does not show: said in
    // its place. An answer kept from before the labels were named says `true`
    ...(mention.labelled && {
      sensitive: labelNames(
        Array.isArray(mention.labelled) ? mention.labelled : [],
      ),
    }),
  }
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
  const page = passagePage(mention, post)
  return (
    <li className="mention">
      <RecordView
        record={mentionRecord(mention)}
        site={site}
        passages={mention.passages?.map((passage: TextDirective) => (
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
        ))}
      />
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
