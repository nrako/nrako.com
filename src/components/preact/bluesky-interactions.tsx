import type { AppBskyFeedDefs } from '@atproto/api'
import { useEffect, useMemo, useState } from 'preact/hooks'

import { getPostInteractions } from '@/lib/bluesky'
import { annotations, countsOf, type BlueskyPost } from '@/lib/mentions'

import PassageMarks from './passage-marks.tsx'
import {
  hasMentions,
  MentionCounts,
  MentionPassages,
  useMentions,
} from './post-mentions.tsx'
import { RecordCounts } from './record-view.tsx'
import Reply from './reply.tsx'

interface Props {
  /** The Bluesky post that announces the post, if any */
  postUri?: string
  /** The site's endpoint that answers what points at the post */
  mentionsUrl: string
  /** Where everything that points at the post is listed, off the site */
  seeAll: string
  /** Where a reader recommends the post, when it has a document */
  recommend?: string
}

/**
 * The thread without the replies its author hid on Bluesky ("Hide reply",
 * the `hiddenReplies` of the post's threadgate, a public record), nor those
 * under them. Bluesky's API leaves them out already; this does not depend
 * on it.
 */
function withoutHidden(
  thread: AppBskyFeedDefs.ThreadViewPost,
  hidden: ReadonlySet<string>,
): AppBskyFeedDefs.ThreadViewPost {
  return {
    ...thread,
    replies: thread.replies
      ?.filter(
        (reply) => !(isThreadViewPost(reply) && hidden.has(reply.post.uri)),
      )
      .map((reply) =>
        isThreadViewPost(reply) ? withoutHidden(reply, hidden) : reply,
      ),
  }
}

/** The replies a threadgate hides, from whatever the API sends */
function hiddenReplies(threadgate: unknown): Set<string> {
  const record =
    typeof threadgate === 'object' && threadgate !== null
      ? (threadgate as { record?: { hiddenReplies?: unknown } }).record
      : undefined
  const hidden = record?.hiddenReplies
  return new Set(
    Array.isArray(hidden)
      ? hidden.filter((uri): uri is string => typeof uri === 'string')
      : [],
  )
}

function isThreadViewPost(
  data: unknown,
): data is AppBskyFeedDefs.ThreadViewPost {
  return typeof data === 'object' && data !== null && 'post' in data
}

/**
 * What the post's readers did with it, the post first: its recommendations
 * and what points at it, counted, with the passages trusted accounts picked
 * out of it, those marked in the post's text too. Then, after a rule, the
 * discussion on Bluesky: the announcement, quoted small, its counts with
 * the link to reply, and its replies. Absent when there is none of it.
 */
export default function BlueSkyInteractions({
  postUri,
  mentionsUrl,
  seeAll,
  recommend,
}: Props) {
  const [mentions, answered] = useMentions(mentionsUrl)
  // The mentions whose passages show under the post: the same list from one
  // render to the next, which the marks are painted from
  const annotated = useMemo(() => annotations(mentions?.listed), [mentions])
  // How many of the passages shown are marked in the text, once painted
  const [marked, setMarked] = useState(0)
  // Whether the list of the annotations is open under their count
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<AppBskyFeedDefs.ThreadViewPost | null>(null)
  // The thread is asked for as the page is shown: until it answers, its
  // place is kept
  const [loading, setLoading] = useState(Boolean(postUri))

  useEffect(() => {
    if (!postUri) return
    const fetchData = async () => {
      setLoading(true)
      try {
        const response = await getPostInteractions(postUri)
        setData(
          response && isThreadViewPost(response.thread)
            ? withoutHidden(response.thread, hiddenReplies(response.threadgate))
            : null,
        )
      } catch {
        setData(null)
      }
      setLoading(false)
    }

    void fetchData()
  }, [postUri])

  if (answered && !loading && !data && !hasMentions(mentions)) {
    return null
  }

  const post = data?.post
  const replies =
    data?.replies?.filter(
      (r): r is AppBskyFeedDefs.ThreadViewPost =>
        !('notFound' in r) && !('blocked' in r),
    ) ?? []

  const postUrl =
    post && postUri
      ? `https://bsky.app/profile/${post.author.handle}/post/${postUri.split('/').pop()}`
      : undefined
  const record: { text?: unknown } | undefined = post?.record
  const text = typeof record?.text === 'string' ? record.text : ''

  const likes = post?.likeCount ?? 0
  // What is the post's own has something to say: what points at it, or the
  // likes of its announcement, which its heart counts
  const own = hasMentions(mentions) || (Boolean(recommend) && likes > 0)

  return (
    <>
      <hr />
      <div className="not-prose mt-8 space-y-4">
        <h2 className="reactions-heading">Reactions</h2>
        {!answered && (
          <div className="reactions-counts reactions-waiting" aria-busy="true">
            <span className="sr-only">Loading the reactions</span>
            <span style="width: 7em" />
            <span style="width: 6em" />
            <span style="width: 8em" />
          </div>
        )}
        {mentions && own && (
          <>
            <MentionCounts
              mentions={mentions}
              seeAll={seeAll}
              recommend={recommend}
              likes={likes}
              announcement={postUrl}
              annotated={annotated.length}
              open={open}
              onToggle={() => setOpen(!open)}
            />
            <MentionPassages
              entries={annotated}
              site={mentions.site}
              seeAll={seeAll}
              marked={marked}
              mentions={mentions.mentions}
              open={open}
            />
          </>
        )}
        {loading && !post && (
          <div className="reactions-waiting space-y-4" aria-busy="true">
            <hr className="reactions-rule" />
            <h3 className="reactions-heading">Discussion on Bluesky</h3>
            <span className="sr-only">Loading the discussion</span>
            <span style="width: 100%" />
            <span style="width: 70%" />
            <span style="width: 12em" />
          </div>
        )}
        {post && postUrl && (
          <>
            {mentions && own && <hr className="reactions-rule" />}
            <h3 className="reactions-heading">Discussion on Bluesky</h3>
            {/* The announcement, small: what is replied to, not the subject */}
            {text && (
              <blockquote
                cite={postUrl}
                className="reactions-announcement border-l-2 border-(--rule) pl-4 text-(--muted)"
              >
                <p className="line-clamp-2">
                  {post.author.avatar && (
                    <img
                      src={post.author.avatar}
                      alt=""
                      loading="lazy"
                      referrerpolicy="no-referrer"
                      className="mr-1.5 inline h-5 w-5 rounded-full align-text-bottom"
                    />
                  )}
                  {post.author.displayName || post.author.handle} · {text}
                </p>
              </blockquote>
            )}
            <div className="reactions-counts">
              <RecordCounts
                counts={countsOf(post as unknown as BlueskyPost) ?? {}}
                app="Bluesky"
                url={postUrl}
                reposts
              />
              <a
                href={postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="reactions-reply"
              >
                Reply on Bluesky
              </a>
            </div>
            {replies.length > 0 && (
              <div className="space-y-4">
                {replies
                  .sort(
                    (a, b) =>
                      new Date(a.post.indexedAt).getTime() -
                      new Date(b.post.indexedAt).getTime(),
                  )
                  .map((reply) => (
                    <Reply key={reply.post.uri} thread={reply} />
                  ))}
              </div>
            )}
          </>
        )}
      </div>
      {mentions && (
        <PassageMarks
          entries={annotated}
          site={mentions.site}
          onMarked={setMarked}
        />
      )}
    </>
  )
}
