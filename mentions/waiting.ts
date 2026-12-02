/**
 * Lists, for each post, the passages others picked out of it that wait for
 * the site's account to like them before they show under the post:
 *
 *   pnpm run mentions:waiting
 *
 * It reads what the page reads, and the words of those passages, which the
 * page never reads. It writes nothing and signs in nowhere.
 */
import { fileURLToPath } from 'node:url'

import { defaultOptions, getPosts } from '../src/lib/blogData.ts'
import { formatDay } from '../src/lib/days.ts'
import { readMentions } from '../src/lib/mentions.ts'
import { mentionsSubject } from '../src/lib/mentionsSubject.ts'
import { SITE_URL } from '../src/lib/site.ts'

if (process.argv.length > 2) {
  throw new Error('Usage: pnpm run mentions:waiting')
}

const say = (text: string) => process.stdout.write(`${text}\n`)
const root = fileURLToPath(new URL('..', import.meta.url))
const { publicationUri, versioning } = defaultOptions

// The site's posts, whatever `POSTS_DIR` and the working directory are
const posts = await getPosts({
  ...defaultOptions,
  contentDir: fileURLToPath(new URL('../posts', import.meta.url)),
  versioning: versioning && { ...versioning, cwd: root },
})

let waiting = 0
for (const post of posts) {
  const subject = mentionsSubject(post, publicationUri, SITE_URL)
  const { waiting: entries } = await readMentions(fetch, subject, {
    readWaiting: true,
  })
  if (entries.length === 0) continue

  say(`${post.slug}:`)
  for (const entry of entries) {
    waiting++
    const who = entry.handle ?? entry.author
    const when = entry.createdAt ? `, ${formatDay(entry.createdAt)}` : ''
    say(`  ${entry.source}, ${who}${when}: ${entry.url}`)
    for (const { start, end } of entry.passages) {
      say(`    "${end ? `${start} … ${end}` : start}"`)
    }
    if (entry.text) say(`    ${entry.text.replaceAll('\n', ' ')}`)
  }
}

say(
  waiting === 0
    ? 'No passage waits.'
    : `${waiting} waiting: like one on its app to show it under its post.`,
)
