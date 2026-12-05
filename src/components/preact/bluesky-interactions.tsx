import type { AppBskyFeedDefs } from '@atproto/api'
import { useEffect, useMemo, useState } from 'preact/hooks'

import { getPostInteractions } from '@/lib/bluesky'
import { countNoun, formatCount } from '@/lib/intl'
import { annotations } from '@/lib/mentions'

import PassageMarks from './passage-marks.tsx'
import {
  hasMentions,
  MentionCounts,
  MentionPassages,
  useMentions,
} from './post-mentions.tsx'
import Reply from './reply.tsx'

interface Props {
  /** The Bluesky post that announces the post, if any */
  postUri?: string
  /** The site's endpoint that answers what points at the post */
  mentionsUrl: string
  /** Where everything that points at the post is listed, off the site */
  seeAll: string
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
 * What the post's readers did with it: its announcement's reposts, quotes,
 * likes and replies on Bluesky, and what points at the post from elsewhere,
 * counted, with the passages trusted accounts picked out of it after the
 * replies, those marked in the post's text too. Absent when there is none
 * of it.
 */
export default function BlueSkyInteractions({
  postUri,
  mentionsUrl,
  seeAll,
}: Props) {
  const mentions = useMentions(mentionsUrl)
  // The mentions whose passages show under the post: the same list from one
  // render to the next, which the marks are painted from
  const annotated = useMemo(() => annotations(mentions?.listed), [mentions])
  // How many of the passages shown are marked in the text, once painted
  const [marked, setMarked] = useState(0)
  const [data, setData] = useState<AppBskyFeedDefs.ThreadViewPost | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!postUri) return
    const fetchData = async () => {
      setLoading(true)
      const response = await getPostInteractions(postUri)
      if (response?.success) {
        if (isThreadViewPost(response.data.thread)) {
          setData(
            withoutHidden(
              response.data.thread,
              hiddenReplies(response.data.threadgate),
            ),
          )
        } else {
          setData(null)
        }
      } else {
        setData(null)
      }
      setLoading(false)
    }

    void fetchData()
  }, [postUri])

  if (loading && !data && !hasMentions(mentions)) {
    return (
      <div className="mt-8 text-gray-500 dark:text-gray-400">
        Loading reactions...
      </div>
    )
  }

  if (!data && !hasMentions(mentions)) {
    return null
  }

  const post = data?.post
  const replies =
    data?.replies?.filter(
      (r): r is AppBskyFeedDefs.ThreadViewPost =>
        !('notFound' in r) && !('blocked' in r),
    ) ?? []

  return (
    <>
      <hr />
      <div className="not-prose mt-8 space-y-6">
        <div className="space-y-4">
          <h2 className="text-2xl font-semibold">Reactions</h2>
          {/* One row, wrapped on a phone: the announcement's, then what
            points at the post from elsewhere */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-500 dark:text-gray-400">
            {post && postUri && (
              <>
                <a
                  href={`https://bsky.app/profile/${post.author.handle}/post/${postUri
                    .split('/')
                    .pop()}/reposted-by`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  <span className="text-xl font-medium text-gray-600 dark:text-gray-300">
                    {formatCount(post.repostCount ?? 0)}
                  </span>{' '}
                  {countNoun(post.repostCount ?? 0, 'repost', 'reposts')}
                </a>
                <a
                  href={`https://bsky.app/profile/${post.author.handle}/post/${postUri
                    .split('/')
                    .pop()}/quotes`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  <span className="text-xl font-medium text-gray-600 dark:text-gray-300">
                    {formatCount(post.quoteCount ?? 0)}
                  </span>{' '}
                  {countNoun(post.quoteCount ?? 0, 'quote', 'quotes')}
                </a>
                <a
                  href={`https://bsky.app/profile/${post.author.handle}/post/${postUri
                    .split('/')
                    .pop()}/liked-by`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  <span className="text-xl font-medium text-gray-600 dark:text-gray-300">
                    {formatCount(post.likeCount ?? 0)}
                  </span>{' '}
                  {countNoun(post.likeCount ?? 0, 'like', 'likes')}
                </a>
                <a
                  href={`https://bsky.app/profile/${post.author.handle}/post/${postUri
                    .split('/')
                    .pop()}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  <span className="text-xl font-medium text-gray-600 dark:text-gray-300">
                    {formatCount(post.replyCount ?? 0)}
                  </span>{' '}
                  {countNoun(post.replyCount ?? 0, 'reply', 'replies')}
                </a>
              </>
            )}
            {mentions && <MentionCounts mentions={mentions} seeAll={seeAll} />}
          </div>
          {post && postUri && (
            <p>
              Reply on Bluesky{' '}
              <a
                href={`https://bsky.app/profile/${post.author.handle}/post/${postUri
                  .split('/')
                  .pop()}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:underline"
              >
                here
              </a>{' '}
              to join the conversation.
            </p>
          )}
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
        {mentions && (
          <MentionPassages
            entries={annotated}
            site={mentions.site}
            seeAll={seeAll}
            marked={marked}
            mentions={mentions.mentions}
          />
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
