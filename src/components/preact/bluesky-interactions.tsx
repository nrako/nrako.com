import type { AppBskyFeedDefs } from '@atproto/api'
import { useEffect, useState } from 'preact/hooks'

import { getPostInteractions } from '@/lib/bluesky'
import { countNoun, formatCount } from '@/lib/intl'

import Reply from './reply.tsx'

interface Props {
  postUri: string
}

function isThreadViewPost(
  data: unknown,
): data is AppBskyFeedDefs.ThreadViewPost {
  return typeof data === 'object' && data !== null && 'post' in data
}

export default function BlueSkyInteractions({ postUri }: Props) {
  const [data, setData] = useState<AppBskyFeedDefs.ThreadViewPost | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true)
      const response = await getPostInteractions(postUri)
      if (response?.success) {
        if (isThreadViewPost(response.data.thread)) {
          setData(response.data.thread)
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

  if (loading && !data) {
    return (
      <div className="mt-8 text-gray-500 dark:text-gray-400">
        Loading reactions...
      </div>
    )
  }

  if (!data) {
    return null
  }

  const post = data.post
  const replies =
    data.replies?.filter(
      (r): r is AppBskyFeedDefs.ThreadViewPost =>
        !('notFound' in r) && !('blocked' in r),
    ) ?? []

  return (
    <div className="not-prose mt-8 space-y-6">
      <div className="space-y-4">
        <h2 className="text-2xl font-semibold">Reactions</h2>
        <div className="flex gap-4 text-gray-500 dark:text-gray-400">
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
        </div>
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
    </div>
  )
}
