import type { AppBskyFeedDefs } from '@atproto/api'

import TbArrowUpRight from '@/components/icons/TbArrowUpRight'
import TbBrandBluesky from '@/components/icons/TbBrandBluesky'
import { countsOf, textParts, type BlueskyPost } from '@/lib/mentions'

import PostEmbed from './post-embed.tsx'
import { RecordView, type RecordData } from './record-view.tsx'

/** Where a Bluesky post is read */
function postUrl(post: AppBskyFeedDefs.PostView): string {
  return `https://bsky.app/profile/${post.author.did}/post/${post.uri.split('/').pop()}`
}

/**
 * A reply as the shared view takes it: its author is named, as Bluesky
 * shows them under the post, and its links to other sites are text
 */
function replyRecord(view: AppBskyFeedDefs.PostView): RecordData {
  const post = view as unknown as BlueskyPost
  const text = post.record.text ?? ''
  return {
    uri: post.uri,
    app: 'Bluesky',
    url: postUrl(view),
    createdAt: post.record.createdAt ?? post.indexedAt,
    who: {
      named: true,
      did: post.author.did,
      name: post.author.displayName || post.author.handle,
      avatar: post.author.avatar,
    },
    text,
    parts: textParts(text, post.record.facets, location.host),
    counts: countsOf(post),
  }
}

export default function Reply({
  thread,
}: {
  thread: AppBskyFeedDefs.ThreadViewPost
}) {
  const post = thread.post
  const replies =
    thread.replies
      ?.filter(
        (r): r is AppBskyFeedDefs.ThreadViewPost =>
          !('notFound' in r) && !('blocked' in r),
      )
      .sort(
        (a, b) =>
          new Date(a.post.indexedAt).getTime() -
          new Date(b.post.indexedAt).getTime(),
      ) ?? []

  const hasMoreReplies = (post.replyCount ?? 0) > replies.length

  return (
    <div>
      <RecordView record={replyRecord(post)}>
        {post.embed && <PostEmbed embed={post.embed} postUri={post.uri} />}
      </RecordView>

      {(replies.length > 0 || hasMoreReplies) && (
        <div className="mt-4 ml-4 space-y-4 border-l-2 border-(--rule) pl-4">
          {replies.map((reply) => (
            <Reply key={reply.post.uri} thread={reply} />
          ))}
          {hasMoreReplies && (
            <a
              href={postUrl(post)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-x-2 text-sm text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
            >
              <TbBrandBluesky className="inline-block" />
              Continue thread on BlueSky
              <TbArrowUpRight className="inline-block" />
            </a>
          )}
        </div>
      )}
    </div>
  )
}
