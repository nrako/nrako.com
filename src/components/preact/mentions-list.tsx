import { useEffect, useState } from 'preact/hooks'

import { countNoun, formatCount } from '@/lib/intl'
import type { Listed, MentionsAnswer, Profile } from '@/lib/mentions'
import { readText } from '@/lib/passageText'
import { textFragment, type TextDirective } from '@/lib/textDirectives'

import { PassageQuote, passageWords } from './post-mentions.tsx'
import { mentionRecord, RecordView } from './record-view.tsx'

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
          <PassageQuote
            key={JSON.stringify(passage)}
            href={`${page}${textFragment(passage)}`}
            words={passageWords(passage, texts.get(page))}
          />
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
